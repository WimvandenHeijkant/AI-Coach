"""The Withings API: sign-in, tokens that renew themselves, and calls. Reads only.

Withings answers HTTP 200 for everything; the real result is the number in "status".
"""

import json
import os
import time
from pathlib import Path

import requests

AUTHORIZE_URL = "https://account.withings.com/oauth2_user/authorize2"
API_URL = "https://wbsapi.withings.net"
NOT_SIGNED_IN = {100, 101, 102, 200, 342, 343, 401}
TOO_MANY = 601
TEMPORARY = {522, 524, 525, 1051, 1052, 1053, 2556}


class AuthRequired(Exception):
    """Withings no longer accepts the session; someone has to sign in again."""


class RateLimited(Exception):
    pass


class Unavailable(Exception):
    """No usable answer; worth trying again later."""


class Refused(Exception):
    def __init__(self, status):
        super().__init__(f"Withings refused the request (status {status})")
        self.status = status


def save(path: Path, data):
    """Complete or not at all, and only readable by this worker."""
    temporary = path.with_suffix(".tmp")
    with open(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        json.dump(data, f)
        f.flush()
        os.fsync(f.fileno())
    temporary.replace(path)


class Withings:
    def __init__(self, token_file: Path, client_id, client_secret, url=API_URL, http=None, now=time.time):
        self.token_file, self.client_id, self.client_secret = token_file, client_id, client_secret
        self.url, self.http, self.now = url.rstrip("/"), http or requests.Session(), now

    # ── tokens ───────────────────────────────────────────────────────────
    def sign_in(self, code, redirect_uri):
        """The code is valid for 30 seconds only."""
        self._token(grant_type="authorization_code", code=code, redirect_uri=redirect_uri)

    def _token(self, **grant):
        body = self._post("/v2/oauth2", {"action": "requesttoken", "client_id": self.client_id,
                                         "client_secret": self.client_secret, **grant})
        tokens = {"access_token": body["access_token"], "refresh_token": body["refresh_token"],
                  "expires_at": self.now() + int(body.get("expires_in", 10800))}
        save(self.token_file, tokens)   # each refresh token works once, so it must not get lost
        return tokens

    def _refresh(self, tokens):
        try:
            return self._token(grant_type="refresh_token", refresh_token=tokens["refresh_token"])
        except Refused as e:
            raise AuthRequired from e

    # ── calls ────────────────────────────────────────────────────────────
    def call(self, path, action, **params):
        try:
            tokens = json.loads(self.token_file.read_text())
        except (OSError, ValueError) as e:
            raise AuthRequired from e
        fresh = tokens["expires_at"] < self.now() + 300
        if fresh:
            tokens = self._refresh(tokens)
        data = {"action": action, **{k: v for k, v in params.items() if v is not None}}
        try:
            return self._post(path, data, tokens["access_token"])
        except AuthRequired:
            if fresh:
                raise
        return self._post(path, data, self._refresh(tokens)["access_token"])

    def _post(self, path, data, token=None):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        try:
            r = self.http.post(self.url + path, data=data, headers=headers, timeout=60)
            answer = r.json()
            status = answer["status"]
        except (requests.RequestException, ValueError, KeyError, TypeError) as e:
            raise Unavailable from e   # never the text: it can hold the request
        if status == 0:
            return answer.get("body") or {}
        if status == TOO_MANY:
            raise RateLimited
        if status in TEMPORARY:
            raise Unavailable
        if token and status in NOT_SIGNED_IN:
            raise AuthRequired
        raise Refused(status)
