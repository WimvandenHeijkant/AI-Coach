"""The secret address of the calendar feed: checked, kept here only, and read."""

import json
import os
import re
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import requests

from .sync import FeedError

MOST_BYTES = 5_000_000


def check(url):
    """https or webcal, on trainingpeaks.com, without a user name or password in it. Gives the https address."""
    url = (url or "").strip()
    if url.lower().startswith("webcal://"):
        url = "https://" + url[len("webcal://"):]
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or parts.username or parts.password or parts.port not in (None, 443) \
            or not (host == "trainingpeaks.com" or host.endswith(".trainingpeaks.com")):
        raise ValueError("That is not a TrainingPeaks calendar address. It starts with webcal:// and is on trainingpeaks.com.")
    return url


class Feed:
    def __init__(self, file: Path, http=None):
        self.file, self.http = file, http or requests.Session()
        self.url = None
        try:
            self.url = json.loads(file.read_text())["url"]
        except (OSError, ValueError, KeyError):
            pass

    def save(self, url):
        self.file.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.file.with_suffix(".tmp")
        with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
            json.dump({"url": url}, f)
        tmp.replace(self.file)
        self.url = url

    def forget(self):
        self.file.unlink(missing_ok=True)
        self.url = None

    def read(self, url=None):
        """The calendar as text. Never says the address in an error: it is the secret."""
        # TrainingPeaks sends the address on to its API (tpapi.trainingpeaks.com). Followed only within trainingpeaks.com, over https.
        url = url or self.url
        for _ in range(4):
            try:
                r = self.http.get(url, timeout=30, stream=True, allow_redirects=False,
                                  headers={"User-Agent": "AI Coach calendar reader", "Accept": "text/calendar"})
            except requests.RequestException:
                raise FeedError("TrainingPeaks could not be reached. Trying again later.") from None
            if r.status_code not in (301, 302, 303, 307, 308):
                break
            try:
                url = check(urljoin(url, r.headers.get("Location", "")))
            except ValueError:
                raise FeedError("TrainingPeaks sent the calendar elsewhere than to trainingpeaks.com.") from None
        else:
            raise FeedError("TrainingPeaks sent the calendar on too often.")
        if r.status_code in (400, 401, 403, 404, 410):
            raise FeedError("TrainingPeaks does not know this calendar address (any more). Paste the current one.")
        if r.status_code != 200:
            raise FeedError(f"TrainingPeaks answered with status {r.status_code}. Trying again later.")
        body = b""
        for chunk in r.iter_content(65536):
            body += chunk
            if len(body) > MOST_BYTES:
                raise FeedError("The calendar is larger than expected.")
        text = body.decode("utf-8", errors="replace")
        if "BEGIN:VCALENDAR" not in text:
            raise FeedError("This address gives no calendar.")
        return text
