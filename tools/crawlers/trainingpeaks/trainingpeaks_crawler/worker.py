"""Waits for orders from the API: take the calendar address, read the calendar, or forget the address."""

import json
import os
import time
import traceback
from pathlib import Path
from zoneinfo import ZoneInfo

from .feed import Feed, check
from .ical import events
from .sync import FeedError, Sync

MANIFEST = json.loads(Path(__file__).with_name("crawler.json").read_text())
POLL_SECONDS = 3


class Worker:
    def __init__(self, api, tokens: Path, log=print, feed=None, zone=None):
        self.api, self.log = api, log
        self.feed = feed or Feed(tokens / "calendar.json")
        self.zone = zone if zone is not None and not isinstance(zone, str) else ZoneInfo(zone or os.environ.get("TZ") or "Europe/Amsterdam")

    def forever(self):
        self.api.register(MANIFEST)
        self.log("Ready" if self.feed.url else "Ready, waiting for the calendar address")
        while True:
            try:
                self.step()
            except Exception as e:
                self.log(f"{type(e).__name__} {where(e)}")   # never the text: it could hold the address
            time.sleep(POLL_SECONDS)

    def step(self):
        order = self.api.poll()
        command = order.get("command")
        if command == "login":
            self.login(order.get("url"))
        elif command == "run":
            if self.feed.url:
                Sync(self.api, self.feed, self.zone, self.log).run()
        elif command == "forget" and self.feed.url:
            self.feed.forget()
            self.log("Calendar address removed")

    def login(self, url):
        try:
            url = check(url)
            found = events(self.feed.read(url), self.zone)
        except (ValueError, FeedError) as e:
            self.log("The calendar address was not accepted")
            self.api.login_state("failed", str(e))
            return
        except Exception as e:
            self.log(f"Reading the calendar went wrong: {type(e).__name__} {where(e)}")
            self.api.login_state("failed", "The calendar could not be read. Try again later.")
            return
        self.feed.save(url)
        self.log(f"Calendar address saved; it has {len(found)} events now")
        self.api.login_state("connected", account_name=f"Calendar feed, {len(found)} events")


def where(error):
    """File, line and function of a fault, without any values: those could hold the address."""
    frames = traceback.extract_tb(error.__traceback__)
    return " < ".join(f"{Path(f.filename).name}:{f.lineno} {f.name}" for f in reversed(frames[-3:]))
