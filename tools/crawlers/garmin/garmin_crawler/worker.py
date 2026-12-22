"""Waits for orders from the API: sign in, run a sync, put a workout in the Garmin calendar or take one off, or forget the session."""

import json
import os
import time
from datetime import date
from pathlib import Path

from garminconnect import Garmin, GarminConnectAuthenticationError, GarminConnectTooManyRequestsError

from .chores import do_chore
from .fetch import Fetcher
from .sync import Sync

MANIFEST = json.loads(Path(__file__).with_name("crawler.json").read_text())
POLL_SECONDS = 3
CODE_TIMEOUT = 10 * 60


class Cancelled(Exception):
    pass


def switched_off(groups):
    """The kinds that belong to the groups switched off in the GUI."""
    off = {g["id"] for g in MANIFEST["groups"] if g["id"] in groups or g.get("needs") in groups}
    return {kind for g in MANIFEST["groups"] if g["id"] in off for kind in g["kinds"]}


class Worker:
    def __init__(self, api, tokens: Path, log=print, make_client=Garmin, poll_seconds=POLL_SECONDS):
        self.api, self.tokens, self.log = api, tokens, log
        self.make_client, self.poll_seconds = make_client, poll_seconds
        self.token_file = tokens / "garmin_tokens.json"

    def forever(self):
        self.api.register(MANIFEST)
        self.log("Ready")
        while True:
            try:
                self.step()
            except Exception as e:
                self.log(f"{type(e).__name__}: {e}")
            time.sleep(self.poll_seconds)

    def step(self):
        order = self.api.poll()
        command = order.get("command")
        if command == "login":
            self.login(order["email"], order["password"])
        elif command == "run":
            self.run(order["config"], quick=order.get("quick") is True)
        elif command in ("add_workout", "remove_workout", "move_workout", "add_course", "remove_course"):
            client = self.open_session()
            if client is None:
                self.api.chore_done(order["id"], ok=False, problem="The Garmin session could not be opened. Connect Garmin again.")
            else:
                do_chore(client, self.api, order, self.log)
        elif command == "forget" and self.token_file.exists():
            self.token_file.unlink()
            self.log("Garmin session removed")

    # ── sign-in ──────────────────────────────────────────────────────────
    def login(self, email, password):
        self.log("Signing in to Garmin")
        client = self.make_client(email, password, prompt_mfa=self.ask_code)
        try:
            client.login()
            client.client.dump(str(self.tokens))
        except Cancelled:
            self.log("Sign-in cancelled")
            return
        except Exception as e:
            self.log(f"Sign-in failed: {type(e).__name__}")
            self.api.login_state("failed", login_problem(e))
            return
        self.log("Signed in")
        self.api.login_state("connected", account=getattr(client, "full_name", None))

    def ask_code(self):
        self.api.login_state("code_required")
        until = time.monotonic() + CODE_TIMEOUT
        while time.monotonic() < until:
            answer = self.api.login_code()
            if answer.get("cancelled"):
                break
            if answer.get("code"):
                return answer["code"]
            time.sleep(1)
        raise Cancelled

    def open_session(self):
        client = self.make_client()
        try:
            client.login(tokenstore=str(self.tokens))
        except Exception as e:
            self.log(f"Could not open the Garmin session: {type(e).__name__}")
            return None
        return client

    # ── sync ─────────────────────────────────────────────────────────────
    def run(self, config, quick=False):
        client = self.make_client()
        try:
            client.login(tokenstore=str(self.tokens))
        except Exception as e:
            expired = isinstance(e, GarminConnectAuthenticationError)
            self.log(f"Could not open the Garmin session: {type(e).__name__}")
            self.api.update_run(self.api.start_run(quick=quick), status="auth_required" if expired else "failed",
                                message="Garmin did not accept the saved session" if expired else "Garmin could not be reached")
            return
        since = config.get("historyFrom")
        fetch = Fetcher(client, float(os.environ.get("REQUEST_INTERVAL_SECONDS", "1.0")), log=self.log)
        sync = Sync(self.api, fetch, log=self.log, max_hours=0.25 if quick else config["intervalHours"], quick=quick,
                    off=switched_off(config["disabledGroups"]),
                    history_from=date.fromisoformat(since) if since else None,
                    chores=lambda: self.chores_during_sync(client))
        fetch.sleep = sync.wait
        sync.run()


    def chores_during_sync(self, client):
        for _ in range(10):   # a handful at most, then the sync goes on
            order = self.api.chore()
            if not order.get("command"):
                return
            do_chore(client, self.api, order, self.log)


def login_problem(error) -> str:
    """What to tell the user. Never the library's own text: it can contain account details."""
    cause = error
    while cause is not None:
        if isinstance(cause, Cancelled):
            return "The sign-in was cancelled."
        if isinstance(cause, GarminConnectTooManyRequestsError):
            return "Garmin is blocking sign-ins for now because of too many attempts. Try again in an hour."
        cause = cause.__cause__ or cause.__context__
    if isinstance(error, GarminConnectAuthenticationError):
        return "Garmin did not accept this e-mail, password or code."
    return "Garmin could not be reached or gave an unexpected answer. Try again later."
