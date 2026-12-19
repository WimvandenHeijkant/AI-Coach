"""Small pure helpers to judge and fingerprint what Garmin returned."""

import hashlib
import io
import json
import zipfile

# Keys that are filled in even when there is nothing to report.
_LABELS = ("userprofile", "date", "timestamp", "descriptor", "gmt", "local")
_WORN = ("totalSteps", "restingHeartRate", "maxHeartRate", "averageStressLevel",
         "sleepingSeconds", "activeKilocalories", "bodyBatteryMostRecentValue")


def clean(value):
    """Postgres cannot store NUL characters in JSON; drop them."""
    if isinstance(value, str):
        return value.replace("\x00", "")
    if isinstance(value, list):
        return [clean(v) for v in value]
    if isinstance(value, dict):
        return {str(k).replace("\x00", ""): clean(v) for k, v in value.items()}
    return value


def is_empty(payload) -> bool:
    """True only if there is clearly nothing in it. In doubt: not empty."""
    if payload is None or payload in ([], {}, ""):
        return True
    if isinstance(payload, dict):
        return all(v is None or v in ([], {}, "") for k, v in payload.items()
                   if not any(label in k.lower() for label in _LABELS))
    return False


def watch_worn(summary) -> bool:
    return isinstance(summary, dict) and any((summary.get(k) or 0) > 0 for k in _WORN)


def fingerprint(payload) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def activity_fingerprint(activity: dict) -> str:
    """Ignores owner fields, such as profile picture links, that change by themselves."""
    return fingerprint({k: v for k, v in activity.items() if not k.startswith(("owner", "userRoles"))})


def unpack(data: bytes) -> tuple[bytes, str]:
    """Garmin sends the original file in a zip. Return the file and its extension."""
    if not data.startswith(b"PK"):
        return data, "fit" if data[8:12] == b".FIT" else "bin"
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        files = [f for f in archive.infolist() if not f.is_dir()]
        if len(files) != 1:
            return data, "zip"
        ext = files[0].filename.rsplit(".", 1)[-1].lower() if "." in files[0].filename else "bin"
        return archive.read(files[0]), ext if ext.isalnum() else "bin"
