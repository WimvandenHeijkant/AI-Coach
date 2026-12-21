# The coach

A short message by Claude, at the top of the dashboard:

- **in the morning**, once HRV and sleep score are in (or at 11:00 without them);
- **after a training**, with one thing that stood out;
- **before a workout**, when you ask for tips.

It looks at sleep, HRV, load, the plan, your notes, professional tests, [your goal and philosophy](notes.md) and, if you want, the weather. It supports the plan that is
there: it may say to go easier or rest, but it does not make another plan.

## Set it up

1. Create an API key in the [Claude Console](https://platform.claude.com/settings/keys). Set a spending limit there.
2. Enter it under **Settings and API key**, in the menu at the top right. Choose the language there too: Dutch or English.
3. For the weather, allow your browser to share its location or type a place.

A message costs a few dollar cents. The settings page shows what this month cost. There are at most 20 messages a day.

## What leaves your server

With every message, training, sleep, weight, notes, plan and your goal go to Anthropic. Routes and places are left out, except for what you write in a note or what is
in the name of an activity: Garmin often starts that name with the town. The weather service, Open-Meteo, gets the place rounded to about 10 km and nothing else.
