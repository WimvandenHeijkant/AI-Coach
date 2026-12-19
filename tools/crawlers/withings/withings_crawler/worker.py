"""Waits for orders from the API: sign in, run a sync, or forget the session."""

import json
import time
from pathlib import Path

from .client import AUTHORIZE_URL, RateLimited, Refused, Unavailable
from .sync import Sync

MANIFEST = json.loads(Path(__file__).with_name("crawler.json").read_text())
POLL_SECONDS = 3   # also short enough for the sign-in code, which is valid for 30 seconds


class Worker:
    def __init__(self, api, withings, tokens: Path, log=print, authorize_url=AUTHORIZE_URL):
        self.api, self.withings, self.log = api, withings, log
        self.position_file = tokens / "position.json"
        configured = bool(withings.client_id and withings.client_secret)
        # The client ID is public; the secret stays here.
        self.manifest = {**MANIFEST, "login": {**MANIFEST["login"], "authorizeUrl": authorize_url,
                                               "clientId": withings.client_id if configured else None}}

    def forever(self):
        self.api.register(self.manifest)
        self.log("Ready" if self.manifest["login"]["clientId"] else "Ready, but WITHINGS_CLIENT_ID and WITHINGS_CLIENT_SECRET are not set")
        while True:
            try:
                self.step()
            except Exception as e:
                self.log(f"{type(e).__name__}: {e}")
            time.sleep(POLL_SECONDS)

    def step(self):
        order = self.api.poll()
        command = order.get("command")
        if command == "login":
            self.login(order["code"], order["redirectUri"])
        elif command == "run":
            Sync(self.api, self.withings, self.position_file, order["config"], self.log).run()
        elif command == "forget" and self.withings.token_file.exists():
            self.withings.token_file.unlink()
            self.position_file.unlink(missing_ok=True)
            self.log("Withings session removed")

    def login(self, code, redirect_uri):
        try:
            self.withings.sign_in(code, redirect_uri)
        except Refused as e:
            problem = f"Withings did not accept the sign-in (status {e.status}). Check the client ID, the secret and the callback URL, and try again."
        except RateLimited:
            problem = "Withings gets too many requests. Try again in a few minutes."
        except Unavailable:
            problem = "Withings could not be reached. Try again later."
        else:
            self.position_file.unlink(missing_ok=True)   # it may be another account
            self.log("Signed in")
            self.api.login_state("connected")
            return
        self.log(f"Sign-in failed: {problem}")
        self.api.login_state("failed", problem)
