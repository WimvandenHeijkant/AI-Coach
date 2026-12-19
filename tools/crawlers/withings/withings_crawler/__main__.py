import os
import signal
import sys
import time
from pathlib import Path

from .api import Api
from .client import API_URL, AUTHORIZE_URL, Withings
from .worker import Worker


def log(message):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), message, flush=True)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    env, tokens = os.environ, Path(os.environ.get("TOKEN_DIR", "/data/tokens"))
    withings = Withings(tokens / "withings_tokens.json", env.get("WITHINGS_CLIENT_ID"), env.get("WITHINGS_CLIENT_SECRET"),
                        url=env.get("WITHINGS_API_URL") or API_URL)
    Worker(Api(env["WEB_API_URL"], env["CRAWLER_API_KEY"]), withings, tokens, log,
           env.get("WITHINGS_AUTHORIZE_URL") or AUTHORIZE_URL).forever()
