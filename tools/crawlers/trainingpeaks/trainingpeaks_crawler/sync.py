"""One run: the calendar feed read, each event stored as it is, and which events the feed has now."""

import hashlib
import json
import time
from datetime import date
from zoneinfo import ZoneInfo

from .ical import events


class Stopped(Exception):
    pass


def fingerprint(payload):
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def record(kind, key, day, payload):
    return {"kind": kind, "key": key, "day": day, "status": "ok", "payload": payload, "hash": fingerprint(payload), "error": None}


class Sync:
    def __init__(self, api, feed, zone, log=print, today=None):
        self.api, self.feed, self.log = api, feed, log
        self.zone = ZoneInfo(zone) if isinstance(zone, str) else zone
        self.today = (today or date.today()).isoformat()
        self.stats = {"stored": 0, "errors": 0}

    def run(self):
        run_id = self.api.start_run()
        status, message = "completed", None
        try:
            if self.api.update_run(run_id, phase="calendar", stats=self.stats).get("stopRequested"):
                raise Stopped
            found = events(self.feed.read(), self.zone)
            records = [record("tp_event", e["UID"][:200], e.get("DTSTART_DAY") or self.today,
                              {"uid": e["UID"], "title": e.get("SUMMARY"), "description": e.get("DESCRIPTION"), "start": e.get("DTSTART"),
                               "end": e.get("DTEND"), "allDay": e.get("DTSTART_ALLDAY", False), "day": e.get("DTSTART_DAY"),
                               "properties": {k: v for k, v in e.items() if k not in ("UID", "SUMMARY", "DESCRIPTION") and not k.startswith("DT")}})
                       for e in found]
            days = sorted(r["day"] for r in records)
            # what the feed holds now: an event that is gone from it was removed in TrainingPeaks
            records.append(record("tp_calendar", "current", self.today, {"uids": [r["payload"]["uid"] for r in records],
                                                                          "from": days[0] if days else None, "to": days[-1] if days else None,
                                                                          "readAt": int(time.time())}))
            self.api.store(records)
            self.stats["stored"] += len(records) - 1
        except Stopped:
            status = "stopped"
        except FeedError as e:
            status, message = "failed", str(e)
        self.api.update_run(run_id, status=status, message=message, stats=self.stats)
        self.log(f"Run {status}: {self.stats}")
        return status


class FeedError(Exception):
    pass
