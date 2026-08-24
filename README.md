# freckle-launch

Seeing how far I can get with agentic coding on the freckle project.

Queue item 0 is built: a **device harness** — a mobile web app that runs on an
iPhone SE, tests itself on the phone, and posts diagnostics back to this laptop
on its own. Everything after this is a garden feature that plugs into it.

See `docs/feature-requests/gardening-app.md` for the queue.

## Get it on the phone

Three commands and three one-time taps. The phone and the laptop have to be on
the same wifi.

```bash
npm ci
npm run phone
```

`npm run phone` mints the HTTPS certificate if it is missing, builds, serves,
and prints exactly what to do next:

```
  freckle harness ready

    On the phone, FIRST TIME ONLY:
      1. open  http://192.168.86.52:5180        <- installs the certificate
      2. Settings > General > VPN & Device Management > install the profile
      3. Settings > General > About > Certificate Trust Settings > turn it on

    Then, every time:
      open  https://192.168.86.52:5173   and use Share > Add to Home Screen

  logs land in  .gstack/device-logs/
```

Do those three steps once per phone. **Step 3 is a separate screen from step 2
and it is the one everybody misses** — iOS installs a certificate and still does
not trust it until you flip the switch under Certificate Trust Settings.

Then open the `https://` URL and use **Share → Add to Home Screen**. Launch it
from the icon, not from the tab: standalone mode is the thing that actually gets
tested, and some iOS behaviour differs between the two.

### Why the certificate is not optional

iOS refuses `getUserMedia` (camera) and `geolocation` outside a *secure
context*, and it refuses them silently. Over plain `http://192.168.x.x:5173`
the camera does not error — the API is simply not there. That looks exactly
like a broken feature, and chasing it costs an evening.

So `bin/dev-cert` mints a real certificate with
[mkcert](https://github.com/FiloSottile/mkcert), signed by a local CA. It
downloads a version-pinned mkcert and refuses to run it unless the sha256
matches. It does **not** run `mkcert -install`: adding the CA to this laptop's
system trust store needs `sudo`, and the laptop is not the target.

**What trusting that CA means:** anything holding
`.gstack/certs/rootCA-key.pem` (and mkcert's copy under `mkcert -CAROOT`) can
impersonate any website to that phone. The key never leaves this laptop, and
`.gstack/` is gitignored. To undo it: on the phone, Settings → General → VPN &
Device Management → remove the profile.

### If something goes wrong

| Symptom | Cause | Fix |
|---|---|---|
| Safari shows a certificate warning | CA installed but not trusted | Settings → General → About → **Certificate Trust Settings** → turn it on (step 3) |
| Camera and location rows fail, `secure-context` also fails | You opened the `http://` URL | Open the `https://` one |
| Camera fails, `secure-context` passes | Permission denied earlier; iOS never re-asks | aA button → Website Settings → Camera → Allow |
| `service-worker` fails | You ran `npm run dev`, not `npm run phone` | The worker only registers in a production build |
| `service-worker` says **stale** | The phone is serving an old cache | Close every tab of the app, or delete and re-add the Home Screen icon |
| The cert has the wrong IP (laptop moved networks) | SANs are pinned to the LAN IP | `bin/dev-cert --force` |
| Wrong IP detected (multiple interfaces) | Detection picks the first one | `HOST_IP=192.168.1.42 npm run phone` |
| Port 5180 busy | Something else holds it | The app still works; get the CA from `.gstack/certs/rootCA.pem` by hand |

## Using it

**Run self-test.** Eight checks against the real phone: secure context, launch
mode, device and iOS version, service worker, offline cache, IndexedDB round
trip, camera frame capture, and a GPS fix. Camera and location raise iOS
permission prompts; answering Allow is part of the test. A run with failures
sends itself to the laptop without being asked.

**Something looks wrong.** Persistent button on every screen. Type a sentence,
tap send. It attaches the device info, the last self-test run, and the recorded
events. It then tells you the actual outcome — including the filename on the
laptop, or the reason it could not get there. If the phone is offline the report
is queued in IndexedDB and sends itself on reconnect. **Export** produces the
same bytes as a file, for when the network path is the thing that is broken.

**Then, on the laptop:**

```bash
bin/launch-fix                      # newest log
bin/launch-fix --since 2h           # everything from the last 2 hours
```

That is the loop: use the app on the phone → a JSON file lands here → one
command starts a run that can act on it.

## Adding to it

- **A new self-test check:** `docs/SELF-TEST.md`. Every queue feature registers
  one. A feature that registers no check is not done.
- **The log format:** `docs/DEVICE-LOG.md` and `docs/device-log.schema.json`.
  The schema is versioned and the server rejects what it does not understand.

## Commands

| Command | What it does |
|---|---|
| `npm run phone` | Cert + production build + HTTPS server. **The device command.** |
| `npm run dev` | Cert + Vite dev server with hot reload. Laptop only: no service worker. |
| `npm test` | `tsc --noEmit` then the Vitest suite. |
| `npm run cert` | Just the certificate. `bin/dev-cert --force` to reissue. |
| `npm run icons` | Regenerate the PWA icons. |
| `node scripts/screenshot.mjs` | Drive the app at 375x667 and write `docs/screenshots/device-harness/`. Needs a one-time `npm i -D --no-save playwright@1.62.1 && npx playwright install chromium` — Playwright is deliberately not a dependency, because its postinstall pulls a ~115MB browser and `./verify` runs `npm ci`. |
| `./verify` | The repo-wide gate. Run this before you believe anything. |

## Verification

`./verify` is the single source of truth for "is this repo green?" It runs one
lane per language, and a lane only runs if its marker file exists.

The **typescript** lane is live: `package.json` declares a `test` script, so
`./verify` type-checks and runs the suite. It installs dependencies first if
`node_modules` is missing, so a fresh clone is green rather than erroring.

Adding a language means adding its lane to `./verify`. A language with no lane
is a language with no safety net.

## Layout

```
bin/dev-cert                  pinned, checksummed mkcert; local CA; leaf cert
server/log-receiver.ts        validate + write .gstack/device-logs/*.json
server/vite-plugin-*.ts       /api/device-logs, plus the CA helper on :5180
src/selftest/registry.ts      registerCheck / runChecks
src/selftest/checks/          the eight built-in checks
src/diagnostics/              recorder, offline queue, transport, report assembly
src/ui/                       three screens, the report sheet, the error boundary
public/sw.js                  hand-written service worker, cache named per build
docs/device-log.schema.json   the contract
```
