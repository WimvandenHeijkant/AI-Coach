"""Commands: login, sync, schedule (default), status."""

import getpass
import logging
import os
import sys
import time
from pathlib import Path

from garminconnect import Garmin

from .api import Api
from .fetch import Fetcher
from .sync import Sync

TOKENS = Path(os.environ.get("TOKEN_DIR", "/data/tokens"))
TOKEN_FILE = TOKENS / "garmin_tokens.json"

# The library logs request addresses, which contain the account's name.
logging.getLogger("garminconnect").setLevel(logging.CRITICAL + 1)


def log(message):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), message, flush=True)


def make_api():
    return Api(os.environ["WEB_API_URL"], os.environ["CRAWLER_API_KEY"])


def login():
    print("Sign in to Garmin Connect. The password is sent to Garmin only and is not stored.")
    email = input("E-mail: ").strip()
    password = getpass.getpass("Password: ")
    client = Garmin(email, password, prompt_mfa=lambda: input("Code from Garmin: ").strip())
    try:
        client.login()
    except Exception as e:
        sys.exit(f"Sign-in failed: {e}")
    client.client.dump(str(TOKENS))
    print("Signed in. The worker starts syncing within a minute.")


def sync_once() -> str:
    client = Garmin()
    try:
        client.login(tokenstore=str(TOKENS))
    except Exception as e:
        api = make_api()
        run = api.start_run()
        auth = "Authentication" in type(e).__name__
        status = "auth_required" if auth else "failed"
        api.update_run(run, status=status, message=f"Could not open the Garmin session ({type(e).__name__})")
        log(f"Could not open the Garmin session: {type(e).__name__}")
        return status
    interval = float(os.environ.get("REQUEST_INTERVAL_SECONDS", "1.0"))
    return Sync(make_api(), Fetcher(client, interval, log=log), log=log, max_hours=interval_hours()).run()


def interval_hours():
    return float(os.environ.get("SYNC_INTERVAL_HOURS", "6"))


def token_version():
    return TOKEN_FILE.stat().st_mtime if TOKEN_FILE.exists() else None


def wait_for_login(previous, hours=None):
    """Until someone signs in, or `hours` have passed: a network problem can
    look like an expired session, so an existing session is tried again."""
    log("Waiting for sign-in: docker compose run --rm garmin-worker login")
    until = time.time() + hours * 3600 if hours else None
    while token_version() in (None, previous) and (until is None or time.time() < until):
        time.sleep(15)


def schedule():
    hours = interval_hours()
    if token_version() is None:
        wait_for_login(None)
    while True:
        started = time.time()
        try:
            status = sync_once()
        except Exception as e:
            log(f"Run stopped: {type(e).__name__}: {e}")
            status = "failed"
        if status == "auth_required":
            wait_for_login(token_version(), hours)
            continue
        # A long first run that finished needs no extra pause; others retry after an hour.
        pause = max(60, started + hours * 3600 - time.time()) if status == "completed" else 3600
        log(f"Next sync in {pause / 3600:.1f} hours")
        time.sleep(pause)


def status():
    s = make_api().status()
    print(f"Database: {s['databaseSize']}\n\nLast runs:")
    for r in s["runs"]:
        print(f"  #{r['id']} {r['startedAt'][:16]} {r['status']:<14} {r['phase'] or '':<13} {r['stats']} {r['message'] or ''}")
    print(f"\n{'Kind':<28}{'Stored':>8}{'Empty':>8}{'Failed':>8}  Period")
    for k in s["kinds"]:
        print(f"{k['kind']:<28}{k['ok']:>8}{k['empty']:>8}{k['error']:>8}  {k['firstDay'] or '-'} - {k['lastDay'] or '-'}")


COMMANDS = {"login": login, "sync": sync_once, "schedule": schedule, "status": status}

if __name__ == "__main__":
    name = sys.argv[1] if len(sys.argv) > 1 else "schedule"
    if name not in COMMANDS:
        sys.exit(f"Unknown command '{name}'. Use: {', '.join(COMMANDS)}")
    COMMANDS[name]()
