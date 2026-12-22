"""A made-up TrainingPeaks calendar. No real data."""

from datetime import date
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from trainingpeaks_crawler.feed import Feed, check
from trainingpeaks_crawler.ical import events
from trainingpeaks_crawler.sync import FeedError, Sync
from trainingpeaks_crawler.worker import Worker

AMS = ZoneInfo("Europe/Amsterdam")
CALENDAR = (
    "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Made up//EN\r\n"
    "BEGIN:VEVENT\r\nUID:w1@example\r\nDTSTART;VALUE=DATE:20261223\r\nSUMMARY:Bike: Sweet spot 3x12\r\n"
    "DESCRIPTION:Warm up 15 min\\, then 3x12 min at 90%\\nCool down.\r\n  Coach: keep cadence high\r\nEND:VEVENT\r\n"
    "BEGIN:VEVENT\r\nUID:w2@example\r\nDTSTART:20261223T230000Z\r\nDTEND:20261224T000000Z\r\nSUMMARY:Strength\r\nEND:VEVENT\r\n"
    "BEGIN:VEVENT\r\nUID:w3@example\r\nDTSTART;TZID=\"America/New_York\":20261225T200000\r\nSUMMARY:Day off\r\nEND:VEVENT\r\n"
    "BEGIN:VEVENT\r\nSUMMARY:No uid, left out\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n")


def test_events_unfolded_unescaped_and_on_the_local_day():
    found = events(CALENDAR, AMS)
    assert [e["UID"] for e in found] == ["w1@example", "w2@example", "w3@example"]
    assert found[0]["DESCRIPTION"] == "Warm up 15 min, then 3x12 min at 90%\nCool down. Coach: keep cadence high"
    assert (found[0]["DTSTART_DAY"], found[0]["DTSTART_ALLDAY"]) == ("2026-12-23", True)
    assert found[1]["DTSTART_DAY"] == "2026-12-24"   # 23:00 UTC is past midnight in Amsterdam
    assert found[2]["DTSTART_DAY"] == "2026-12-26"   # 20:00 in New York


@pytest.mark.parametrize("url", ["https://evil.example/x", "http://www.trainingpeaks.com/ical/x.ics", "https://trainingpeaks.com.evil.example/x",
                                 "https://user:pw@www.trainingpeaks.com/x", "javascript:alert(1)", ""])
def test_only_a_trainingpeaks_address(url):
    with pytest.raises(ValueError):
        check(url)


def test_webcal_becomes_https():
    assert check(" webcal://www.trainingpeaks.com/ical/ABC.ics ") == "https://www.trainingpeaks.com/ical/ABC.ics"


class Answer:
    def __init__(self, status, text="", location=None):
        self.status_code, self.text, self.headers = status, text, {"Location": location} if location else {}

    def iter_content(self, size):
        yield self.text.encode()


class Http:
    def __init__(self, status=200, text=CALENDAR):
        self.status, self.text, self.asked = status, text, []

    def get(self, url, **kw):
        self.asked.append(url)
        return Answer(self.status, self.text)


class Moving:
    """Like TrainingPeaks: www sends the calendar on to tpapi."""
    def __init__(self, to="https://tpapi.trainingpeaks.com/public/v1/ics/ABC"):
        self.to, self.asked = to, []

    def get(self, url, **kw):
        self.asked.append(url)
        return Answer(302, location=self.to) if "/ical/" in url else Answer(200, CALENDAR)


def test_the_calendar_is_followed_to_the_api_of_trainingpeaks(tmp_path):
    http = Moving()
    assert "BEGIN:VCALENDAR" in Feed(tmp_path / "c.json", http).read("https://www.trainingpeaks.com/ical/ABC.ics")
    assert http.asked[-1] == "https://tpapi.trainingpeaks.com/public/v1/ics/ABC"


def test_the_calendar_is_not_followed_elsewhere(tmp_path):
    with pytest.raises(FeedError, match="elsewhere"):
        Feed(tmp_path / "c.json", Moving("https://evil.example/ics/ABC")).read("https://www.trainingpeaks.com/ical/ABC.ics")


