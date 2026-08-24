# <Gardening-app>

> Copy this file to `docs/feature-requests/<slug>.md`, fill it in, then run:
>
>     bin/launch-autonomous docs/feature-requests/<slug>.md
>
> Prose is fine — you do not have to be precise. `/spec` interrogates this
> into a real spec. The sections below are prompts for your own thinking, not
> a form the tooling parses. Delete any that do not apply.

## What I want

Can you please develop and ios app that help a user design and maintain their garden? It has two sections: design and maintain. The design section uses climate data, a shade map, plus site specific data (infrustructure, goelogy, etc) to work with the user to design a garden. User input can either be conversational ("maximize the food I can grow this year, but put some flowers outside that window") or more structured to give the user more precise guidance of what should go where. The maintain section uses the current time and state of the garden to list what tasks need to be done and how long they will take.

Climate data is either provided by the user or if allowed, uses the gps location to lookup climate data for the location.

A shade map is made by using a video of the garden and the building/trees around the garder plus the location and time to make a 3d map and calculate the shade for the garden. I suspect each square foot of the garden should be discritized as part of the data structure for the garden. The shade map would calculate the amount of direct sun each square gets. I am not sure how to use that data to decide whether it gets enough sun for a certain type of plant, so that will need to be figured out.

Site specific data could be anything from permanent boundaries, hardscaping and infrustructure to soil type. Not sure how to handle this since some users will want to play with a clean slate (i.e. "disregard any current paths") and some users will want to limit what can change (i.e. "that area needs to remain a gravel bed"). I think a video tour could be useful for quickly catagorizing the existing garden and then the user can specify what is permanent, what can be moved, and add or modify things that the video miscatagorized.

Working with the user involves figuing out their motives. This section should be fleshed out with a search of the internet to get a list of what users want from thier garden (i.e. food, a place to hange out, beautiful flowers, support native wildlife, privacy, how much effort is involved to maintian it, fire safety, shade from the sun, etc). The data structure from the garden will need a way to manage these specifications. The user could have a conversation with the app, guided by questions about what they want. The app could run the suggestions through some sort of algoryth or diffusion to generate images or maps of the garden to help the user identify what they like. Additionally, the user could directly specify what they want certain parts of the garden to look like. The end result would be a map of the garden and a 3d rendering of the garden that the user can explore.

The current state of the garden tracks what plants are planted where as well as how they are doing (healthy, dehydrated, seedlings, ready for harvest, etc). This is likely easiest by having the app track daily weather and a video tour of the garden so the app can look at images of each plant and see how they are doing.

The list of tasks is prioritzed based on what is most important to the user (i.e. harvests from the garden, a nice asthetic, how much time they have available, etc).

## Why now

I want an app to help with garden design and maintenance.

## How I will know it worked

I get take my phone and make a video of my garden and then the app will help me redeign it to the garden of my dreams.

## Out of scope

