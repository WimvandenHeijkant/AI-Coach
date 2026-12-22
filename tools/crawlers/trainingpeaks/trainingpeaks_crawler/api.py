"""Client for our own API. The crawler never touches the database directly."""

import time

import requests

SOURCE = "trainingpeaks"


class Api:
    def __init__(self, url: str, key: str):
        self.url = url.rstrip("/")
        self.http = requests.Session()
        self.http.headers["Authorization"] = f"Bearer {key}"

    def _call(self, method, path, **kwargs):
        for wait in (2, 5, 15, 30, 60, None):
            try:
                r = self.http.request(method, self.url + path, timeout=120, **kwargs)
                if r.status_code < 500:
                    r.raise_for_status()
                    return r.json()
                error = f"HTTP {r.status_code}"
            except (requests.ConnectionError, requests.Timeout) as e:
                error = type(e).__name__
            if wait is None:
                raise RuntimeError(f"API {method} {path} failed: {error}")
            time.sleep(wait)

    def state(self, kind):
        return self._call("GET", "/ingest/state", params={"source": SOURCE, "kind": kind})

    def store(self, records):
        self._call("POST", "/ingest/records", json={"source": SOURCE, "records": records})

    def start_run(self):
        return self._call("POST", "/ingest/runs", json={"source": SOURCE})["id"]

    def update_run(self, run_id, **fields):
        return self._call("PATCH", f"/ingest/runs/{run_id}", json=fields)

    def register(self, manifest):
        self._call("POST", "/worker/register", json={"source": SOURCE, "manifest": manifest})

    def poll(self):
        return self._call("POST", "/worker/poll", json={"source": SOURCE})

    def login_state(self, state, message=None, account_name=None):
        self._call("POST", "/worker/login", json={"source": SOURCE, "state": state, "message": message, "accountName": account_name})
