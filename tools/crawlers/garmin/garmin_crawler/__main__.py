"""Commands: worker (default) and status. Signing in is done in the GUI."""

import logging
import os
import signal
import sys
import time
from pathlib import Path

from .api import Api
from .worker import Worker

# The library logs request addresses, which contain the account's name.
logging.getLogger("garminconnect").setLevel(logging.CRITICAL + 1)


def log(message):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), message, flush=True)


def status(api):
    s = api.status()
    print(f"Database: {s['databaseSize']}\n\nLast runs:")
    for r in s["runs"]:
        print(f"  #{r['id']} {r['startedAt'][:16]} {r['status']:<14} {r['phase'] or '':<13} {r['stats']} {r['message'] or ''}")
    print(f"\n{'Kind':<28}{'Stored':>8}{'Empty':>8}{'Failed':>8}  Period")
    for k in s["kinds"]:
        print(f"{k['kind']:<28}{k['ok']:>8}{k['empty']:>8}{k['error']:>8}  {k['firstDay'] or '-'} - {k['lastDay'] or '-'}")


if __name__ == "__main__":
    api = Api(os.environ["WEB_API_URL"], os.environ["CRAWLER_API_KEY"])
    command = sys.argv[1] if len(sys.argv) > 1 else "worker"
    if command == "status":
        status(api)
    elif command == "worker":
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        Worker(api, Path(os.environ.get("TOKEN_DIR", "/data/tokens")), log).forever()
    else:
        sys.exit(f"Unknown command '{command}'. Use: worker, status")
