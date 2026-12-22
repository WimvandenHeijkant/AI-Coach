import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

import pytest
from garminconnect import Garmin, GarminConnectAuthenticationError

sys.path[:0] = [str(Path(__file__).parent), str(Path(__file__).parent.parent)]
import fakes  # noqa: E402
from fakes import TODAY, FakeGarmin, MemoryApi  # noqa: E402
from garmin_crawler import kinds, payload  # noqa: E402
from garmin_crawler.fetch import Fetcher  # noqa: E402
from garmin_crawler.sync import MARKER, Sync  # noqa: E402
from garmin_crawler.worker import MANIFEST, login_problem, switched_off  # noqa: E402


def run(garmin, api, today=TODAY, **kw):
    waits = []
    sync = Sync(api, Fetcher(garmin, 0, sleep=waits.append, log=lambda m: None), today=today, log=lambda m: None, **kw)
    return sync.run(), waits


def settle(api):
    """Pretend everything was fetched long after the period ended."""
    for r in api.rows.values():
        r["fetchedAt"] = datetime(2030, 1, 1, tzinfo=timezone.utc).isoformat()


# ── every call exists in the real library and accepts our arguments ──────
def real_client():
    g = Garmin()
    g.display_name = "someone"
    g.connectapi = mock.Mock(return_value=[])
    g.download = mock.Mock(return_value=b"")
    return g


@pytest.mark.parametrize("kind", kinds.SNAPSHOTS)
def test_snapshot_calls_exist(kind):
    g = real_client()
    kinds.SNAPSHOTS[kind](g)
    assert g.connectapi.called


@pytest.mark.parametrize("kind", kinds.RANGES)
def test_range_calls_exist(kind):
    g = real_client()
    kinds.RANGES[kind](g, "2026-01-01", "2026-01-28")
    assert g.connectapi.called


@pytest.mark.parametrize("kind", kinds.DAILY)
def test_daily_calls_exist(kind):
    g = real_client()
    g.connectapi.return_value = {"a": 1}
    kinds.DAILY[kind](g, "2026-01-01")
    assert g.connectapi.called


@pytest.mark.parametrize("kind", kinds.ACTIVITY_DETAILS)
def test_activity_calls_exist(kind):
    g = real_client()
    kinds.ACTIVITY_DETAILS[kind](g, "123")
    assert g.connectapi.called


# ── syncing ──────────────────────────────────────────────────────────────
def test_first_run_goes_back_to_the_first_day():
    g, api = FakeGarmin(days=40), MemoryApi()
    assert run(g, api)[0] == "completed"
    days = [k[1] for k, r in api.rows.items() if k[0] == "sleep" and r["status"] == "ok"]
    assert len(days) == 40 and min(days) == g.first.isoformat()
    assert set(api.files) == {"1000.fit", "1001.fit", "1002.fit"}
    assert api.files["1000.fit"] == fakes.FIT
    assert all("\x00" not in str(r["payload"]) for r in api.rows.values())


def test_settled_data_is_not_fetched_again():
    g, api = FakeGarmin(), MemoryApi()
    run(g, api)
    settle(api)
    g.calls.clear()
    run(g, api)
    assert g.count("get_sleep_data") == g.count("get_activity") == g.count("download_activity") == 0


def test_recent_days_are_refreshed():
    g, api = FakeGarmin(), MemoryApi()
    api.now = datetime.combine(TODAY, datetime.min.time(), timezone.utc).isoformat()
    run(g, api)
    g.calls.clear()
    run(g, api)
    fetched = {c[1][0] for c in g.calls if c[0] == "get_sleep_data"}
    assert TODAY.isoformat() in fetched and (TODAY - timedelta(days=10)).isoformat() not in fetched


def test_interrupted_run_continues():
    g, api = FakeGarmin(), MemoryApi()
    g.fail["get_activity_splits"] = fakes.rate_error
    status, waits = run(g, api)
    assert status == "rate_limited" and 1800 in waits
    assert ("activity", "1000") not in api.rows      # not marked complete
    assert ("sleep", TODAY.isoformat()) in api.rows  # what we had is kept
    g.fail.clear()
    assert run(g, api)[0] == "completed"
    assert ("activity", "1000") in api.rows and ("activity_splits", "1000") in api.rows


def test_changed_activity_is_fetched_again_but_not_its_recording():
    g, api = FakeGarmin(), MemoryApi()
    run(g, api)
    settle(api)
    g.activities[1]["activityName"] = "Renamed"
    g.activities[2]["ownerProfileImageUrl"] = "new link"
    g.calls.clear()
    run(g, api)
    assert [c[1] for c in g.calls if c[0] == "get_activity"] == [("1001",)]
    assert g.count("download_activity") == 0


