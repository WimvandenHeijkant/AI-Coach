"""Runs one crawler for the portable version, and ends it when the app is gone."""

import os
import runpy
import sys
import threading
from pathlib import Path


def follow_app():
    while os.read(0, 1024):   # empty only when the app closed its end
        pass
    os._exit(0)


source = sys.argv[1]
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "crawlers" / source))
threading.Thread(target=follow_app, daemon=True).start()
sys.argv = [f"{source}_crawler", "worker"]
runpy.run_module(f"{source}_crawler", run_name="__main__")