class MemoryApi:
    def __init__(self):
        self.rows, self.runs, self.logins = {}, [], []

    def store(self, records):
        self.rows.update({(r["kind"], r["key"]): r for r in records})

    def start_run(self):
        self.runs.append({})
        return len(self.runs)

    def update_run(self, run_id, **fields):
        self.runs[run_id - 1].update(fields)
        return {}

    def login_state(self, state, message=None, account_name=None):
        self.logins.append((state, message, account_name))


def test_a_run_stores_each_event_and_what_the_feed_has_now(tmp_path):
    api, feed = MemoryApi(), Feed(tmp_path / "calendar.json", Http())
    feed.url = "https://www.trainingpeaks.com/ical/ABC.ics"
    assert Sync(api, feed, AMS, log=lambda _: None, today=date(2026, 12, 22)).run() == "completed"
    w1 = api.rows[("tp_event", "w1@example")]
    assert (w1["day"], w1["payload"]["title"], w1["payload"]["allDay"]) == ("2026-12-23", "Bike: Sweet spot 3x12", True)
    now = api.rows[("tp_calendar", "current")]["payload"]
    assert (now["uids"], now["from"], now["to"]) == (["w1@example", "w2@example", "w3@example"], "2026-12-23", "2026-12-26")
    assert api.runs[0]["stats"]["stored"] == 3


def test_a_dead_address_fails_the_run_without_saying_it(tmp_path):
    api, feed = MemoryApi(), Feed(tmp_path / "calendar.json", Http(status=404))
    feed.url = "https://www.trainingpeaks.com/ical/SECRET.ics"
    assert Sync(api, feed, AMS, log=lambda _: None).run() == "failed"
    assert "SECRET" not in api.runs[0]["message"] and "Paste the current one" in api.runs[0]["message"]


class Orders(MemoryApi):
    def __init__(self, order):
        super().__init__()
        self.order = order

    def poll(self):
        return self.order


def test_signing_in_checks_the_address_and_keeps_it_here_only(tmp_path):
    api = Orders({"command": "login", "url": "webcal://www.trainingpeaks.com/ical/ABC.ics"})
    worker = Worker(api, tmp_path, log=lambda _: None, feed=Feed(tmp_path / "calendar.json", Http()), zone=AMS)
    worker.step()
    assert api.logins == [("connected", None, "Calendar feed, 3 events")]
    saved = tmp_path / "calendar.json"
    assert "https://www.trainingpeaks.com/ical/ABC.ics" in saved.read_text() and oct(saved.stat().st_mode)[-3:] == "600"
    api.order = {"command": "forget"}
    worker.step()
    assert not saved.exists()


def test_a_wrong_address_is_refused_and_not_kept(tmp_path):
    api = Orders({"command": "login", "url": "https://www.trainingpeaks.com/ical/OLD.ics"})
    Worker(api, tmp_path, log=lambda _: None, feed=Feed(tmp_path / "calendar.json", Http(text="<html>no</html>")), zone=AMS).step()
    assert api.logins[0][0] == "failed" and "OLD" not in api.logins[0][1]
    assert not (tmp_path / "calendar.json").exists()


def test_the_zone_may_be_a_name(tmp_path):
    api = Orders({"command": "login", "url": "webcal://www.trainingpeaks.com/ical/ABC.ics"})
    Worker(api, tmp_path, log=lambda _: None, feed=Feed(tmp_path / "calendar.json", Http()), zone="Europe/Amsterdam").step()
    assert api.logins[0][0] == "connected"


def test_an_unexpected_fault_fails_the_sign_in_without_the_address(tmp_path):
    class Broken(Http):
        def get(self, url, **kw):
            raise TypeError(url)
    api, said = Orders({"command": "login", "url": "webcal://www.trainingpeaks.com/ical/SECRET.ics"}), []
    Worker(api, tmp_path, log=said.append, feed=Feed(tmp_path / "calendar.json", Broken()), zone=AMS).step()
    assert api.logins[0][0] == "failed" and not any("SECRET" in x for x in said + [api.logins[0][1]])