def test_multisport_legs_are_fetched():
    g, api = FakeGarmin(activities=1), MemoryApi()
    g._get_activity = lambda i: {"metadataDTO": {"childIds": [77]} if i == "1000" else {}, "x": 1}
    with mock.patch.object(fakes, "SPECIAL", fakes.SPECIAL | {"get_activity"}):
        run(g, api)
    assert "77.fit" in api.files and ("activity_detail", "77") in api.rows


def test_expired_session_stops_the_run():
    g, api = FakeGarmin(), MemoryApi()
    g.fail["get_sleep_data"] = fakes.auth_error
    assert run(g, api)[0] == "auth_required"
    assert len(g.calls) == 2 and api.runs[0]["status"] == "auth_required"


def test_refused_kind_is_skipped_and_the_rest_goes_on():
    g, api = FakeGarmin(), MemoryApi()
    g.fail["get_spo2_data"] = fakes.refused_error
    assert run(g, api)[0] == "completed"
    assert g.count("get_spo2_data") == 5 and g.count("get_sleep_data") == 40


def test_outage_stops_instead_of_marking_everything_failed():
    g, api = FakeGarmin(), MemoryApi()
    for name in ("get_sleep_data", "get_hrv_data", "get_heart_rates", "get_all_day_stress", "get_body_battery_events",
                 "get_respiration_data", "get_spo2_data", "get_steps_data", "get_floors", "get_intensity_minutes_data",
                 "get_training_status", "get_all_day_events", "get_lifestyle_logging_data"):
        g.fail[name] = fakes.outage_error
    assert run(g, api)[0] == "failed"
    assert len(g.calls) < 15


def test_failed_refresh_keeps_existing_data():
    g, api = FakeGarmin(), MemoryApi()
    api.now = datetime.combine(TODAY, datetime.min.time(), timezone.utc).isoformat()
    run(g, api)
    g.fail["get_sleep_data"] = fakes.refused_error
    run(g, api)
    assert api.rows[("sleep", TODAY.isoformat())]["status"] == "ok"


def test_kind_the_old_watch_lacked_is_not_searched_forever():
    g, api = FakeGarmin(days=500, hrv_days=30, activities=0), MemoryApi()
    run(g, api)
    assert 180 < g.count("get_hrv_data") <= 366 and g.count("get_sleep_data") == 500


def test_history_pauses_at_the_time_limit():
    g, api = FakeGarmin(), MemoryApi()
    assert run(g, api, max_hours=0)[0] == "completed"
    assert g.count("get_sleep_data") == 7
    assert g.count("get_training_readiness_range") == 1     # the current block is always done
    assert g.count("download_activity") == 0                # activities respect the limit too
    run(g, api)
    assert ("sleep", g.first.isoformat()) in api.rows
    assert len(api.files) == 3


def test_sleep_of_the_last_year_comes_before_activities():
    g, api = FakeGarmin(days=100), MemoryApi()
    run(g, api)
    names = [c[0] for c in g.calls]
    first_file = names.index("download_activity")
    assert names[:first_file].count("get_sleep_data") == 100
    assert names[:first_file].count("get_steps_data") == 7
    assert names.count("get_sleep_data") == 100 and names.count("get_steps_data") == 100


def test_activities_leave_time_for_the_rest():
    g, api = FakeGarmin(days=400), MemoryApi()
    clock = mock.Mock(return_value=0.0)
    count = g._get_activities
    def late(start, limit):
        clock.return_value = 0.6 * 3600     # past half of a run of an hour
        return count(start, limit)
    g._get_activities = late
    with mock.patch("garmin_crawler.sync.time.monotonic", clock):
        assert run(g, api, max_hours=1)[0] == "completed"
    assert not api.files
    assert ("steps", g.first.isoformat()) in api.rows


def test_snapshot_is_stored_again_only_when_it_changed():
    g, api = FakeGarmin(), MemoryApi()
    run(g, api)
    run(g, api, today=TODAY + timedelta(days=1))
    assert len(api.state("cycling_ftp")) == 1
    g._get_cycling_ftp = lambda: {"functionalThresholdPower": 260}
    with mock.patch.object(fakes, "SPECIAL", fakes.SPECIAL | {"get_cycling_ftp"}):
        run(g, api, today=TODAY + timedelta(days=2))
    assert len(api.state("cycling_ftp")) == 2


