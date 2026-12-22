"""A small reader for iCalendar (RFC 5545): the events of a calendar feed, nothing more."""

import re
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

ESCAPES = {"n": "\n", "N": "\n", "\\": "\\", ",": ",", ";": ";"}


def unfold(text):
    return re.sub(r"\r?\n[ \t]", "", text).splitlines()


def unescape(value):
    return re.sub(r"\\(.)", lambda m: ESCAPES.get(m.group(1), m.group(1)), value)


def split(line):
    """NAME;PARAM=x:VALUE -> (NAME, {PARAM: x}, VALUE). A colon inside a quoted parameter is not the end."""
    quoted, at = False, None
    for i, ch in enumerate(line):
        if ch == '"':
            quoted = not quoted
        elif ch == ":" and not quoted:
            at = i
            break
    if at is None:
        return None
    head, value = line[:at], line[at + 1:]
    name, *params = head.split(";")
    return name.upper(), dict(p.split("=", 1) for p in params if "=" in p), value


def when(value, params, zone):
    """A date or a time, as ISO text, and the local day it falls on."""
    if params.get("VALUE") == "DATE" or re.fullmatch(r"\d{8}", value):
        d = date(int(value[:4]), int(value[4:6]), int(value[6:8]))
        return d.isoformat(), d.isoformat()
    m = re.fullmatch(r"(\d{8})T(\d{6})(Z?)", value)
    if not m:
        return value, None
    t = datetime.strptime(m.group(1) + m.group(2), "%Y%m%d%H%M%S")
    if m.group(3):
        t = t.replace(tzinfo=timezone.utc)
    else:
        try:
            t = t.replace(tzinfo=ZoneInfo(params.get("TZID", "").strip('"')) if params.get("TZID") else zone)
        except Exception:
            t = t.replace(tzinfo=zone)
    local = t.astimezone(zone)
    return t.isoformat(), local.date().isoformat()


def events(text, zone):
    out, current = [], None
    for line in unfold(text):
        parts = split(line)
        if not parts:
            continue
        name, params, value = parts
        if name == "BEGIN" and value.upper() == "VEVENT":
            current = {}
        elif name == "END" and value.upper() == "VEVENT" and current is not None:
            if current.get("UID"):
                out.append(current)
            current = None
        elif current is not None:
            if name in ("DTSTART", "DTEND"):
                current[name], current[name + "_DAY"] = when(value, params, zone)
                current[name + "_ALLDAY"] = params.get("VALUE") == "DATE" or len(value) == 8
            else:
                current[name] = unescape(value)
    return out
