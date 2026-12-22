"""A made-up Garmin account and an in-memory copy of our API. No real data."""

import io
import zipfile
from datetime import date, datetime, timedelta, timezone

from garminconnect import (Garmin, GarminConnectAuthenticationError, GarminConnectConnectionError,
                           GarminConnectTooManyRequestsError)

TODAY = date(2026, 12, 19)
FIT = b"\x0e\x10\x00\x00\x00\x00\x00\x00.FITdata"


def zipped(*names):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for n in names:
            z.writestr(n, FIT)
    return buf.getvalue()


class FakeGarmin:
    """Watch worn for the last `days` days, HRV only in the last `hrv_days`."""

    ActivityDownloadFormat = Garmin.ActivityDownloadFormat

    def __init__(self, days=40, hrv_days=None, activities=3):
        self.first = TODAY - timedelta(days=days - 1)
        self.hrv_first = TODAY - timedelta(days=(hrv_days or days) - 1)
        self.activities = [{"activityId": 1000 + n, "activityName": f"Ride {n}",
                            "startTimeLocal": f"{TODAY - timedelta(days=n * 10)} 08:00:00"} for n in range(activities)]
        self.calls, self.fail = [], {}

    def count(self, name):
        return sum(1 for c in self.calls if c[0] == name)

    def __getattr__(self, name):
        if not name.startswith(("get_", "download_")):
            raise AttributeError(name)

        def call(*args, **kwargs):
            self.calls.append((name, args))
            if name in self.fail:
                raise self.fail[name]
            special = getattr(self, "_" + name, None) if name in SPECIAL else None
            return special(*args, **kwargs) if special else {"value": 1, "note": "a\x00b"}
        return call

    def _get_user_summary(self, d):
        worn = date.fromisoformat(d) >= self.first
        return {"calendarDate": d, "dailyStepGoal": 8000, "totalSteps": 5000 if worn else None}

    def _get_hrv_data(self, d):
        return {"hrvSummary": {"weeklyAvg": 50}} if date.fromisoformat(d) >= self.hrv_first else None

    def _get_daily_steps(self, a, b):
        return [{"calendarDate": b, "totalSteps": 5000}] if date.fromisoformat(b) >= self.first else []

    def _get_activities(self, start, limit):
        return self.activities[start:start + limit]

    def _get_workouts(self, start, limit):
        return []

    def _download_activity(self, i, fmt):
        return zipped(f"{i}_ACTIVITY.fit")


SPECIAL = {n[1:] for n in vars(FakeGarmin) if n.startswith(("_get_", "_download_"))}


class MemoryApi:
    """Follows the same rules as the SQL in app/api/src/routes/ingest.js."""

    def __init__(self):
        self.rows, self.files, self.runs, self.now, self.stop = {}, {}, [], None, False

    def state(self, kind):
        return {k[1]: {x: r[x] for x in ("key", "status", "hash", "attempts", "fetchedAt")}
                for k, r in self.rows.items() if k[0] == kind}

    def store(self, records):
        for r in records:
            old = self.rows.get((r["kind"], r["key"]))
            now = self.now or datetime.now(timezone.utc).isoformat()
            if r["status"] == "error":
                base = old or {**r, "attempts": 0, "fetchedAt": now}
                new = {**base, "attempts": base["attempts"] + 1}
            elif old and old["status"] == "ok" and r["status"] == "empty":
                new = {**old, "attempts": 0, "fetchedAt": now}
            else:
                new = {**r, "attempts": 0, "fetchedAt": now}
            self.rows[(r["kind"], r["key"])] = new

    def store_file(self, kind, key, ext, day, data):
        self.files[f"{key}.{ext}"] = data
        self.store([{"kind": kind, "key": key, "day": day, "status": "ok", "payload": {}, "hash": "f", "error": None}])

    def start_run(self, quick=False):
        self.runs.append({"quick": True} if quick else {})
        return len(self.runs)

    def update_run(self, run_id, **fields):
        self.runs[run_id - 1].update(fields)
        return {"stopRequested": self.stop}

    def status(self):
        days = [r["day"] for k, r in self.rows.items() if k[0] == "activity"]
        return {"kinds": [{"kind": "activity", "firstDay": min(days)}] if days else []}


auth_error = GarminConnectAuthenticationError("401")
rate_error = GarminConnectTooManyRequestsError("429")
outage_error = GarminConnectConnectionError("API call HTTP error: API Error 503")
refused_error = GarminConnectConnectionError("API call client error (400): nope")
