"""One sync run: everything the first time, after that only what Withings added or changed."""

import hashlib
import json
from datetime import date, datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from .client import AuthRequired, RateLimited, Refused, Unavailable

MESSAGES = {
    AuthRequired: ("auth_required", "Withings did not accept the saved session"),
    RateLimited: ("rate_limited", "Withings asks to slow down; trying again later"),
    Unavailable: ("failed", "Withings could not be reached or gave an unexpected answer"),
}


class Stopped(Exception):
    pass


def fingerprint(payload):
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def local_day(timestamp, zone):
    try:
        zone = ZoneInfo(zone)
    except Exception:
        zone = ZoneInfo("Europe/Amsterdam")
    return datetime.fromtimestamp(timestamp, timezone.utc).astimezone(zone).date().isoformat()


class Sync:
    def __init__(self, api, withings, position_file: Path, config, log=print, today=None):
        self.api, self.withings, self.position_file, self.log = api, withings, position_file, log
        self.history_from, self.off = config.get("historyFrom"), set(config.get("disabledGroups") or [])
        self.today = (today or date.today()).isoformat()
        self.stats = {"stored": 0, "errors": 0, "files": 0}

    def run(self):
        self.run_id = self.api.start_run()
        status, message = "completed", None
        try:
            self.progress("measurements")
            self.measurements()
            if "account" not in self.off:
                self.progress("account")
                self.snapshot("withings_devices", "getdevice", "devices")
                self.snapshot("withings_goals", "getgoals", "goals")
        except Stopped:
            status = "stopped"
        except Refused as e:
            status = "failed"
            message = f"{e}. Withings accounts made after 12 October 2026 need Withings+ to share data"
        except tuple(MESSAGES) as e:
            status, message = MESSAGES[type(e)]
        except Exception as e:
            self.api.update_run(self.run_id, status="failed", message=type(e).__name__, stats=self.stats)
            raise
        self.api.update_run(self.run_id, status=status, message=message, stats=self.stats)
        self.log(f"Run {status}: {self.stats}")
        return status

    def progress(self, phase):
        if self.api.update_run(self.run_id, phase=phase, stats=self.stats).get("stopRequested"):
            raise Stopped

    # ── measurements ─────────────────────────────────────────────────────
    def position(self):
        """Until when we have everything, or None to start from the beginning."""
        try:
            saved = json.loads(self.position_file.read_text())
        except (OSError, ValueError):
            return None
        if saved.get("historyFrom") != self.history_from or not self.api.state("measurement"):
            return None
        return saved["until"]

    def measurements(self):
        since, until, offset = self.position(), None, None
        while True:
            page = self.withings.call("/measure", "getmeas", lastupdate=since, offset=offset)
            until = until or int(page.get("updatetime") or 0)   # of the first page: later changes come next time
            records = [self.record(group, page.get("timezone")) for group in page.get("measuregrps") or []]
            records = [r for r in records if not self.history_from or r["day"] >= self.history_from]
            if records:
                self.api.store(records)
                self.stats["stored"] += len(records)
            if not page.get("more") or page.get("offset") in (None, offset):
                break
            offset = page["offset"]
            self.progress("measurements")
        if until:
            self.position_file.write_text(json.dumps({"until": until, "historyFrom": self.history_from}))

    def record(self, group, zone):
        payload = {**group, "timezone": group.get("timezone") or zone}
        return {"kind": "measurement", "key": str(group["grpid"]), "day": local_day(group["date"], payload["timezone"]),
                "status": "ok", "payload": payload, "hash": fingerprint(payload), "error": None}

    # ── devices and goals: stored again only on days they changed ────────
    def snapshot(self, kind, action, field):
        try:
            payload = self.withings.call("/v2/user", action).get(field)
        except Refused as e:   # not worth losing the weigh-ins for
            self.stats["errors"] += 1
            self.api.store([{"kind": kind, "key": self.today, "day": self.today, "status": "error",
                             "payload": None, "hash": None, "error": str(e)}])
            return
        stored = [r for r in self.api.state(kind) if r["status"] == "ok"]
        latest = max(stored, key=lambda r: r["key"], default=None)
        if not payload or latest and latest["hash"] == fingerprint(payload):
            return
        self.api.store([{"kind": kind, "key": self.today, "day": self.today, "status": "ok",
                         "payload": payload, "hash": fingerprint(payload), "error": None}])
        self.stats["stored"] += 1
