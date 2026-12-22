"""One sync run. Every run does the same: fetch whatever is missing or may
still change, newest first. The first run is simply the one where everything
is missing, so it can be stopped at any point and the next run continues.
"""

import time
from datetime import date, datetime, timedelta, timezone

from . import kinds
from .fetch import AuthRequired, FetchError, RateLimited, Stopped
from .payload import (activity_fingerprint, clean, fingerprint, is_empty, unpack, watch_worn)

SETTLE = timedelta(days=3)      # watches sync late: a period may change until 3 days after it ends
RECENT_DAYS = 7                 # handled first, so today's data never waits for old history
REFRESH = timedelta(hours=3)    # what may still change is fetched again in a full run when older than this
FULL_LIST = timedelta(days=1)   # the whole activity list is gone through once a day; else up to what is known
QUICK_DAYS = 2                  # a quick run: today and yesterday
BLOCK = 28
FIRST_DAY = date(2006, 1, 1)
MAX_ATTEMPTS = 5                # give up on an item after this many failed runs
KIND_ERROR_LIMIT = 5            # failures in a row before a kind is skipped for this run
OUTAGE_LIMIT = 10               # failures in a row, over all kinds, that mean Garmin is down
EMPTY_BLOCKS_STOP = 13          # a year without steps, before the first activity: nothing older
EMPTY_DAYS_STOP = 180           # days worn without e.g. HRV: the watch did not measure it yet


MARKER = "sync_marker"          # when the sync last did something, such as going through the whole activity list


class Outage(Exception):
    pass


class Paused(Exception):
    """This run has used its time; the next one continues where it stopped."""


