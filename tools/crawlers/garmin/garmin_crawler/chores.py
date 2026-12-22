"""What AI Coach asks to change in Garmin, each time after the user agreed: a workout it made, put in the
calendar or taken off it, and a planned workout moved to another day.

Nothing else in Garmin is ever changed.
"""

import re

from garminconnect import GarminConnectAuthenticationError, GarminConnectTooManyRequestsError


def do_chore(client, api, order, log=print):
    chore_id = order["id"]
    try:
        if order["command"] == "add_workout":
            result = add_workout(client, order["workout"], order["day"])
            log(f"Workout {chore_id} is in the Garmin calendar on {order['day']}")
        elif order["command"] == "move_workout":
            result = move_workout(client, order["scheduleId"], order["day"])
            log(f"Workout {chore_id} is moved to {order['day']} in the Garmin calendar")
        else:
            result = remove_workout(client, order.get("workoutId"), order.get("scheduleId"))
            log(f"Workout {chore_id} is taken off the Garmin calendar")
        api.chore_done(chore_id, ok=True, **result)
    except Exception as e:
        log(f"Workout {chore_id} failed: {type(e).__name__}")
        api.chore_done(chore_id, ok=False, problem=problem(e))


def add_workout(client, workout, day):
    made = client.upload_workout(workout)
    workout_id = made.get("workoutId") if isinstance(made, dict) else None
    if not workout_id:
        raise ValueError("Garmin gave no workout id")
    try:
        scheduled = client.schedule_workout(workout_id, day)
    except Exception:
        # not in the calendar, so no loose copy in the library either
        try:
            client.delete_workout(workout_id)
        except Exception:
            pass
        raise
    schedule_id = scheduled.get("workoutScheduleId") if isinstance(scheduled, dict) else None
    return {"workoutId": workout_id, "scheduleId": schedule_id}


def move_workout(client, schedule_id, day):
    try:
        client.reschedule_workout(schedule_id, day)
    except Exception as e:
        if gone(e):
            raise Gone from e
        raise
    return {}


class Gone(Exception):
    pass


def remove_workout(client, workout_id, schedule_id):
    for call, item in ((client.unschedule_workout, schedule_id), (client.delete_workout, workout_id)):
        if not item:
            continue
        try:
            call(item)
        except Exception as e:
            if not gone(e):   # already removed in Garmin Connect itself: that is fine
                raise
    return {}


def gone(error):
    response = getattr(error, "response", None) or getattr(getattr(error, "__cause__", None), "response", None)
    return getattr(response, "status_code", None) == 404 or re.search(r"\b404\b", str(error)) is not None


def problem(error):
    """For the user. Never the library's own text: it can contain account details."""
    if isinstance(error, GarminConnectTooManyRequestsError):
        return "Garmin is busy: too many requests. Remove it and make it again later."
    if isinstance(error, Gone):
        return "That workout is no longer in the Garmin calendar."
    if isinstance(error, GarminConnectAuthenticationError):
        return "Garmin did not accept the saved session. Connect Garmin again."
    return "Garmin refused it or could not be reached."
