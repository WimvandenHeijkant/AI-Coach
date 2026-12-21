"""Fills an AI Coach with a made-up athlete, to try it without a Garmin account.

Everything here is generated: no value comes from a real person. Started by start.sh.
"""
import json
import math
import os
import random
import sys
import urllib.request
from datetime import date, datetime, timedelta, timezone

BASE = os.environ["DEMO_URL"]
KEY = os.environ["CRAWLER_API_KEY"]
TODAY = date.today()
DAYS = 400
random.seed(42)
records = []


def call(path, body=None, method="POST", kind="application/json"):
    data = body if isinstance(body, bytes) else None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(f"{BASE}/api/{path}", data, method=method, headers={
        "Content-Type": kind, "Authorization": f"Bearer {KEY}", "X-Requested-With": "ai-coach"})
    with urllib.request.urlopen(request) as answer:
        return json.loads(answer.read())


def add(kind, key, day, payload):
    records.append(dict(kind=kind, key=str(key), day=str(day), status="ok", payload=payload, hash="demo", error=None))


def store(source, rows, size=150):
    for i in range(0, len(rows), size):
        call("ingest/records", dict(source=source, records=rows[i:i + size]))


# ── activities ────────────────────────────────────────────────────────────
KEYS = ["sumDuration", "sumDistance", "directHeartRate", "directSpeed", "directElevation", "directDoubleCadence", "directPower",
        "directLatitude", "directLongitude", "directBikeCadence"]
ZONES = [112, 132, 146, 161, 172]   # the lowest heart rate of each zone
PEDALS, CRANK = ("DEMO_PEDALS", 100200300), ("DEMO_CRANK", 400500600)   # the crank reads high, on purpose


def step(index, intensity, seconds, low, high):
    return dict(stepIndex=index, intensity=intensity, durationType="TIME", durationValue=seconds, targetType="SPEED",
                targetValueLow=low, targetValueHigh=high)


