# Routes

AI Coach can read the roads of your rides and runs, and plan a route that fits a workout: warm up through town, the intervals on a long stretch without
traffic lights, back home easy. Ask your [AI assistant](assistants.md):

- *Which roads did I ride on Saturday, and where could I have done the intervals?*
- *Make me a route of about 60 km for Thursday's intervals, on stretches I know.*
- *Put that route on my watch.*

## What it knows of your roads

Every ride, run and walk with GPS is laid over the map of [OpenStreetMap](https://www.openstreetmap.org). Per part of the route AI Coach knows the kind of road
(cycle path, quiet road, main road, track), the surface, whether it is in town, and every stop on the way: traffic lights, give way, roundabouts, crossings,
barriers and sharp turns. Between them are the *clear stretches*: where you can keep going without stopping.

- The activity page shows this as a table, **Roads**.
- Stretches you have done more often are put together, with how often, when last, and how fast you usually go there.
- Parts the map does not match well are marked *unknown*, and not used for planning.
- It starts with your newest activities and does about 15 a minute in the background; the whole history takes a few hours.

## A route for a workout

The assistant looks for loops from home over stretches you know, long enough for the hard parts of the workout, and says how well each fits: which interval
goes on which stretch, and how far you ride easy before it. It can also take an earlier activity as the route. From that it plans a route with
[BRouter](https://brouter.de), on your server.

- A planned route is a draft first. The **Routes** page shows it on a map with the fit to the workout and its roads.
  The tab is there when your server runs the route planner. The map behind the route comes from OpenStreetMap, and only if you turn that on.
- **Put in Garmin** (or ask the assistant) makes it a *course* in Garmin Connect, named **AI Coach: …**, private. Send it to your watch from the Garmin Connect
  app or let it sync. **Take out of Garmin** removes it again. Only courses that AI Coach made can be removed; at most 5 a day.
- Only running and cycling, road or gravel.

## Privacy

Coordinates and your home never go to an assistant. It hears *3.2 km north-east of home*, and stretch numbers such as `s-123-2`. The map on the
Routes page stays in your browser. Home is the place where most of your activities start.

## What it needs

Two extra containers: `brouter`, the route planner, and `maps`, which downloads the map from brouter.de for the areas where most of your
activities start (squares of 5 by 5 degrees, 80 to 200 MB each). Once a month it gets a fresh copy. `brouter` has no connection to the internet.
BRouter needs about 400 MB of memory. The [portable version](../portable.md) has no route planner.
