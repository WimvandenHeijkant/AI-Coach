"""What is fetched from Garmin. To add a data type, add a line here.

Each entry maps a kind (the name used in the database) to a call on the
garminconnect client. Nothing here writes to Garmin.
"""

# Current state of the account. Stored again only on days it changed, which
# builds up a history of things like FTP and personal records.
SNAPSHOTS = {
    "user_profile": lambda g: g.get_user_profile(),
    "user_settings": lambda g: g.get_userprofile_settings(),
    "personal_information": lambda g: g.get_personal_information(),
    "current_biometrics": lambda g: g.get_current_biometrics(),
    "heart_rate_zones": lambda g: g.get_heart_rate_zones(),
    "power_zones": lambda g: g.get_power_zones(),
    "cycling_ftp": lambda g: g.get_cycling_ftp(),
    "lactate_threshold": lambda g: g.get_lactate_threshold(),
    "race_predictions_latest": lambda g: g.get_race_predictions(),
    "personal_records": lambda g: g.get_personal_record(),
    "lifetime_totals": lambda g: g.get_lifetime_totals(),
    "goals": lambda g: g.get_goals(),
    "earned_badges": lambda g: g.get_earned_badges(),
    "devices": lambda g: g.get_devices(),
    "historical_devices": lambda g: g.get_historical_devices(),
    "sensors": lambda g: g.get_sensors(),
    "gear": lambda g: g.get_gear_list(limit=100),
    "workouts": lambda g: _all_pages(g.get_workouts),
    "training_plans": lambda g: g.get_training_plans(limit=50),
    "courses": lambda g: g.get_courses(),
    "primary_event": lambda g: g.get_primary_event(),
    "ecg": lambda g: g.get_ecg_list(page_size=100),
    "profile_base": lambda g: g.get_user_profile_base(),
    "profile_statistics": lambda g: g.get_user_statistics(),
    "wellness_goals": lambda g: g.get_user_goals(),
    "primary_training_device": lambda g: g.get_primary_training_device(),
    "gear_stats": lambda g: _gear_stats(g),
    "one_rep_max": lambda g: g.get_one_rep_max(),
}

# Fetched per block of 28 days, the longest range every endpoint accepts.
RANGES = {
    "daily_steps": lambda g, a, b: g.get_daily_steps(a, b),
    "weigh_ins": lambda g, a, b: g.get_weigh_ins(a, b),
    "blood_pressure": lambda g, a, b: g.get_blood_pressure(a, b),
    "body_battery": lambda g, a, b: g.get_body_battery(a, b),
    "training_readiness": lambda g, a, b: g.get_training_readiness_range(a, b),
    "max_metrics": lambda g, a, b: g.get_max_metrics_range(a, b),
    "endurance_score": lambda g, a, b: g.get_endurance_score(a, b, "daily"),
    "hill_score": lambda g, a, b: g.get_hill_score(a, b),
    "race_predictions": lambda g, a, b: g.get_race_predictions(a, b, "daily"),
    "cycling_ftp_history": lambda g, a, b: g.get_functional_threshold_power_range(a, b, sport="CYCLING"),
    "running_ftp_history": lambda g, a, b: g.get_functional_threshold_power_range(a, b, sport="RUNNING"),
    "lactate_threshold_history": lambda g, a, b: g.get_lactate_threshold(latest=False, start_date=a, end_date=b),
    "cycling_ability": lambda g, a, b: g.get_cycling_ability_range(a, b),
    "cycling_power_curve": lambda g, a, b: g.get_power_curve(a, b),
    "fitness_age": lambda g, a, b: g.get_fitness_age_daily(a, b),
    "health_status": lambda g, a, b: g.get_health_status_range(a, b),
    "heat_altitude_acclimation": lambda g, a, b: g.get_heat_altitude_acclimation_range(a, b),
    "hydration": lambda g, a, b: g.get_daily_hydration_stats(a, b),
    "nutrition": lambda g, a, b: g.get_calorie_summary(a, b),
    "health_snapshots": lambda g, a, b: g.get_health_snapshots_range(a, b),
    "glucose": lambda g, a, b: g.get_glucose_data_range(a, b),
    "manual_stress": lambda g, a, b: g.get_manual_stress_levels(a, b),
    "running_tolerance": lambda g, a, b: g.get_running_tolerance(a, b, "daily"),
    "running_economy": lambda g, a, b: g.get_running_economy_range(a, b),
    "power_to_weight": lambda g, a, b: g.get_power_to_weight_range(a, b),
    # Per day: acute and chronic load, the optimal range and the training status.
    "training_load": lambda g, a, b: g.get_weekly_training_status(a, b),
    "calendar_events": lambda g, a, b: g.get_calendar_events(a, b),
    "scheduled_workouts": lambda g, a, b: g.get_scheduled_workouts_by_period(a, b),
}
# Also fetched for the weeks ahead: what is planned.
FUTURE_RANGES = ("calendar_events", "scheduled_workouts")
# Garmin removes a planned workout once it is done, and with it the day it was
# planned for. So each one we see is also kept under its own id.
SCHEDULE = "scheduled_workouts"
PLANNED_WORKOUT = "planned_workout"
# One request gives 28 days, so a year of these comes before the long phases.
YEAR_FIRST = (SCHEDULE, "training_load")

