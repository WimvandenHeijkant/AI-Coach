"""Client for our own API. The crawler never touches the database directly."""

import time

import requests

SOURCE = "garmin"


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
        rows = self._call("GET", "/ingest/state", params={"source": SOURCE, "kind": kind})
        return {r["key"]: r for r in rows}

    def store(self, records):
        self._call("POST", "/ingest/records", json={"source": SOURCE, "records": records})

    def store_file(self, kind, key, ext, day, data):
        params = {"source": SOURCE, "kind": kind, "key": key, "ext": ext, "day": day}
        self._call("POST", "/ingest/files", params=params, data=data,
                   headers={"Content-Type": "application/octet-stream"})

    def start_run(self, quick=False):
        return self._call("POST", "/ingest/runs", json={"source": SOURCE, **({"quick": True} if quick else {})})["id"]

    def update_run(self, run_id, **fields):
        return self._call("PATCH", f"/ingest/runs/{run_id}", json=fields)

    def register(self, manifest):
        self._call("POST", "/worker/register", json={"source": SOURCE, "manifest": manifest})

    def poll(self):
        return self._call("POST", "/worker/poll", json={"source": SOURCE})

    def login_state(self, state, message=None, account=None):
        self._call("POST", "/worker/login", json={
            "source": SOURCE, "state": state, "message": message, "accountName": account})

    def login_code(self):
        return self._call("GET", "/worker/login-code", params={"source": SOURCE})

    def chore(self):
        return self._call("POST", "/worker/chore", json={"source": SOURCE})

    def chore_done(self, chore_id, **result):
        self._call("POST", f"/worker/chore/{chore_id}", json=result)

    def status(self):
        return self._call("GET", "/status")
