# Changelog

All notable changes to this project are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions are
`MAJOR.MINOR.PATCH.MICRO`.

## [0.1.0.0] - 2026-08-24

First code in the repo. Queue item 0 of the gardening app: a device harness you
can open on an iPhone SE, that tests itself on the phone and mails its own
diagnostics back to the laptop.

### Added

- **Run it on your phone.** `npm run phone` mints a locally-trusted HTTPS
  certificate, builds, serves it over your LAN, and prints the exact three iOS
  taps needed to trust the certificate. Add to Home Screen and it launches
  standalone, with camera and location working.
- **Tap "Run self-test" and see what actually works on the device.** Eight
  checks against the real phone: secure context, launch mode, device and iOS
  version, service worker, offline cache, IndexedDB round trip, a captured
  camera frame, and a GPS fix. Each failure says what to do about it, not just
  that it failed.
- **Tap "Something looks wrong", type a sentence, and a JSON file appears on the
  laptop.** It carries your note, the device and iOS version, the last self-test
  run, and the recorded errors. The app tells you the filename it landed as, so
  you can paste it straight into `bin/launch-fix`. Offline, it queues on the
  device and sends itself when you reconnect; Export writes the identical file
  by hand when the network is the broken thing.
- **A stale phone can no longer lie to you.** The service-worker cache is named
  after the build, and the self-test fails when the two disagree, so a log can
  say "you are debugging last week's bundle" instead of sending you hunting.
- Docs written to be redone in a year with no memory of this: `README.md` for
  the phone setup, `docs/DEVICE-LOG.md` and `docs/device-log.schema.json` for
  the log format, `docs/SELF-TEST.md` for adding a check.

### Changed

- `./verify` now runs a real TypeScript lane instead of printing
  `NO LANES RAN`. It installs dependencies first when `node_modules` is
  missing, so a fresh clone is green rather than erroring on a missing binary.

### Fixed

- A self-test check that threw with a deep stack produced a report the server
  rejected outright, destroying the log in exactly the case it was needed.
  Oversized errors are now truncated at the source and say how much was cut.
- The printed `https://` address is now read back off the certificate, so it
  can never be an address the certificate does not cover.