Everything under "What I want" is wanted and is getting built. It is not being
built in one run — not because the features are too ambitious, but because
Spike 2 grades **per feature** ("after 3 features, if the median exceeds 12
interventions or 10 hours"). One run that attempts the whole app produces one
unverifiable blob and measures nothing. So the app ships as a queue.

### Genuinely out of scope — not later, not ever in this app

- **The robot.** No hardware, no robot integration, no BOM, no shared data
  format with the robot. Spike 1 is a separate track, and coupling them now
  forces the FFI/wire-format decision this repo has not made.
- **Accounts, auth, multi-tenancy, monetization, App Store submission.**
  One user, one garden — mine.
- **Sovereignty compliance.** The capability-season doc already records this
  app as an explicit exception: hosted models on my API keys are fine here.
  If it ever becomes the product, that question reopens before a customer
  touches it. Do not spend Spike 2 hours on it.
- **Anything with a recurring bill** beyond the inference cap below.

### The queue — build in this order, one run each

Each numbered item becomes its own file in this directory when its turn comes,
and each run must leave the app working end to end at that stage. **A run
implements exactly one item.** If a run finishes its item early, it stops and
reports — it does not start the next one, because that destroys the
per-feature measurement this spike exists to produce.

0. **Device harness.** The app skeleton, served to the iPhone SE over HTTPS,
   plus the self-test and diagnostics loop described under *Closing the device
   loop* below. Nothing garden-related. *First, because it is what makes every
   later item verifiable from the phone instead of from my recollection of what
   went wrong.* See `docs/feature-requests/00-device-harness.md`.
1. **Sun map.** Phone video + location + timestamp → 2D garden map discretized
   into 1 sq ft cells, direct-sun hours per cell for a given date. *The
   load-bearing unknown, with a checkable numeric output, and every later item
   reads from that grid.*
2. **Site data.** Video tour → categorized existing features (paths,
   hardscape, beds, structures). User marks each permanent / movable / wrong,
   and corrects miscategorizations.
3. **Goals conversation.** Research what people actually want from a garden,
   turn it into a structured goal set the data model can hold, and elicit it
   conversationally. This is where "maximize food, flowers outside that
   window" gets parsed into something the planner can use.
4. **Planting plan.** Goals + sun map + climate → what goes in which cells.
   Needs the sun-hours→plant-suitability mapping resolved (see below).
5. **Garden state + task list.** What is planted where, current state, daily
   weather → prioritized task list with time estimates.
6. **Plant health from video.** The app looks at each plant and assesses it.
   *Late deliberately:* this is the same perception problem as Spike 4, which
   is deferred by decision. Until then item 5 takes plant state from me.
7. **Renders and explorable 3D.** Generated imagery to help me find what I
   like, and a 3D garden I can walk. The payoff, built on a foundation that
   works.
8. **Master gardener mode.** Wanted, and currently unspecified — the
   capability-season doc says outright that "nobody can build it from this."
   Needs its own feature request written before it is buildable.

If a run believes an item is mis-ordered, it says so in the completion report
and stops. It does not resequence the queue on its own.

## Things I already know / constraints

**What this is.** Two things at once, and both are real. It is a product I
actually want to exist and would use on my own yard. It is also Spike 2 of the
capability season, and the documented pivot if the hardware proves too hard.

The queue above exists to serve both: shipping one working item per run is what
makes the app real, *and* it is the only shape that produces a per-feature
number. Where they conflict, the measurement wins on timing only — it is the
one with a season deadline. It never wins by cutting a feature I want.

**The bar this run is graded against** (from the spike table, not negotiable
by the run):
- Pass: one feature end to end within **4 of my hours** at **≤6 interventions**.
- Kill: after 3 features, if the median exceeds **12 interventions or 10 hours**,
  minimal-guidance is falsified at current tooling → publish the number and stop.
- Budget: **$400–1,200 inference for all of Spike 2**, and the season doc flags
  this as the line most likely to overrun silently. Log token spend in the
  completion report.

**My constraints.** ~10 hrs/week, newborn, day job. My *review time* is the
scarce resource, not wall-clock — prefer a run that takes eight unattended
hours and needs twenty minutes of my attention over one that finishes fast and
needs me at the keyboard.

**Site.** Oakland, USDA 10a/10b, effectively frost-free year round. No hard
seasonal deadline on the app. Use my yard as the only test fixture.

**Platform — RESOLVED: mobile web app (PWA), not native iOS.**

Hardware I actually have: a Linux laptop (no `swift`, `swiftc`, `xcodebuild`,
`xcrun` — a native iOS app cannot be built or tested here at all) and an
**iPhone SE** for on-device testing. No Mac.

The case for native iOS was ARKit. It does not survive contact with this
hardware: **no iPhone SE generation has LiDAR**, so ARKit would contribute
camera pose and no depth mesh — and there is no machine here that can compile
it regardless. PWA is the correct choice, not the consolation one.

What that means concretely: `./verify` runs the TypeScript lane, the agent
builds and tests headlessly on the laptop, and I load the app on the SE by
opening a URL and using *Add to Home Screen*. One codebase, no App Store, no
provisioning profiles.

**Serving it to the phone is a real setup task, not a detail.** iOS Safari
requires a *secure context* for `getUserMedia` (camera) and `geolocation` —
plain `http://<laptop-ip>:<port>` silently denies both, which will look like a
broken feature and waste an intervention. Solve it once, in the first run:

- Preferred: `mkcert` for a locally-trusted cert, its root CA installed on the
  SE (Settings → Profile Downloaded, then General → About → Certificate Trust
  Settings → enable full trust). Fully local, no external service, no bill.
- Fallback if that fights back: a free HTTPS tunnel (`cloudflared` quick
  tunnel). Works immediately; costs an external dependency.

Also verify early, because it is a known iOS sharp edge: the camera must work
in **standalone mode** (launched from the Home Screen icon), not just in the
Safari tab. Test both.

**Screen budget:** iPhone SE is 375×667 CSS pixels. That is the design target
and the viewport `/qa` should screenshot at. If a layout only works on a
laptop, it does not work.

**Language lane.** This repo has no language committed to and `./verify` has no
active lane. Whatever is chosen above must add its lane as part of the feature —
and note that "choose a language" is a documented stop condition for unattended
runs, which is why it is being decided here rather than mid-run.

**Closing the device loop.** Every feature must be testable *on the SE* and must
leave evidence I did not have to write down myself. Two layers, both required
from item 0 onward:

1. **Self-test, on device.** Each feature registers a check that runs against
   the real phone — camera opens, GPS returns a fix, the sun map renders, the
   grid holds N cells. A "Run self-test" screen executes all registered checks
   and shows pass/fail per feature. New feature, new check: a feature that
   registers no check is not done.
2. **Diagnostics that come back on their own.** The app records structured
   events — errors, unhandled rejections, failed self-test checks, step
   timings, device and iOS version, plus a "something looks wrong here" button
   that captures the current screen state and whatever I type. Because the SE
   is already talking to my laptop, the app **POSTs these back to the dev
   server**, which writes them to `.gstack/device-logs/<timestamp>.json`. No
   AirDropping files around. If the phone is offline it queues in IndexedDB and
   sends on reconnect, and an "Export" button dumps the same JSON as a
   fallback.

`bin/launch-fix <log>` then starts a run against those logs. That is the loop:
use the app on the SE → logs land on the laptop → one command starts the fix
run → next feature. Each fix run counts as an intervention for Spike 2
purposes, so the log must be good enough that fixing does not need me to
explain what happened.

**Do not reinvent:** solar position math (SunCalc or equivalent), USDA hardiness
zone lookup, and NOAA/OpenWeather for climate normals. Structure-from-motion
from phone video is a real research problem — if the chosen library cannot do
it reliably, say so and stop rather than shipping a fake shade map.

**Ask, do not guess.** I genuinely do not know the answers to these and would
rather the run stop than invent them:
- How direct-sun-hours per cell maps to "enough sun for this plant." I flagged
  this in the description and I still don't know it.
- The permanence model for site data — how a user marks a gravel bed as fixed
  versus "disregard the existing paths." I have not decided the interaction.
- Whether the 1 sq ft cell is the right discretization or just my first guess.
