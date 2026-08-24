import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { X509Certificate } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const CERT_DIR = join(ROOT, '.gstack', 'certs')
export const CERT_FILE = join(CERT_DIR, 'dev-cert.pem')
export const KEY_FILE = join(CERT_DIR, 'dev-key.pem')
export const CA_FILE = join(CERT_DIR, 'rootCA.pem')

export interface CertPair {
  cert: Buffer
  key: Buffer
}

/**
 * Read the locally-generated cert pair, or return undefined.
 *
 * Returning undefined rather than throwing keeps `npm run dev` usable on the
 * laptop before `bin/dev-cert` has ever run. The phone path is the one that
 * needs HTTPS, and `npm run phone` runs dev-cert first.
 */
export function readCertPair(): CertPair | undefined {
  if (!existsSync(CERT_FILE) || !existsSync(KEY_FILE)) return undefined
  try {
    return { cert: readFileSync(CERT_FILE), key: readFileSync(KEY_FILE) }
  } catch {
    return undefined
  }
}

export function readRootCa(): Buffer | undefined {
  if (!existsSync(CA_FILE)) return undefined
  try {
    return readFileSync(CA_FILE)
  } catch {
    return undefined
  }
}

/**
 * The LAN address the certificate actually covers.
 *
 * The dev server and `bin/dev-cert` detect the LAN IP by different means
 * (`os.networkInterfaces()` vs `ip -4 -o addr show scope global`). On a machine
 * with a VPN or a docker bridge they can disagree, and then the banner prints
 * an https URL the certificate does not cover. The phone shows a certificate
 * warning, and the README's troubleshooting table blames the wrong thing.
 *
 * Reading the SAN back off the cert makes the printed URL correct by
 * construction. Returns undefined when there is no cert yet.
 */
export function certLanIp(): string | undefined {
  const pair = readCertPair()
  if (!pair) return undefined
  try {
    const san = new X509Certificate(pair.cert).subjectAltName
    if (!san) return undefined
    // "DNS:localhost, IP Address:192.168.86.52, IP Address:127.0.0.1"
    const ips = [...san.matchAll(/IP Address:([0-9.]+)/g)].map((m) => m[1]!)
    return ips.find((ip) => ip !== '127.0.0.1')
  } catch {
    return undefined
  }
}
