import os
import signal
import sys
import time
from pathlib import Path

from .api import Api
from .worker import Worker


def log(message):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), message, flush=True)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    env = os.environ
    Worker(Api(env["WEB_API_URL"], env["CRAWLER_API_KEY"]), Path(env.get("TOKEN_DIR", "/data/tokens")), log).forever()
