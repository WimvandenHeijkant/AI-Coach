# AI assistants

ChatGPT, Claude and other assistants can read your data through an [MCP](https://modelcontextprotocol.io) server at `<your address>/mcp`. Some things to ask:

- *How did this week go compared with the plan?*
- *Was I recovered enough for yesterday's intervals?*
- *I have a cold since Monday.* It is saved as a note, and asked about later.
- *Move Thursday's ride to Friday.*
- *I'd rather run than ride today. Make me a run instead of the planned ride, and put it on my watch.*

## What they can do

They read everything that is relevant for training. They can save notes, change the plan inside AI Coach, mark an activity as training or movement, and save your goal and philosophy.
They cannot change measured data.

## Workouts on your watch

An assistant can make a workout with steps (warm-up, intervals, cool-down, with heart rate, pace or power targets) and put it in your Garmin
calendar. From there it goes to your watch at the next sync. It is meant for a change of plan, or when you have no coach.

- The assistant shows the workout first and puts it in Garmin only after you agree. Its targets come from your professional tests first, then from Garmin's zones.
- Its name starts with **AI Coach:**. Only such workouts can be taken away again, by the assistant or with **remove** on the *Planned and done* page.
  Nothing else in Garmin is changed, and nothing in TrainingPeaks.
- Does it take the place of a planned workout? That one stays in Garmin and TrainingPeaks, and shows here as **replaced**.
- The Garmin crawler puts it there, so it must be running: within a few minutes, also during a long sync. At most 5 new workouts a day.
- Only running and cycling for now.

Garmin has no official way for this; it uses the same unofficial connection as the copying of your data.

What an assistant reads goes to its supplier. Coordinates, places, personal details and serial numbers are left out, except for what is in your notes or in the name of an activity.
Every call is listed on the **AI assistants** page.

## Set it up

Assistants connect from the internet. So you need an address with HTTPS that is reachable from outside, and [sign-in](../admin/authentication.md) must be on.

1. Turn on **AI assistants** under *Visible tabs*, in the menu at the top right. That page has every step, with your own addresses filled in.
2. Create a **second** application at your identity provider. It must not be the one the website uses.
3. Put `MCP_OIDC_ISSUER` and `MCP_OIDC_CLIENT_ID` in `.env` and run `docker compose up -d`.
4. Add the address in Claude or ChatGPT, with the client ID and secret of that second application.

Added or changed after an update? Assistants keep an old list of what they can do, so refresh or reconnect the connector.
