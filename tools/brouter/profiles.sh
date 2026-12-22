#!/bin/sh
# AI Coach's routing profiles: BRouter's own, plus a line that names the tags AI Coach reads.
# BRouter only reports the tags a profile uses, so without it a route says nothing about the road.
set -eu
cd "$1"
WAY='assign aicoachWayTags = or highway= or surface= or smoothness= or tracktype= or estimated_town_class= or estimated_traffic_class= or estimated_forest_class= or estimated_river_class= or estimated_noise_class= or maxspeed= or cycleway= or lit= or bicycle= or foot= or segregated= or junction= or bridge= tunnel='
NODE='assign aicoachNodeTags = or highway= or barrier= or crossing= estimated_crossing_class='
make() {   # make <from> <to>
  awk -v way="$WAY" '/^---context:node/ && !done { print way; print ""; done = 1 } { print }' "$1.brf" > "$2.brf"
  printf '\n%s\n' "$NODE" >> "$2.brf"
}
make shortest aicoach-follow     # to lay a recorded track on the map: nothing but distance counts
make fastbike aicoach-road       # a road bike
make trekking aicoach-gravel     # also unpaved
make hiking-mountain aicoach-run # on foot
