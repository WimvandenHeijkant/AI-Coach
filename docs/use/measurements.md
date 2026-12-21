# Measurements

![Measurements](../assets/screenshots/measurements.png)

## Professional tests

Upload the PDF of, say, a lactate test. Claude reads the values, you check them, and only then do they count. After that:

- activities show your time in the zones of the test, next to those of Garmin;
- the coach uses the thresholds of the test rather than Garmin's estimate.

The whole PDF goes to Anthropic to be read. Without an API key you fill in the values yourself.

## Power meters

Do your two bikes disagree? Enter a correction in percent for the meter that is off. It counts for every ride with that meter, on every page and for the coach. The data
as Garmin sent it stays as it is, and so does Garmin's training load.

With two meters, the page proposes a correction. It compares the watts at the same heart rate, in rides outside within 60 days of each other. It cannot tell which of the two is right; that is up to you.

## Sensors

Every sensor that was connected during an activity, with its battery.
