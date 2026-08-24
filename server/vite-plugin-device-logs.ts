import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { networkInterfaces } from 'node:os'
import type { Plugin, ViteDevServer, PreviewServer } from 'vite'
import { handleReport, defaultLogDir, MAX_BODY_BYTES } from './log-receiver'
import { certLanIp, readRootCa } from './certs'

export const API_PATH = '/api/device-logs'
export const CA_PORT = 5180

/**
 * LAN address to print.
 *
 * Order matters: an explicit HOST_IP wins, then the address the certificate
 * actually covers, then interface detection. Preferring the cert means the
 * printed https URL can never be one the phone will reject.
 */
export function detectLanIp(): string {
  if (process.env.HOST_IP) return process.env.HOST_IP
  const fromCert = certLanIp()
  if (fromCert) return fromCert
  for (const addrs of Object.values(networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) return addr.address
    }
  }
  return 'localhost'
}

/** Read the body with a hard cap, so an oversized POST is refused mid-stream
 *  rather than buffered to completion first. */
function readBody(req: IncomingMessage): Promise<{ body: string; tooLarge: boolean }> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        resolve({ body: '', tooLarge: true })
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve({ body: Buffer.concat(chunks).toString('utf8'), tooLarge: false }))
    req.on('error', reject)
  })
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.setHeader('content-length', Buffer.byteLength(payload))
  // Note the absence of Access-Control-Allow-Origin. Combined with requiring
  // application/json (which forces a preflight), that stops a random page in
  // another tab from posting junk into the log directory a fix run reads.
  res.end(payload)
}

/** Simple flood cap. This endpoint is unauthenticated by design (LAN dev tool),
 *  so a runaway retry loop should not be able to fill the disk. */
class RateLimiter {
  private hits: number[] = []
  constructor(private readonly max = 60, private readonly windowMs = 60_000) {}
  allow(now = Date.now()): boolean {
    this.hits = this.hits.filter((t) => now - t < this.windowMs)
    if (this.hits.length >= this.max) return false
    this.hits.push(now)
    return true
  }
}

