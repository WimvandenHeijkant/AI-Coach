# Garmin, Withings and TrainingPeaks

Each source has a crawler: a small program that fetches data on a schedule. You manage them on the **Crawlers** page: connect, choose what to fetch and how often, and see each run.

## Garmin Connect

**Connect** asks for your e-mail and password, and a code if Garmin wants one. The password is used once. What remains is a session, in the `garmin_tokens` volume.

- Recent days are fetched first, then the history, newest first. This takes hours: requests are spaced out on purpose.
- If Garmin says there were too many requests, the crawler stops and tries again an hour later.
- Garmin removes a planned workout once it is done. AI Coach remembers it, so planned and done can be compared, but only from the day you started.
- Not fetched: golf and menstrual cycle data.

This uses the unofficial [python-garminconnect](https://github.com/cyberjunky/python-garminconnect). It can stop working when Garmin changes something. Then update it in
`tools/crawlers/garmin/requirements.txt`.

## Withings

For weight, body composition and blood pressure, with the official API. You need an application of your own, which is free:

1. Set `PUBLIC_BASE_URL` in `.env`, because Withings sends you back there. Without [sign-in](authentication.md), also set `AUTH_ENABLED=false`.
2. Go to **Crawlers → Withings → Connect** and follow the steps. They show the callback address to enter at Withings.
3. Enter the client ID and secret. They stay in the `withings_tokens` volume.

Withings accounts made after 12 October 2026 may need Withings+ to share data. A weigh-in that you delete at Withings stays here.

## TrainingPeaks calendar

TrainingPeaks sends your workouts to Garmin, but not everything: strength, rest days and notes stay behind, and so do the description and the comments of your
coach. Its calendar feed has them. AI Coach reads that feed and lays it over the plan from Garmin. It only reads; moving or changing something in
TrainingPeaks is not possible this way.

1. In the settings of TrainingPeaks, find the iCal calendar feed and copy its address. It starts with `webcal://`. This needs TrainingPeaks Premium.
2. Go to **Crawlers → TrainingPeaks → Connect** and paste it.

- The address works like a password: whoever has it can read your calendar. It stays in the `trainingpeaks_tokens` volume, and is not shown again, logged or put in the database.
  Made a new one in TrainingPeaks? Then paste it again.
- The feed has about 5 days back and 2 weeks ahead, and TrainingPeaks updates it with some delay, sometimes hours.
- A workout is matched with the one in Garmin by its day and name. What TrainingPeaks has and Garmin not shows as **TrainingPeaks only**, and is not counted as done or missed.