def test_helpers():
    assert payload.unpack(fakes.zipped("a.fit")) == (fakes.FIT, "fit")
    assert payload.unpack(fakes.zipped("a.fit", "b.fit"))[1] == "zip"
    assert payload.is_empty({"userProfilePK": 1, "calendarDate": "2026-01-01", "values": []})
    assert not payload.is_empty({"calendarDate": "2026-01-01", "lowest": 0})
    assert not payload.watch_worn({"dailyStepGoal": 8000, "totalSteps": 0})


# ── settings from the GUI ────────────────────────────────────────────────
def test_every_kind_is_in_exactly_one_group():
    listed = [k for g in MANIFEST["groups"] for k in g["kinds"]]
    known = [*kinds.SNAPSHOTS, *kinds.RANGES, *kinds.DAILY, *kinds.ACTIVITY_DETAILS, kinds.ACTIVITY, kinds.ACTIVITY_FILE, kinds.PLANNED_WORKOUT]
    assert set(kinds.QUICK_DAILY) <= set(kinds.DAILY) and set(kinds.QUICK_RANGES) <= set(kinds.RANGES)
    assert sorted(listed) == sorted(known)


def test_switched_off_groups_are_not_fetched():
    g, api = FakeGarmin(), MemoryApi()
    off = switched_off(["activities", "sleep"])
    assert "activity_file" in off     # recordings need activities
    run(g, api, off=off)
    assert g.count("get_activities") == g.count("download_activity") == g.count("get_sleep_data") == 0
    assert g.count("get_heart_rates") == 40
    run(g, api)                       # switched on again: history is filled in
    assert len(api.state("sleep")) == 40 and len(api.files) == 3


def test_history_start_is_respected():
    g, api = FakeGarmin(days=40), MemoryApi()
    run(g, api, history_from=TODAY - timedelta(days=14))
    assert min(api.state("sleep")) == (TODAY - timedelta(days=14)).isoformat()
    assert set(api.state("activity")) == {"1000", "1001"}


def test_stop_request_ends_the_run_and_keeps_data():
    g, api = FakeGarmin(), MemoryApi()
    run(g, api, max_hours=0)
    stored = len(api.rows)
    api.stop = True
    assert run(g, api)[0] == "stopped"
    assert len(api.rows) >= stored and api.runs[-1]["status"] == "stopped"


def test_login_problem_never_shows_library_text():
    secret = GarminConnectAuthenticationError("bad password for me@example.com")
    assert "me@example.com" not in login_problem(secret)
    assert "too many" in login_problem(fakes.rate_error)


def test_planned_workouts_are_kept_after_garmin_removes_them():
    g, api = FakeGarmin(), MemoryApi()
    entry = {"workoutScheduleId": 7, "calendarDate": "2026-12-18", "workout": {"workoutId": 70}}
    plan = [entry]
    g._get_scheduled_workouts_by_period = lambda a, b: [e for e in plan if a <= e["calendarDate"] <= b]
    with mock.patch.object(fakes, "SPECIAL", fakes.SPECIAL | {"get_scheduled_workouts_by_period"}):
        run(g, api, max_hours=0)
        block = next(r for k, r in api.rows.items() if k[0] == "scheduled_workouts" and r["payload"])
        assert block["payload"] == [entry]
        plan.clear()
        run(g, api, max_hours=0)
    assert not any(r["payload"] for k, r in api.rows.items() if k[0] == "scheduled_workouts")
    assert api.rows[("planned_workout", "7")]["day"] == "2026-12-18"


def test_a_quick_run_fetches_today_what_is_new_and_the_plan():
    g, api = FakeGarmin(), MemoryApi()
    run(g, api)
    g.calls.clear()
    assert run(g, api, quick=True)[0] == "completed"
    days = {c[1][0] for c in g.calls if c[0] == "get_user_summary"}
    assert days == {TODAY.isoformat(), (TODAY - timedelta(days=1)).isoformat()}
    assert g.count("get_sleep_data") == 2 and g.count("get_all_day_stress") == 0 and g.count("get_user_profile") == 0
    assert g.count("get_activities") == 1 and g.count("get_activity") == 0   # nothing new
    assert len(g.calls) < 25 and api.runs[-1]["quick"] is True


def test_a_full_run_skips_what_it_fetched_a_moment_ago():
    g, api = FakeGarmin(activities=150), MemoryApi()
    run(g, api)
    g.calls.clear()
    run(g, api)
    assert g.count("get_sleep_data") == 0 and g.count("get_user_summary") == 0
    assert g.count("get_activities") == 1   # the whole list was gone through today
    api.rows[(MARKER, "activities")]["fetchedAt"] = datetime(2020, 1, 1, tzinfo=timezone.utc).isoformat()
    g.calls.clear()
    run(g, api)
    assert g.count("get_activities") == 2