# Fetched per day. The summary comes first: if it shows the watch was not worn,
# the others are skipped for that day.
DAY_SUMMARY = "daily_summary"
DAILY = {
    DAY_SUMMARY: lambda g, d: g.get_user_summary(d),
    "sleep": lambda g, d: g.get_sleep_data(d),
    "hrv": lambda g, d: g.get_hrv_data(d),
    "heart_rates": lambda g, d: g.get_heart_rates(d),
    "stress": lambda g, d: g.get_all_day_stress(d),
    "body_battery_events": lambda g, d: g.get_body_battery_events(d),
    "respiration": lambda g, d: g.get_respiration_data(d),
    "spo2": lambda g, d: g.get_spo2_data(d),
    "steps": lambda g, d: g.get_steps_data(d),
    "floors": lambda g, d: g.get_floors(d),
    "intensity_minutes": lambda g, d: g.get_intensity_minutes_data(d),
    "training_status": lambda g, d: g.get_training_status(d),
    "movement": lambda g, d: g.get_daily_movement(d),
    "all_day_events": lambda g, d: g.get_all_day_events(d),
    "lifestyle_logging": lambda g, d: g.get_lifestyle_logging_data(d),
}

# The part of a day that matters most: sleep, recovery and resting heart rate.
# The last year of these comes before all other history.
DAY_ESSENTIALS = (DAY_SUMMARY, "sleep", "hrv")
# A quick run, between the full ones: what changes during the day and shows on the dashboard.
QUICK_DAILY = (DAY_SUMMARY, "sleep", "hrv", "training_status", "intensity_minutes")
QUICK_RANGES = ("training_readiness", "training_load")

# Fetched per activity, next to the original file. ACTIVITY itself is the entry
# from the activity list and is stored last: it marks the activity as complete.
ACTIVITY = "activity"
ACTIVITY_FILE = "activity_file"
ACTIVITY_DETAILS = {
    "activity_detail": lambda g, i: g.get_activity(i),
    "activity_splits": lambda g, i: g.get_activity_splits(i),
    "activity_typed_splits": lambda g, i: g.get_activity_typed_splits(i),
    "activity_split_summaries": lambda g, i: g.get_activity_split_summaries(i),
    "activity_hr_zones": lambda g, i: g.get_activity_hr_in_timezones(i),
    "activity_power_zones": lambda g, i: g.get_activity_power_in_timezones(i),
    "activity_weather": lambda g, i: g.get_activity_weather(i),
    "activity_exercise_sets": lambda g, i: g.get_activity_exercise_sets(i),
    "activity_gear": lambda g, i: g.get_activity_gear(i),
    # Up to 2000 points per activity. The recording has every second; this adds
    # the values Garmin calculates afterwards, ready to draw.
    "activity_series": lambda g, i: g.get_activity_details(i),
    "activity_power_curve": lambda g, i: g.get_activity_power_curve(i),
    "activity_workouts": lambda g, i: g.get_activity_workouts(i),
}


def _all_pages(call, size=100):
    items = []
    while True:
        page = call(start=len(items), limit=size) or []
        items += page
        if len(page) < size:
            return items


def _gear_stats(g):
    """Total distance and use per shoe, bike and so on."""
    gear = g.get_gear_list(limit=100) or []
    if isinstance(gear, dict):
        gear = next((v for v in gear.values() if isinstance(v, list)), [])
    ids = [item.get("uuid") or item.get("gearUuid") for item in gear]
    return {i: g.get_gear_stats(i) for i in ids if i}