function middleware(logDir: string) {
  const limiter = new RateLimiter()

  return async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    const url = (req.url ?? '').split('?')[0]
    if (url !== API_PATH) return next()

    if (req.method === 'OPTIONS') {
      // Answered, but with no allow-origin header, so a cross-origin preflight
      // fails here rather than at the write.
      res.statusCode = 204
      res.end()
      return
    }

    if (req.method !== 'POST') {
      send(res, 405, { ok: false, error: 'Use POST.' })
      return
    }

    if (!limiter.allow()) {
      send(res, 429, { ok: false, error: 'Too many reports; try again in a minute.' })
      return
    }

    try {
      const { body, tooLarge } = await readBody(req)
      if (tooLarge) {
        send(res, 413, { ok: false, error: `Report exceeds the ${MAX_BODY_BYTES}-byte limit.` })
        return
      }
      const result = await handleReport({
        contentType: req.headers['content-type'],
        body,
        logDir,
      })
      if (result.body.ok) {
        console.log(`[device-log] wrote ${result.body.path}`)
      } else {
        console.warn(`[device-log] ${result.status}: ${result.body.error}`)
      }
      send(res, result.status, result.body)
    } catch (e) {
      send(res, 500, { ok: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
}

/**
 * A tiny plain-HTTP listener whose only job is handing the root CA to the phone.
 *
 * This exists because of a chicken-and-egg problem: until the CA is trusted,
 * the HTTPS origin shows a full-page certificate warning, and instructing
 * someone to tap through a certificate warning in order to install a
 * certificate is a bad habit to teach and a worse thing to debug. Plain HTTP is
 * fine here: a public root certificate is not a secret, and the private key
 * never leaves the laptop.
 */
function startCaServer(lanIp: string): void {
  const ca = readRootCa()
  if (!ca) return

  const server = createServer((req, res) => {
    if ((req.url ?? '').startsWith('/rootCA.pem')) {
      res.statusCode = 200
      // This exact content type is what makes iOS treat the download as a
      // configuration profile ("Profile Downloaded") instead of showing text.
      res.setHeader('content-type', 'application/x-x509-ca-cert')
      res.setHeader('content-disposition', 'attachment; filename="freckle-dev-ca.pem"')
      res.end(ca)
      return
    }
    res.statusCode = 200
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>freckle dev certificate</title>
<style>
 body{font:16px/1.5 -apple-system,system-ui,sans-serif;margin:0;padding:24px;
      background:#101a14;color:#e8f0ea;max-width:32rem}
 a.btn{display:block;text-align:center;background:#7cbf6a;color:#0d1a11;
       font-weight:700;padding:16px;border-radius:10px;text-decoration:none;margin:20px 0}
 ol{padding-left:20px} li{margin-bottom:10px} code{background:#1e3126;padding:2px 5px;border-radius:4px}
</style>
<h1>freckle dev certificate</h1>
<p>Three steps, once per device. Then the app gets camera and location access.</p>
<a class="btn" href="/rootCA.pem">1. Download the certificate</a>
<ol start="2">
  <li>Settings &rarr; General &rarr; <b>VPN &amp; Device Management</b> &rarr;
      tap the downloaded profile &rarr; <b>Install</b>.</li>
  <li>Settings &rarr; General &rarr; About &rarr; <b>Certificate Trust Settings</b> &rarr;
      turn <b>on</b> the freckle dev CA. This second step is separate and easy to miss;
      without it iOS still refuses the camera.</li>
</ol>
<p>Then open <code>https://${lanIp}:5173</code> and use Share &rarr; Add to Home Screen.</p>`)
  })

  server.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code === 'EADDRINUSE') {
      console.warn(`[certs] port ${CA_PORT} is busy; the CA helper page is not running.`)
    } else {
      console.warn(`[certs] helper server error: ${e.message}`)
    }
  })
  server.listen(CA_PORT, '0.0.0.0')
  server.unref()
}

function banner(lanIp: string, https: boolean): void {
  const scheme = https ? 'https' : 'http'
  const lines = [
    '',
    '  freckle harness ready',
    '',
    ...(https
      ? [
          '    On the phone, FIRST TIME ONLY:',
          `      1. open  http://${lanIp}:${CA_PORT}        <- installs the certificate`,
          '      2. Settings > General > VPN & Device Management > install the profile',
          '      3. Settings > General > About > Certificate Trust Settings > turn it on',
          '',
          '    Then, every time:',
          `      open  ${scheme}://${lanIp}:5173   and use Share > Add to Home Screen`,
        ]
      : [
          '    No certificate yet, so camera and location will NOT work on the phone.',
          '    Run  bin/dev-cert  (or "npm run phone", which does it for you).',
          '',
          `      laptop only:  ${scheme}://localhost:5173`,
        ]),
    '',
    '  logs land in  .gstack/device-logs/',
    '',
  ]
  console.log(lines.join('\n'))
}

/**
 * Wires the diagnostics endpoint into both the dev server and the preview
 * server, so `npm run dev` and `npm run phone` behave identically from the
 * phone's point of view.
 */
export function deviceLogsPlugin(logDir = defaultLogDir()): Plugin {
  const handler = middleware(logDir)
  const lanIp = detectLanIp()
  let started = false

  const attach = (server: ViteDevServer | PreviewServer, https: boolean) => {
    server.middlewares.use((req, res, next) => { void handler(req, res, next) })
    if (!started) {
      started = true
      startCaServer(lanIp)
      // Printed after Vite's own banner.
      setTimeout(() => banner(lanIp, https), 60)
    }
  }

  return {
    name: 'freckle:device-logs',
    configureServer(server) {
      attach(server, Boolean(server.config.server.https))
    },
    configurePreviewServer(server) {
      attach(server, Boolean(server.config.preview.https))
    },
  }
}
