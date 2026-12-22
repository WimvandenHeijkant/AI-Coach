"""Putting a workout in the Garmin calendar and taking it off, against a made-up Garmin."""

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
