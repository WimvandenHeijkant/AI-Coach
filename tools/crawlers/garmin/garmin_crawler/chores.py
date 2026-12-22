"""What AI Coach asks to change in Garmin, each time after the user agreed: a workout it made, put in the
calendar or taken off it, a planned workout moved to another day, and a route it made as a course.

Nothing else in Garmin is ever changed.
"""

import re
import tempfile
from pathlib import Path
from xml.sax.saxutils import escape

from garminconnect import GarminConnectAuthenticationError, GarminConnectTooManyRequestsError


def do_chore(client, api, order, log=print):
    chore_id = order["id"]
    try:
        if order["command"] == "add_workout":
            result = add_workout(client, order["workout"], order["day"])
            log(f"Workout {chore_id} is in the Garmin calendar on {order['day']}")
        elif order["command"] == "add_course":
            result = add_course(client, order["name"], order["sport"], order["points"])
            log(f"Route {chore_id} is a course in Garmin")
        elif order["command"] == "remove_course":
            result = remove_course(client, order.get("courseId"))
            log(f"Route {chore_id} is taken out of Garmin")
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


class NotReady(Exception):
    pass


# Garmin's activity types for a course
COURSE_TYPES = {"running": 1, "road_biking": 10, "gravel_cycling": 143}
# What Garmin's import gives back is no course to save: keep these fields of it, as Garmin Connect's own page does.
SAVE_FIELDS = {"boundingBox", "coordinateSystem", "courseLines", "coursePoints", "distanceMeter", "elapsedSeconds", "elevationGainMeter",
               "elevationLossMeter", "favorite", "geoPoints", "hasPaceBand", "hasPowerGuide", "hasTurnDetectionDisabled", "includeLaps",
               "matchedToSegments", "openStreetMap", "sourceTypeId", "speedMeterPerSecond", "startPoint", "userProfilePk"}


def gpx(name, points):
    rows = "".join(f'<trkpt lat="{float(lat):.6f}" lon="{float(lon):.6f}">' + (f"<ele>{float(ele):.1f}</ele>" if ele is not None else "") + "</trkpt>"
                   for lat, lon, ele in points)
    return (f'<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="AI Coach" xmlns="http://www.topografix.com/GPX/1/1">'
            f"<trk><name>{escape(name)}</name><trkseg>{rows}</trkseg></trk></gpx>")


def add_course(client, name, sport, points):
    """Garmin reads the GPX first, then it is saved as a private course."""
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "route.gpx"
        path.write_text(gpx(name, points), encoding="utf-8")
        imported = client.import_course(str(path))
    found = imported.get("geoPoints") if isinstance(imported, dict) else None
    if not found:
        raise ValueError("Garmin found no track in the route")
    saved = client.create_course({"coordinateSystem": "WGS84", "sourceTypeId": 3, "startPoint": found[0],
                                  **{k: v for k, v in imported.items() if k in SAVE_FIELDS and v is not None},
                                  "courseName": name, "activityTypePk": COURSE_TYPES.get(sport, 10), "rulePK": 2})
    course_id = saved.get("courseId") if isinstance(saved, dict) else None
    if not course_id:
        raise ValueError("Garmin gave no course id")
    return {"courseId": course_id}


def remove_course(client, course_id):
    if course_id:
        try:
            client.delete_course(course_id)
        except Exception as e:
            if gone(e):
                return {}
            if "not yet ready" in str(e):   # Garmin is still working on a course just made
                raise NotReady from e
            raise
    return {}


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
    if isinstance(error, NotReady):
        return "Garmin is still busy with it. Try again in a few minutes."
    if isinstance(error, Gone):
        return "That workout is no longer in the Garmin calendar."
    if isinstance(error, GarminConnectAuthenticationError):
        return "Garmin did not accept the saved session. Connect Garmin again."
    return "Garmin refused it or could not be reached."
