"""Keeps the map data of the route planner up to date: BRouter's tiles of 5 by 5 degrees, from brouter.de.

Which tiles comes from AI Coach: those where you train. Only the names of those tiles go out, such as E5_N50.
Every hour it asks; a tile is fetched when it is new, and again after 30 days, as OpenStreetMap changes.
"""

import os
import re
import sys
import time
from pathlib import Path

import requests

TILE = re.compile(r"^[EW]\d{1,3}_[NS]\d{1,2}$")
MOST_BYTES = 1_000_000_000
OLD = 30 * 86400


def log(message):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), message, flush=True)


def wanted(api, key):
    r = requests.get(f"{api}/worker/map-tiles", headers={"Authorization": f"Bearer {key}"}, timeout=60)
    r.raise_for_status()
    return [t for t in r.json().get("tiles", []) if TILE.match(t)]


def fetch(source, folder: Path, tile):
    target = folder / f"{tile}.rd5"
    if target.exists() and time.time() - target.stat().st_mtime < OLD:
        return False
    part = folder / f".{tile}.part"
    with requests.get(f"{source}/{tile}.rd5", stream=True, timeout=120) as r:
        r.raise_for_status()
        size = 0
        with open(part, "wb") as f:
            for chunk in r.iter_content(1 << 20):
                size += len(chunk)
                if size > MOST_BYTES:
                    raise ValueError("too large")
                f.write(chunk)
    part.replace(target)   # BRouter sees the whole file or the old one, never half
    return True


def once(env, folder):
    for tile in wanted(env["WEB_API_URL"].rstrip("/"), env["CRAWLER_API_KEY"]):
        try:
            if fetch(env.get("MAPS_URL", "https://brouter.de/brouter/segments4").rstrip("/"), folder, tile):
                log(f"Map data for {tile} fetched")
        except Exception as e:
            log(f"Map data for {tile} not fetched: {type(e).__name__}")


if __name__ == "__main__":
    folder = Path(os.environ.get("SEGMENTS_DIR", "/segments4"))
    while True:
        try:
            once(os.environ, folder)
        except Exception as e:
            log(f"Could not ask AI Coach which maps are needed: {type(e).__name__}")
            time.sleep(300)
            continue
        time.sleep(int(os.environ.get("CHECK_SECONDS", 3600)))
