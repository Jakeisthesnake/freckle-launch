# Device harness — get the app onto my iPhone SE with a working feedback loop

Queue item 0 of `gardening-app.md`. Read that file first: its constraints,
platform decision, and Spike 2 bar all apply here. This file is the one run
that is *not* a garden feature.

## What I want

An app skeleton I can open on my iPhone SE, plus the machinery that makes every
later feature testable on that phone without me writing bug reports by hand.

Three parts.

**1. It runs on the phone.** A mobile web app served from my Linux laptop over
HTTPS, installable via Add to Home Screen. It must reach the point where I can
open it on the SE, see a page, and have the camera and GPS actually work —
including when launched from the Home Screen icon, not just in a Safari tab.

HTTPS is not optional: iOS denies `getUserMedia` and `geolocation` outside a
secure context, and does it quietly. Prefer `mkcert` with its root CA trusted
on the SE so this stays fully local. Fall back to a free `cloudflared` quick
tunnel only if the local cert path fails, and say so in the report if you do.
Write the setup down in the README as steps I can redo in a year.

**2. It tests itself on the device.** A self-test screen that runs registered
checks against the real phone and shows pass/fail for each. Ship it with the
checks that matter for this run:

- camera permission granted and a frame captured
- geolocation returns a fix
- service worker registered; app loads offline
- IndexedDB read/write round-trips
- running in standalone mode (Home Screen) vs browser tab — report which
- device and iOS version captured

Later features add their own checks to the same registry. Make that registration
API obvious and document it, because every future run depends on it.

**3. Diagnostics come back to my laptop on their own.** The app records
structured events: errors, unhandled promise rejections, failed self-test
checks, step timings, device info, and a persistent "something looks wrong"
button that captures current app state plus whatever I type into it.

It POSTs these to the dev server, which writes `.gstack/device-logs/<ISO
timestamp>.json`. Queue in IndexedDB when offline, flush on reconnect. Include
an Export button that produces the identical JSON as a fallback path.

The log format is the real deliverable here — it is the input to every fix run
from now on. It should be good enough that a fresh agent can read one file and
know what broke without asking me anything. Version the schema.

## Why now

Because it is the difference between "the app is broken on my phone" and a file
that says what broke, where, on what iOS version, at what step. Every later
queue item is graded on interventions, and an intervention where I have to
explain the bug from memory costs several times one where I paste a log path.

## How I will know it worked

I open the app on my iPhone SE from the Home Screen icon, tap Run self-test,
and every check passes. I tap the "something looks wrong" button and type a
sentence. Within seconds a new JSON file appears in `.gstack/device-logs/` on
my laptop containing that sentence, my device info, and the self-test results.
Then `bin/launch-fix` on that file starts a run that can act on it.

## Out of scope

- Anything about gardens. No plants, no maps, no climate data, no camera
  processing beyond proving a frame can be captured. This run builds the
  harness, not feature 1.
- Accounts, auth, hosting, deployment to anywhere but my LAN.
- Analytics, crash-reporting SaaS, or anything with a bill.
- Android or desktop polish. The SE at 375×667 is the only target that counts.

## Things I already know / constraints

- Everything in `gardening-app.md` under *Things I already know / constraints*
  applies, including the Spike 2 bar and the inference budget.
- **This run picks the stack for the whole app.** TypeScript is strongly
  implied — `./verify` already has a lane for it. Adding that lane's real
  wiring (a `package.json` with a working `test` script) is part of this run.
  "NO LANES RAN" is a failure.
- Choosing the framework is a stop-condition-adjacent architecture call. Make
  it, justify it in one paragraph in the report with the confidence score, and
  keep it boring — I will be living with it for seven more features.
- The laptop is Linux; assume nothing about macOS tooling.
- The SE and the laptop are on the same LAN. I can install a configuration
  profile on the phone if the run tells me exactly how.
- **Ask, do not guess:** if the local HTTPS cert path cannot be made to work
  unattended, stop and tell me what manual step you need rather than silently
  falling back to a tunnel and calling it done.
