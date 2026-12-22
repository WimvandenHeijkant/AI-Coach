"""Putting a workout in the Garmin calendar and taking it off, against a made-up Garmin."""

from pathlib import Path

from garminconnect import GarminConnectConnectionError

from garmin_crawler.chores import do_chore


class Calendar:
    def __init__(self, fail=None):
        self.workouts, self.scheduled, self.fail, self.next = {}, {}, fail or set(), 100

    def upload_workout(self, workout):
        if "upload" in self.fail:
            raise GarminConnectConnectionError("Error 400 for account someone@example.com")
        self.next += 1
        self.workouts[self.next] = workout
        return {"workoutId": self.next}

    def schedule_workout(self, workout_id, day):
        if "schedule" in self.fail:
            raise GarminConnectConnectionError("Error 500")
        self.next += 1
        self.scheduled[self.next] = (workout_id, day)
        return {"workoutScheduleId": self.next, "calendarDate": day}

    def unschedule_workout(self, schedule_id):
        if schedule_id not in self.scheduled:
            raise GarminConnectConnectionError("API Error 404 - Not Found")
        del self.scheduled[schedule_id]

    def delete_workout(self, workout_id):
        if workout_id not in self.workouts:
            raise GarminConnectConnectionError("API Error 404 - Not Found")
        del self.workouts[workout_id]


class Api:
    def __init__(self):
        self.done = []

    def chore_done(self, chore_id, **result):
        self.done.append((chore_id, result))


def add(garmin, api):
    do_chore(garmin, api, {"command": "add_workout", "id": 1, "day": "2026-12-22", "workout": {"workoutName": "AI Coach: Run"}}, log=lambda _: None)


def test_add_and_remove():
    garmin, api = Calendar(), Api()
    add(garmin, api)
    assert api.done == [(1, {"ok": True, "workoutId": 101, "scheduleId": 102})]
    assert garmin.scheduled == {102: (101, "2026-12-22")}
    do_chore(garmin, api, {"command": "remove_workout", "id": 1, "workoutId": 101, "scheduleId": 102}, log=lambda _: None)
    assert api.done[-1] == (1, {"ok": True}) and not garmin.scheduled and not garmin.workouts


def test_already_removed_in_garmin_is_fine():
    garmin, api = Calendar(), Api()
    do_chore(garmin, api, {"command": "remove_workout", "id": 3, "workoutId": 5, "scheduleId": 6}, log=lambda _: None)
    assert api.done == [(3, {"ok": True})]


def test_no_loose_workout_when_scheduling_fails():
    garmin, api = Calendar(fail={"schedule"}), Api()
    add(garmin, api)
    assert api.done[0][1]["ok"] is False and not garmin.workouts


def test_the_problem_never_holds_garmin_text():
    garmin, api = Calendar(fail={"upload"}), Api()
    add(garmin, api)
    assert "example.com" not in api.done[0][1]["problem"]


def test_move_a_planned_workout():
    garmin, api = Calendar(), Api()
    garmin.scheduled[50] = (7, "2026-12-22")
    garmin.reschedule_workout = lambda schedule_id, day: garmin.scheduled.__setitem__(schedule_id, (garmin.scheduled[schedule_id][0], day)) \
        if schedule_id in garmin.scheduled else (_ for _ in ()).throw(GarminConnectConnectionError("API Error 404 - Not Found"))
    do_chore(garmin, api, {"command": "move_workout", "id": "move-4", "scheduleId": 50, "day": "2026-12-23"}, log=lambda _: None)
    assert api.done == [("move-4", {"ok": True})] and garmin.scheduled[50] == (7, "2026-12-23")
    # gone from the calendar in the meantime
    do_chore(garmin, api, {"command": "move_workout", "id": "move-5", "scheduleId": 51, "day": "2026-12-23"}, log=lambda _: None)
    assert api.done[-1] == ("move-5", {"ok": False, "problem": "That workout is no longer in the Garmin calendar."})


class Courses:
    def __init__(self, not_ready=False):
        self.saved, self.not_ready, self.sent = {}, not_ready, None

    def import_course(self, path):
        self.sent = Path(path).read_text()
        return {"courseId": None, "courseName": "x", "geoPoints": [{"latitude": 52.0, "longitude": 5.0}], "distanceMeter": None, "courseLines": [{}],
                "displayName": "someone"}

    def create_course(self, body):
        assert "displayName" not in body and body["courseName"].startswith("AI Coach") and body["startPoint"]["latitude"] == 52.0
        self.saved[900] = body
        return {"courseId": 900}

    def delete_course(self, course_id):
        if self.not_ready:
            raise GarminConnectConnectionError("API Error 429 - The course [900] is not yet ready to delete or update")
        if course_id not in self.saved:
            raise GarminConnectConnectionError("API Error 404 - Not Found")
        del self.saved[course_id]


def test_a_route_as_course_and_back():
    garmin, api = Courses(), Api()
    do_chore(garmin, api, {"command": "add_course", "id": "route-2", "name": "AI Coach: Dijk & terug", "sport": "road_biking",
                           "points": [[52.0, 5.0, 1.0], [52.01, 5.01, None]]}, log=lambda _: None)
    assert api.done == [("route-2", {"ok": True, "courseId": 900})]
    assert "Dijk &amp; terug" in garmin.sent and garmin.saved[900]["activityTypePk"] == 10 and garmin.saved[900]["rulePK"] == 2
    do_chore(garmin, api, {"command": "remove_course", "id": "route-2", "courseId": 900}, log=lambda _: None)
    assert api.done[-1] == ("route-2", {"ok": True}) and not garmin.saved


def test_a_course_not_ready_yet():
    garmin, api = Courses(not_ready=True), Api()
    do_chore(garmin, api, {"command": "remove_course", "id": "route-3", "courseId": 900}, log=lambda _: None)
    assert api.done == [("route-3", {"ok": False, "problem": "Garmin is still busy with it. Try again in a few minutes."})]