class Sync:
    def __init__(self, api, fetch, today=None, log=print, batch=25, max_hours=6,
                 off=(), history_from=None, chores=None, quick=False):
        self.api, self.fetch, self.log, self.batch = api, fetch, log, batch
        self.chores = chores   # called when the API has something to do in Garmin, such as a new workout
        self.today = today or date.today()
        self.states, self.buffer, self.kind_errors = {}, [], {}
        self.errors_in_row = 0
        self.stats = {"stored": 0, "errors": 0, "files": 0}
        self.run_id = None
        self.off = set(off)                 # kinds switched off in the GUI
        self.oldest = max(FIRST_DAY, history_from or FIRST_DAY)
        self.checked_at = time.monotonic()
        self.started = time.monotonic()
        self.deadline = self.started + max_hours * 3600
        # A quick run fetches only what changes during the day, and always; a full run skips what it fetched a moment ago.
        self.quick = quick
        self.refresh = None if quick else REFRESH

    # ── run ──────────────────────────────────────────────────────────────
    def run(self) -> str:
        self.run_id = self.api.start_run(quick=True) if self.quick else self.api.start_run()
        status, message = "completed", None
        phases = (self.quick_days, self.quick_activities, self.quick_plan) if self.quick else \
            (self.recent_days, self.recent_ranges, self.snapshots, self.last_year, self.activities, self.ranges, self.older_days)
        try:
            for phase in phases:
                self.phase = phase.__name__
                self.log(f"Phase: {self.phase}")
                self.progress()
                phase()
                self.flush()
        except Paused:
            self.log("Time for this run is up; the next run continues")
        except AuthRequired as e:
            status, message = "auth_required", str(e)
        except RateLimited as e:
            status, message = "rate_limited", str(e)
        except Stopped:
            status = "stopped"
        except Outage as e:
            status, message = "failed", str(e)
        except Exception as e:
            self.api.update_run(self.run_id, status="failed", message=type(e).__name__, stats=self.stats)
            raise
        self.flush()
        self.api.update_run(self.run_id, status=status, message=message, stats=self.stats)
        self.log(f"Run {status}: {self.stats}")
        return status

    def progress(self):
        self.checked_at = time.monotonic()
        answer = self.api.update_run(self.run_id, phase=self.phase, stats=self.stats)
        if answer.get("stopRequested"):
            raise Stopped
        if answer.get("chores") and self.chores:
            self.chores()

    def check_time(self):
        """Long phases end in time, so that a new run picks up today's data first."""
        if time.monotonic() > self.deadline:
            raise Paused

    def wait(self, seconds):
        """Sleep, while still reporting progress and noticing a stop request."""
        until = time.monotonic() + seconds
        while True:
            if self.run_id and time.monotonic() - self.checked_at > 5:
                self.progress()
            left = until - time.monotonic()
            if left <= 0:
                return
            time.sleep(min(left, 5))

    # ── storing ──────────────────────────────────────────────────────────
    def state(self, kind):
        if kind not in self.states:
            self.states[kind] = self.api.state(kind)
        return self.states[kind]

    def put(self, kind, key, day, status, payload=None, hash_=None, error=None):
        self.buffer.append({"kind": kind, "key": key, "day": day, "status": status,
                            "payload": payload, "hash": hash_, "error": error})
        old = self.state(kind).get(key)
        if status == "error":
            self.stats["errors"] += 1
            attempts = (old or {}).get("attempts", 0) + 1
            self.state(kind)[key] = {**(old or {"status": "error", "hash": None}), "key": key, "attempts": attempts,
                                     "fetchedAt": (old or {}).get("fetchedAt") or _now().isoformat()}
        else:
            self.stats["stored"] += 1
            keep = old and old["status"] == "ok" and status == "empty"
            self.state(kind)[key] = {"key": key, "status": "ok" if keep else status, "attempts": 0,
                                     "hash": old["hash"] if keep else hash_, "fetchedAt": _now().isoformat()}
        if len(self.buffer) >= self.batch:
            self.flush()
            self.progress()

    def flush(self):
        if self.buffer:
            self.api.store(self.buffer)
            self.buffer = []

    def needed(self, kind, key, last_day=None):
        """Missing, failed before, or fetched while the period could still change."""
        have = self.state(kind).get(key)
        if have is None:
            return True
        if have["attempts"]:
            return have["attempts"] < MAX_ATTEMPTS
        if last_day is None:
            return False
        if self.quick:   # only what changes during the day: always
            return True
        settled = datetime.combine(last_day + SETTLE, datetime.min.time(), timezone.utc)
        fetched = datetime.fromisoformat(have["fetchedAt"].replace("Z", "+00:00"))
        if fetched >= settled:
            return False
        # The plan ahead is cheap and changes any moment: never skipped for being recent.
        return self.refresh is None or kind in kinds.FUTURE_RANGES or fetched < _now() - self.refresh

    def attempt(self, kind, key, day, call, *args):
        """Fetch one thing. Returns (succeeded, payload); failures are recorded."""
        if self.kind_errors.get(kind, 0) >= KIND_ERROR_LIMIT:
            return False, None
        try:
            payload = self.fetch(call, *args)
        except FetchError as e:
            self.kind_errors[kind] = self.kind_errors.get(kind, 0) + 1
            if self.kind_errors[kind] == KIND_ERROR_LIMIT:
                self.log(f"Skipping '{kind}' for this run: {KIND_ERROR_LIMIT} failures in a row ({e})")
            if not e.refused:
                self.errors_in_row += 1
                if self.errors_in_row >= OUTAGE_LIMIT:
                    raise Outage("Garmin does not respond; trying again later") from e
            self.put(kind, key, day, "error", error=str(e))
            return False, None
        self.errors_in_row = self.kind_errors[kind] = 0
        return True, payload if isinstance(payload, bytes) else clean(payload)

    def get(self, kind, key, day, call, *args, empty=is_empty, after=None):
        ok, payload = self.attempt(kind, key, day, call, *args)
        if ok:
            if after:
                after(kind, payload)
            self.put(kind, key, day, "empty" if empty(payload) else "ok", payload, fingerprint(payload))
        return ok

    # ── phases ───────────────────────────────────────────────────────────
    def wanted(self, names):
        return {k: v for k, v in names.items() if k not in self.off}

    def recent_days(self):
        for n in range(RECENT_DAYS):
            self.one_day(self.today - timedelta(days=n), self.wanted(kinds.DAILY))

    def recent_ranges(self):
        """What is planned, and the current block."""
        current = self.today.toordinal() // BLOCK
        for block in range(current + 1, current + 4):
            self.one_block(block, kinds.FUTURE_RANGES)
        self.one_block(current, kinds.RANGES)
        for block in range(current - 1, current - 14, -1):   # a year, before the long phases
            self.one_block(block, kinds.YEAR_FIRST)

    # ── a quick run ──────────────────────────────────────────────────────
    def quick_days(self):
        wanted = {k: v for k, v in self.wanted(kinds.DAILY).items() if k in kinds.QUICK_DAILY}
        for n in range(QUICK_DAYS):
            self.one_day(self.today - timedelta(days=n), wanted)

    def quick_activities(self):
        """The newest activities: one page, and the details of what is new or changed."""
        if kinds.ACTIVITY in self.off:
            return
        for activity in self.fetch(lambda g, s: g.get_activities(s, 20), 0) or []:
            if (activity.get("startTimeLocal") or "9999")[:10] >= self.oldest.isoformat():
                self.one_activity(clean(activity))

    def quick_plan(self):
        current = self.today.toordinal() // BLOCK
        self.one_block(current, kinds.FUTURE_RANGES)
        self.one_block(current + 1, kinds.FUTURE_RANGES)
        self.one_block(current, kinds.QUICK_RANGES)

    def snapshots(self):
        key = self.today.isoformat()
        for kind, call in self.wanted(kinds.SNAPSHOTS).items():
            ok, payload = self.attempt(kind, key, key, call)
            if not ok or is_empty(payload):
                continue
            stored = [r for r in self.state(kind).values() if r["status"] == "ok"]
            latest = max(stored, key=lambda r: r["key"], default=None)
            if latest is None or latest["hash"] != fingerprint(payload):
                self.put(kind, key, key, "ok", payload, fingerprint(payload))

    def last_year(self):
        active = {k: v for k, v in self.wanted(kinds.DAILY).items() if k in kinds.DAY_ESSENTIALS}
        for n in range(RECENT_DAYS, 366):
            day = self.today - timedelta(days=n)
            if day < self.oldest:
                return
            self.check_time()
            self.stats["position"] = day.isoformat()
            self.one_day(day, active)

    def activities(self):
        if kinds.ACTIVITY in self.off:
            return
        start, size = 0, 100
        marker = self.state(MARKER).get("activities")
        whole = marker is None or datetime.fromisoformat(marker["fetchedAt"].replace("Z", "+00:00")) < _now() - FULL_LIST
        while True:
            page = self.fetch(lambda g, s: g.get_activities(s, size), start) or []
            before = self.stats["stored"]
            for activity in page:
                # Leave half of the run for the rest of the history.
                if time.monotonic() > (self.started + self.deadline) / 2:
                    self.log(f"Activities checked: {start}; the next run continues")
                    return
                if (activity.get("startTimeLocal") or "9999")[:10] >= self.oldest.isoformat():
                    self.one_activity(clean(activity))
                start += 1
                self.stats["activitiesChecked"] = start
            self.log(f"Activities checked: {start}")
            if len(page) < size:
                self.put(MARKER, "activities", self.today.isoformat(), "ok", {"wholeListOn": self.today.isoformat()}, self.today.isoformat())
                return
            if not whole and self.stats["stored"] == before:
                self.log("Nothing new on this page; the whole list again within a day")
                return

    def one_activity(self, activity):
        key = str(activity["activityId"])
        day = (activity.get("startTimeLocal") or "")[:10] or None
        hash_ = activity_fingerprint(activity)
        have = self.state(kinds.ACTIVITY).get(key)
        changed = have is None or have["hash"] != hash_
        children = self.activity_parts(key, day, refresh=changed)
        for child in children:   # the legs of a multisport activity
            self.activity_parts(str(child), day, refresh=changed)
        if changed:
            self.put(kinds.ACTIVITY, key, day, "ok", activity, hash_)

    def activity_parts(self, key, day, refresh):
        children = []
        for kind, call in self.wanted(kinds.ACTIVITY_DETAILS).items():
            if not (refresh or self.needed(kind, key)):
                continue
            ok, payload = self.attempt(kind, key, day, call, key)
            if ok:
                self.put(kind, key, day, "empty" if is_empty(payload) else "ok", payload, fingerprint(payload))
                if kind == "activity_detail" and isinstance(payload, dict):
                    children = (payload.get("metadataDTO") or {}).get("childIds") or []
        if kinds.ACTIVITY_FILE not in self.off and self.needed(kinds.ACTIVITY_FILE, key):   # the recording itself never changes
            self.activity_file(key, day)
        return children

    def activity_file(self, key, day):
        kind = kinds.ACTIVITY_FILE
        ok, data = self.attempt(kind, key, day, lambda g, i: g.download_activity(
            i, g.ActivityDownloadFormat.ORIGINAL), key)
        if not ok:
            return
        if not data:   # entered by hand: there is no recording
            self.put(kind, key, day, "empty")
            return
        content, ext = unpack(data)
        self.api.store_file(kind, key, ext, day, content)
        self.state(kind)[key] = {"key": key, "status": "ok", "attempts": 0, "hash": None,
                                 "fetchedAt": _now().isoformat()}
        self.stats["files"] += 1

    def ranges(self):
        """Walk back in blocks of 28 days until there is nothing older."""
        current = self.today.toordinal() // BLOCK
        oldest_activity = self.oldest_activity_day()
        empty_blocks, block = 0, current
        self.first_day = oldest_activity
        while True:
            start = date.fromordinal(block * BLOCK)
            if start + timedelta(days=BLOCK) <= self.oldest or (empty_blocks >= EMPTY_BLOCKS_STOP and start < oldest_activity):
                return
            if block != current:   # done in recent_ranges
                self.check_time()
                self.one_block(block, kinds.RANGES)
            steps = self.state("daily_steps").get(start.isoformat())
            if steps and steps["status"] == "empty":
                empty_blocks += 1
            else:
                empty_blocks = 0
                self.first_day = min(self.first_day, start)
            block -= 1

    def one_block(self, block, names):
        start = date.fromordinal(block * BLOCK)
        last = start + timedelta(days=BLOCK - 1)
        self.stats["position"] = min(start, self.today).isoformat()
        for kind in names:
            if kind in self.off:
                continue
            if self.needed(kind, start.isoformat(), last):
                end = last if kind in kinds.FUTURE_RANGES else min(last, self.today)
                empty = is_empty
                if kind == "daily_steps":
                    empty = no_steps
                elif kind in kinds.FUTURE_RANGES:   # an emptied calendar must replace the old one
                    empty = lambda p: p is None
                self.get(kind, start.isoformat(), start.isoformat(), kinds.RANGES[kind],
                         start.isoformat(), end.isoformat(), empty=empty, after=self.remember_planned)

    def remember_planned(self, kind, payload):
        if kind != kinds.SCHEDULE or not isinstance(payload, list):
            return
        for entry in payload:
            key, hash_ = entry.get("workoutScheduleId"), fingerprint(entry)
            if key and (self.state(kinds.PLANNED_WORKOUT).get(str(key)) or {}).get("hash") != hash_:
                self.put(kinds.PLANNED_WORKOUT, str(key), entry.get("calendarDate"), "ok", entry, hash_)

    def oldest_activity_day(self):
        self.flush()
        days = [r["firstDay"] for r in self.api.status()["kinds"]
                if r["kind"] == kinds.ACTIVITY and r["firstDay"]]
        return date.fromisoformat(min(days)) if days else self.today

    def older_days(self):
        active, empty_days = self.wanted(kinds.DAILY), dict.fromkeys(kinds.DAILY, 0)
        day = self.today - timedelta(days=RECENT_DAYS)
        first_day = max(self.first_day, self.oldest)
        span = max((day - first_day).days, 1)
        while day >= first_day:
            self.stats["position"] = day.isoformat()
            self.stats["percent"] = min(99, round(100 * (1 - (day - first_day).days / span)))
            self.check_time()
            if self.one_day(day, active):
                for kind in [k for k in active if k != kinds.DAY_SUMMARY]:
                    have = self.state(kind).get(day.isoformat())
                    if have and have["status"] == "empty":
                        empty_days[kind] += 1
                    elif have and have["status"] == "ok":
                        empty_days[kind] = 0
                    if empty_days[kind] >= EMPTY_DAYS_STOP:
                        self.log(f"No '{kind}' for {EMPTY_DAYS_STOP} worn days; not looking before {day}")
                        del active[kind]
            if day.day == 1:
                self.log(f"Days done back to {day}")
            day -= timedelta(days=1)

    def one_day(self, day, active) -> bool:
        """Returns whether the watch was worn."""
        key = day.isoformat()
        if self.needed(kinds.DAY_SUMMARY, key, day):
            self.get(kinds.DAY_SUMMARY, key, key, kinds.DAILY[kinds.DAY_SUMMARY], key,
                     empty=lambda p: not watch_worn(p))
        if (self.state(kinds.DAY_SUMMARY).get(key) or {}).get("status") == "empty":
            return False
        for kind, call in active.items():
            if kind != kinds.DAY_SUMMARY and self.needed(kind, key, day):
                self.get(kind, key, key, call, key)
        return True


def no_steps(payload):
    if payload and not isinstance(payload, list):
        return False
    return not any((d.get("totalSteps") or 0) > 0 for d in payload or [])


def _now():
    return datetime.now(timezone.utc)
