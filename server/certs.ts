import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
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