def activity(number, day, name, sport, parts, load, effect, meter=None, workout=None, start="08:30:00"):
    """parts: [(seconds, metres per second, heart rate, watts, planned step)] in order."""
    bike = "cycling" in sport or "biking" in sport
    moving = parts[0][1] > 0
    total = sum(p[0] for p in parts)
    metres = sum(p[0] * p[1] for p in parts)
    rows, line, laps, zones, heart = [], [], [], [0] * 5, 95.0
    at = covered = 0
    radius = metres / (2 * math.pi) / 111_000
    for n, (seconds, speed, target, watts, planned) in enumerate(parts):
        first, beats = covered, []
        for _ in range(int(seconds // 10)):
            heart += (target + 6 * at / total - heart) * 0.09 + random.gauss(0, 0.7)
            now = max(0, speed * (1 + random.gauss(0, 0.03)))
            around = 2 * math.pi * covered / metres if metres else 0
            wobble = 1 + 0.18 * math.sin(3 * around) + 0.1 * math.cos(5 * around)
            lat, lon = 51.508 + radius * wobble * math.sin(around), -0.165 + 1.6 * radius * wobble * math.cos(around)
            rows.append(dict(metrics=[at, round(covered), round(heart), round(now, 2) if moving else None,
                                      round(24 + 14 * math.sin(2 * around), 1) if moving else None,
                                      None if bike or not moving else round(166 + random.gauss(0, 2)),
                                      round(watts * (1 + random.gauss(0, 0.06))) if watts else None,
                                      lat if moving else None, lon if moving else None, round(87 + random.gauss(0, 3)) if bike else None]))
            if moving:
                line.append(dict(lat=lat, lon=lon))
            beats.append(heart)
            zone = max((z for z, low in enumerate(ZONES) if heart >= low), default=None)
            if zone is not None:
                zones[zone] += 10
            at += 10
            covered += now * 10
        laps.append(dict(lapIndex=n + 1, wktStepIndex=planned, duration=seconds, distance=round(covered - first), averageHR=round(sum(beats) / len(beats)),
                         maxHR=round(max(beats)), averageSpeed=round((covered - first) / seconds, 2), elevationGain=4, averagePower=watts,
                         averageRunCadence=None if bike or not moving else 166))
    pulse = [r["metrics"][2] for r in rows]
    summary = dict(activityId=number, activityName=name, activityType=dict(typeKey=sport), startTimeLocal=f"{day} {start}", duration=total, distance=round(covered),
                   averageHR=round(sum(pulse) / len(pulse)), maxHR=max(pulse), averageSpeed=covered / total, elevationGain=round(metres / 160), calories=round(total / 6),
                   activityTrainingLoad=load, trainingEffectLabel=effect, **{f"hrTimeInZone_{z + 1}": s for z, s in enumerate(zones)})
    if sport == "running":
        summary.update(averageRunningCadenceInStepsPerMinute=164 + random.random() * 4 + (DAYS - (TODAY - day).days) / 100,
                       avgGroundContactTime=276 - (DAYS - (TODAY - day).days) / 40 + random.random() * 6)
    power = [r["metrics"][6] for r in rows if r["metrics"][6]]
    if power:
        summary.update(avgPower=round(sum(power) / len(power)), normPower=round(sum(power) / len(power) * 1.05))
    if workout:
        summary["workoutId"] = workout["id"]
        add("activity_workouts", number, day, [dict(workoutName=name, steps=workout["steps"])])
    add("activity", number, day, summary)
    sensors = [dict(sourceType="ANTPLUS", antplusDeviceType="HEART_RATE", manufacturer="GARMIN", serialNumber=700800900, batteryStatus="OK", sku="hr")]
    if meter:
        sensors.append(dict(sourceType="ANTPLUS", antplusDeviceType="BIKE_POWER", manufacturer=meter[0], serialNumber=meter[1], batteryStatus="OK", sku=str(meter[1])))
    add("activity_detail", number, day, dict(summaryDTO=dict(trainingEffectLabel=effect, averagePower=summary.get("avgPower")), metadataDTO=dict(sensors=sensors)))
    if (TODAY - day).days <= 150:   # the charts of an activity; older ones only need the totals
        add("activity_series", number, day, dict(metricDescriptors=[dict(key=k, metricsIndex=i) for i, k in enumerate(KEYS)], activityDetailMetrics=rows,
                                                 geoPolylineDTO=dict(polyline=line)))
        add("activity_hr_zones", number, day, [dict(zoneNumber=z + 1, secsInZone=zones[z], zoneLowBoundary=low) for z, low in enumerate(ZONES)])
        add("activity_splits", number, day, dict(lapDTOs=laps))
        add("activity_weather", number, day, dict(temp=48, apparentTemp=44, relativeHumidity=80, weatherTypeDTO=dict(desc="Cloudy")))


INTERVALS = [step(0, "WARMUP", 600, 2.4, 2.8), step(1, "ACTIVE", 360, 3.2, 3.5), step(2, "REST", 120, 1.7, 2.2),
             dict(stepIndex=3, durationType="REPEAT_UNTIL_STEPS_CMPLT", durationValue=1, targetValue=5), step(4, "COOLDOWN", 600, 2.4, 2.8)]


def planned(number, day, name, sport, seconds):
    steps = [dict(stepType=dict(stepTypeKey=kind), endCondition=dict(conditionTypeKey="time"), endConditionValue=part,
                  targetType=dict(workoutTargetTypeKey="heart.rate.zone"), targetValueOne=low, targetValueTwo=high, description=None)
             for kind, part, low, high in (("warmup", 600, 112, 132), ("interval", seconds - 1200, 132, 146), ("cooldown", 600, 112, 132))]
    entry = dict(workoutScheduleId=number, calendarDate=str(day), workout=dict(workoutId=number, workoutName=name, estimatedDurationInSecs=seconds,
                 sportType=dict(sportTypeKey=sport), workoutSegments=[dict(workoutSteps=steps)]))
    add("planned_workout", number, day, entry)
    return entry


def build_training():
    loads, calendar = {}, []
    for ago in range(DAYS, -8, -1):
        day, number = TODAY - timedelta(days=ago), 10_000 + (DAYS - ago) * 10
        ahead, week, fit = ago < 0, (DAYS - ago) // 7, (DAYS - max(ago, 0)) / DAYS
        size = [0.85, 1, 1.12, 0.6][week % 4]   # three weeks up, one week easy
        pace = 2.55 + 0.3 * fit
        ill = 96 <= ago <= 103
        missed = not ahead and (ill or random.random() < 0.09)
        load = 0
        weekday = day.weekday()
        if weekday == 1:
            calendar.append(planned(number, day, "Intervals 5 x 6 min", "running", 3600))
            if not ahead and not missed:
                parts = [(600, pace, 134, None, 0)]
                for n in range(5):
                    parts += [(360 if n < 4 or week % 3 else 210, [3.3, 3.4, 3.35, 3.7, 3.3][n] * (0.93 + 0.07 * fit), 160, None, 1), (120, 1.9, 138, None, 2)]
                activity(number, day, "Intervals 5 x 6 min", "running", parts + [(600, pace, 136, None, 4)], load := 118, "VO2MAX", workout=dict(id=number, steps=INTERVALS))
        elif weekday == 2 and not ill and not ahead:
            activity(number, day, "Yoga", "yoga", [(2700, 0, 84, None, None)], load := 9, "RECOVERY", start="19:30:00")
        elif weekday == 3:
            seconds = round(4200 * size / 300) * 300
            calendar.append(planned(number, day, "Easy ride", "cycling", seconds))
            if not ahead and not missed:
                watts = 158 + 22 * fit
                activity(number, day, "Easy ride", "indoor_cycling" if day.month in (12, 1) else "road_biking", [(600, 6.5, 118, watts * .8, None), (int(seconds * [1, .55, 1.05][week % 3]), 7.8, 134, watts * 1.08, None)],
                         load := round(62 * size), "AEROBIC_BASE", CRANK)
        elif weekday == 4 and not ill and not ahead and week % 2:
            activity(number, day, "To the shops", "cycling", [(1500, 4.4, 98, None, None)], load := 11, "RECOVERY", start="16:10:00")
        elif weekday == 5:
            seconds = round(8400 * size / 600) * 600
            calendar.append(planned(number, day, "Long ride", "cycling", seconds))
            if not ahead and not missed:
                watts = 158 + 22 * fit
                activity(number, day, "Long ride", "road_biking", [(900, 6.8, 120, watts * .85, None)] + [(1800, 7.9, 138, watts, None)] * max(1, (seconds - 1800) // 1800) + [(600, 6.9, 128, watts * .8, None)],
                         load := round(145 * size), "TEMPO", PEDALS)
        elif weekday == 6:
            seconds = round(4800 * size / 300) * 300
            calendar.append(planned(number, day, "Long easy run", "running", seconds))
            if not ahead and not missed:
                activity(number, day, "Long easy run", "running", [(1000, pace, 136 - 5 * fit, None, None)] * (seconds // 1000), load := round(98 * size), "AEROBIC_BASE")
        if not ahead:
            loads[day] = load
    # what Garmin's calendar still has: everything that was not done
    done = {r["key"] for r in records if r["kind"] == "activity"}
    add("scheduled_workouts", TODAY, TODAY, [e for e in calendar if str(e["workoutScheduleId"]) not in done])
    return loads


# ── load, sleep and recovery ──────────────────────────────────────────────
def build_days(loads):
    blocks, acute, chronic, week = {}, 330.0, 330.0, []
    stamp = lambda t: t.strftime("%Y-%m-%dT%H:%M:%S.0")
    ms = lambda t: int(t.timestamp() * 1000)
    for ago in range(DAYS, -1, -1):
        day = TODAY - timedelta(days=ago)
        acute += (loads[day] * 7 - acute) / 6
        chronic += (loads[day] * 7 - chronic) / 30
        ratio, ill = acute / chronic, 96 <= ago <= 103
        tired = max(0, ratio - 1.1) * 14 + (13 if ill else 0)
        hrv = round(52 + 5 * (DAYS - ago) / DAYS - tired + random.gauss(0, 3.2))
        week = (week + [hrv])[-7:]
        average, base = round(sum(week) / len(week)), 52 + 5 * (DAYS - ago) / DAYS
        score = max(38, min(96, round(82 - tired + random.gauss(0, 7))))
        phrase = "UNPRODUCTIVE_1" if ill else "PRODUCTIVE_2" if 1 <= ratio < 1.35 else "STRAINED_1" if ratio >= 1.35 else "MAINTAINING_2" if ratio > .8 else "RECOVERY_2"
        blocks.setdefault(day.toordinal() // 28, []).append(dict(calendarDate=str(day), primaryTrainingDevice=True, trainingStatusFeedbackPhrase=phrase, acuteTrainingLoadDTO=dict(
            acwrStatus="HIGH" if ratio > 1.5 else "LOW" if ratio < .8 else "OPTIMAL", dailyTrainingLoadAcute=round(acute), dailyTrainingLoadChronic=round(chronic),
            minTrainingLoadChronic=chronic * .8, maxTrainingLoadChronic=chronic * 1.5, dailyAcuteChronicWorkloadRatio=round(ratio, 1))))
        start = at = datetime(day.year, day.month, day.day, tzinfo=timezone.utc) - timedelta(minutes=70 + random.randint(-25, 30))
        levels, asleep = [], 0
        for n in range(20 + round(score / 20)):
            level = [1, 0, 1, 2, 1, 0, 1, 2, 1, 3][n % 10] if n < 10 else [1, 2, 1, 0, 1, 2, 1, 3][n % 8]
            end = at + timedelta(minutes=random.randint(3, 8) if level == 3 else random.randint(12, 32))
            levels.append(dict(startGMT=stamp(at), endGMT=stamp(end), activityLevel=level))
            asleep += 0 if level == 3 else (end - at).seconds
            at = end
        add("sleep", day, day, dict(sleepLevels=levels, dailySleepDTO=dict(sleepTimeSeconds=asleep, sleepScores=dict(overall=dict(value=score)),
            sleepStartTimestampGMT=ms(start), sleepEndTimestampGMT=ms(at), sleepStartTimestampLocal=ms(start), sleepEndTimestampLocal=ms(at))))
        add("hrv", day, day, dict(hrvSummary=dict(lastNightAvg=hrv, weeklyAvg=average, status="BALANCED" if average >= base - 5 else "UNBALANCED" if average >= base - 9 else "LOW",
                                                  baseline=dict(lowUpper=round(base - 9), balancedLow=round(base - 5), balancedUpper=round(base + 6)))))
        add("daily_summary", day, day, dict(totalSteps=random.randint(4200, 9500) + loads[day] * 40, dailyStepGoal=9000, restingHeartRate=round(52 - 4 * (DAYS - ago) / DAYS + tired / 3 + random.random() * 2),
            averageStressLevel=random.randint(22, 36), intensityMinutesGoal=300, moderateIntensityMinutes=round(loads[day] * .5), vigorousIntensityMinutes=round(loads[day] * .15),
            bodyBatteryHighestValue=min(100, score + 8), bodyBatteryLowestValue=random.randint(14, 32), bodyBatteryMostRecentValue=score - 14, bodyBatteryChargedValue=score - 20, bodyBatteryDrainedValue=score - 25))
    for block, days in blocks.items():
        first = date.fromordinal(block * 28)
        add("training_load", first, first, dict(reportData={"1": days}))
    add("training_status", TODAY, TODAY, dict(mostRecentVO2Max=dict(generic=dict(vo2MaxValue=51, calendarDate=str(TODAY))), mostRecentTrainingLoadBalance=dict(metricsTrainingLoadBalanceDTOMap={"1": dict(
        calendarDate=str(TODAY), primaryTrainingDevice=True, trainingBalanceFeedbackPhrase="ANAEROBIC_SHORTAGE",
        monthlyLoadAnaerobic=60, monthlyLoadAnaerobicTargetMin=110, monthlyLoadAnaerobicTargetMax=330, monthlyLoadAerobicHigh=720, monthlyLoadAerobicHighTargetMin=420,
        monthlyLoadAerobicHighTargetMax=800, monthlyLoadAerobicLow=560, monthlyLoadAerobicLowTargetMin=300, monthlyLoadAerobicLowTargetMax=690)})))
    add("heart_rate_zones", TODAY, TODAY, [dict(sport="RUNNING", **{f"zone{z + 1}Floor": low for z, low in enumerate(ZONES)}, maxHeartRateUsed=185, lactateThresholdHeartRateUsed=166)])
    add("sensors", TODAY, TODAY, [dict(deviceName="Road bike pedals", serialNumber=PEDALS[1], batteryStatus="OK", partNumber=None),
                                  dict(deviceName="Gravel bike crank", serialNumber=CRANK[1], batteryStatus="LOW", partNumber=None)])


def register():
    # as the workers do when they start: this makes the sources known
    for source in ("garmin", "withings"):
        with open(os.path.join(os.path.dirname(__file__), f"../crawlers/{source}/{source}_crawler/crawler.json")) as f:
            call("worker/register", dict(source=source, manifest=json.load(f)))


def weigh_ins():
    rows = []
    for ago in range(0, DAYS, 3):
        day = TODAY - timedelta(days=ago)
        kilos = 74.5 + 2.8 * ago / DAYS + random.gauss(0, .4)
        rows.append(dict(kind="measurement", key=f"demo-{ago}", day=str(day), status="ok", hash="demo", error=None, payload=dict(
            grpid=ago, date=int(datetime(day.year, day.month, day.day, 6, tzinfo=timezone.utc).timestamp()), attrib=0, category=1,
            measures=[dict(type=1, value=round(kilos * 1000), unit=-3), dict(type=6, value=round(1650 + ago), unit=-2)])))
    return rows


# ── what the athlete adds ─────────────────────────────────────────────────
GUIDE = """# Goal

A **half marathon in spring** under 1:45, and enjoying it. After that: staying fit for long rides in summer.

## Principles

- Most training is easy: I can still talk.
- One hard session a week, two only in a good week.
- Sleep comes before training. After a bad night I go easier, not harder.

## Recovery and when I take it easier

- HRV below my normal range for three days: an easy week.
- Ill: nothing until I have felt well for two days.

## What I want from the coach

Short and honest. Tell me when I go too hard on easy days, because I do.
"""


def extras():
    ago = lambda n: str(TODAY - timedelta(days=n))
    call("notes", dict(kind="illness", text="Flu. Did not train all week.", fromDay=ago(103), toDay=ago(96), score=1))
    call("notes", dict(kind="feeling", text="Legs felt heavy, but the run went better than expected.", fromDay=ago(6), score=3))
    call("notes", dict(kind="injury", text="Left calf a bit tight after the intervals.", fromDay=ago(3), followUpOn=ago(-1), followUpQuestion="How is your calf?"))
    call("guide", dict(text=GUIDE, replaces=0), "PUT")
    test = call("measurements/tests?name=lactate-test-demo.pdf", b"%PDF-1.4\n% demo\n%%EOF\n", kind="application/pdf")
    zones = [("Recovery", None, 131, None, 9), ("Endurance", 132, 146, 9, 10.8), ("Tempo", 147, 160, 10.8, 12.4), ("Threshold", 161, 171, 12.4, 13.6)]
    steps = [(8, 124, 1.0), (9, 133, 1.2), (10, 141, 1.6), (11, 149, 2.2), (12, 158, 3.2), (13, 167, 5.0), (14, 176, 8.1)]
    call(f"measurements/tests/{test['id']}", dict(title="Lactate test running", day=ago(60), kind="lactate", sport="running", provider="Demo Sports Lab", loadUnit="km/h",
         thresholds=[dict(name="aerobic", heartRate=146, load=10.8, lactate=2.0), dict(name="anaerobic", heartRate=163, load=12.5, lactate=4.0)], maxHeartRate=184, vo2max=51.5, weightKg=75,
         zones=[dict(name=n, heartRateLow=a, heartRateHigh=b, loadLow=c, loadHigh=d) for n, a, b, c, d in zones], steps=[dict(load=a, heartRate=b, lactate=c) for a, b, c in steps],
         summary="Good aerobic base. Keep about 80% of training below the first threshold.", uncertain=[]), "PUT")


if __name__ == "__main__":
    if call("ingest/state?source=garmin&kind=activity", method="GET"):
        sys.exit("There is already data in this AI Coach. The demo only fills an empty one.")
    register()
    build_days(build_training())
    store("garmin", records)
    store("withings", weigh_ins())
    extras()
    print(f"Loaded {len(records)} records of a made-up athlete.")
