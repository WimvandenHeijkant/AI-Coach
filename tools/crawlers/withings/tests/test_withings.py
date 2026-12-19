"""A made-up Withings account. No real data."""

import json
from datetime import date

import pytest

from withings_crawler.client import Withings
from withings_crawler.sync import Sync, local_day
from withings_crawler.worker import MANIFEST, Worker


class Answer:
    def __init__(self, data):
        self.data = data

    def json(self):
        return self.data


class FakeWithings:
    """Follows the documentation: numbered status, rotating refresh tokens, pages."""

    def __init__(self, groups=3):
        self.groups = [{"grpid": n, "date": 1797000000 + n * 86400, "modified": 100 + n, "attrib": 0, "category": 1,
                        "measures": [{"type": 1, "value": 80000 - n, "unit": -3}]} for n in range(groups)]
        self.access, self.refresh, self.codes, self.calls, self.status, self.now = None, None, {"good"}, [], {}, 1000

    def post(self, url, data, headers, timeout):
        action = data["action"]
        self.calls.append((action, data))
        if action in self.status:
            return Answer({"status": self.status[action], "error": "secret text"})
        if action == "requesttoken":
            given = data.get("code") in self.codes if data["grant_type"] == "authorization_code" else data["refresh_token"] == self.refresh
            if not given or data["client_secret"] != "secret":
                return Answer({"status": 503})
            n = len(self.calls)
            self.access, self.refresh = f"a{n}", f"r{n}"
            return Answer({"status": 0, "body": {"access_token": self.access, "refresh_token": self.refresh, "expires_in": 10800}})
        if headers.get("Authorization") != f"Bearer {self.access}":
            return Answer({"status": 401})
        if action == "getmeas":
            found = [g for g in self.groups if g["modified"] > data.get("lastupdate", 0)]
            start = data.get("offset", 0)
            more = {"more": 1, "offset": start + 2} if len(found) > start + 2 else {}
            return Answer({"status": 0, "body": {"updatetime": "500", "timezone": "Europe/Amsterdam", "measuregrps": found[start:start + 2], **more}})
        return Answer({"status": 0, "body": {"devices": [{"model": "Body+"}], "goals": {"weight": {"value": 75, "unit": 0}}}})


class MemoryApi:
    def __init__(self):
        self.rows, self.runs, self.logins, self.stop = {}, [], [], False

    def state(self, kind):
        return [{"key": k[1], "status": r["status"], "hash": r["hash"]} for k, r in self.rows.items() if k[0] == kind]

    def store(self, records):
        self.rows.update({(r["kind"], r["key"]): r for r in records})

    def start_run(self):
        self.runs.append({})
        return len(self.runs) - 1

    def update_run(self, run_id, **fields):
        self.runs[run_id].update(fields)
        return {"stopRequested": self.stop}

    def login_state(self, state, message=None):
        self.logins.append((state, message))


@pytest.fixture
def made(tmp_path):
    fake, api = FakeWithings(), MemoryApi()
    client = Withings(tmp_path / "t.json", "id", "secret", url="http://x", http=fake, now=lambda: fake.now)
    worker = Worker(api, client, tmp_path, log=lambda *_: None)
    run = lambda **config: Sync(api, client, worker.position_file, config, lambda *_: None, date(2026, 12, 19)).run()
    return fake, api, client, worker, run


def test_sign_in_and_everything_then_only_changes(made, tmp_path):
    fake, api, client, worker, run = made
    worker.login("good", "http://me/callback")
    assert api.logins == [("connected", None)]
    assert (tmp_path / "t.json").stat().st_mode & 0o777 == 0o600
    assert run() == "completed"
    assert len([k for k in api.rows if k[0] == "measurement"]) == 3   # two pages
    assert {k[0] for k in api.rows} == {k for g in MANIFEST["groups"] for k in g["kinds"]}
    assert api.rows[("measurement", "0")]["payload"]["measures"][0]["value"] == 80000
    fake.groups.append({**fake.groups[0], "grpid": 9, "modified": 600})
    assert run() == "completed"
    assert api.runs[-1]["stats"]["stored"] == 1


def test_tokens_renew_themselves(made):
    fake, api, client, worker, run = made
    worker.login("good", "u")
    first = fake.refresh
    fake.now += 10800
    assert run() == "completed" and fake.refresh != first
    fake.access = "changed"   # ended early by Withings
    assert run() == "completed"
    fake.access = fake.refresh = "changed"
    assert run() == "auth_required"
    assert json.loads(client.token_file.read_text())["refresh_token"]


@pytest.mark.parametrize("status,ends", [(601, "rate_limited"), (522, "failed"), (293, "failed")])
def test_problems_end_the_run_without_withings_own_text(made, status, ends):
    fake, api, _, worker, run = made
    worker.login("good", "u")
    fake.status["getmeas"] = status
    assert run() == ends
    assert api.runs[-1]["message"] and "secret text" not in api.runs[-1]["message"]
    del fake.status["getmeas"]
    assert run() == "completed" and len(api.state("measurement")) == 3


def test_refused_devices_do_not_lose_weigh_ins(made):
    fake, api, _, worker, run = made
    worker.login("good", "u")
    fake.status["getdevice"] = 277
    assert run() == "completed"
    assert len(api.state("measurement")) == 3 and api.runs[-1]["stats"]["errors"] == 1


def test_wrong_code_and_not_signed_in(made):
    fake, api, _, worker, run = made
    worker.login("bad", "u")
    assert api.logins[0][0] == "failed" and "503" in api.logins[0][1]
    assert run() == "auth_required"


def test_history_from_and_switched_off(made):
    fake, api, _, worker, run = made
    worker.login("good", "u")
    run(historyFrom=local_day(fake.groups[2]["date"], "Europe/Amsterdam"), disabledGroups=["account"])
    assert set(api.rows) == {("measurement", "2")}
    run(disabledGroups=["account"])   # further back again: everything once more
    assert len(api.rows) == 3


def test_stop(made):
    _, api, _, worker, run = made
    worker.login("good", "u")
    api.stop = True
    assert run() == "stopped"


def test_secret_is_not_announced(made, tmp_path):
    *_, worker, _ = made
    assert worker.manifest["login"]["clientId"] == "id" and '"secret"' not in json.dumps(worker.manifest)
    assert Worker(None, Withings(tmp_path / "x", "id", ""), tmp_path).manifest["login"]["clientId"] is None


def test_client_id_and_secret_from_the_gui(tmp_path):
    fake, api = FakeWithings(), MemoryApi()
    orders, seen = [{"command": "configure", "clientId": "new", "clientSecret": "secret"}, {"command": "login", "code": "good", "redirectUri": "u"}], []
    api.poll, api.register = lambda: orders.pop(0), seen.append
    make = lambda: Worker(api, Withings(tmp_path / "t.json", "", "", url="http://x", http=fake), tmp_path, log=lambda *_: None)
    worker = make()
    assert worker.manifest["login"]["clientId"] is None
    worker.step()
    worker.step()
    assert seen[0]["login"]["clientId"] == "new" and "secret" not in json.dumps(seen[0]).replace('"clientSecret"', "")
    assert api.logins == [("connected", None)]
    assert (tmp_path / "app.json").stat().st_mode & 0o777 == 0o600
    assert make().withings.client_secret == "secret"   # after a restart


def test_local_day():
    assert local_day(1797548400, "Europe/Amsterdam") == "2026-12-18"
    assert local_day(1797548400, None) == "2026-12-18"
