#!/usr/bin/env node
/*
 * Generates the PWA icons as real PNGs, with no image dependency.
 *
 * iOS ignores SVG for `apple-touch-icon`, so actual PNG bytes are required.
 * Pulling in sharp (a native build) to draw a circle on a square would be a
 * poor trade, and a hand-rolled PNG encoder is about 40 lines: PNG is just
 * zlib-compressed scanlines plus CRC32'd chunks, and Node ships zlib.
 *
 *   node scripts/gen-icons.mjs
 */
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons')

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buf) {
  let c = -1
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typeAndData))
  return Buffer.concat([length, typeAndData, crc])
}

/** rgba: (x, y) -> [r, g, b, a] */
function png(size, rgba) {
  const raw = Buffer.alloc(size * (size * 4 + 1))
  let p = 0
  for (let y = 0; y < size; y += 1) {
    raw[p] = 0 // filter type 0 (None)
    p += 1
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = rgba(x, y)
      raw[p] = r; raw[p + 1] = g; raw[p + 2] = b; raw[p + 3] = a
      p += 4
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8   // bit depth
  ihdr[9] = 6   // colour type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// Deep green field, one off-centre freckle. Two colours, no gradient, and it
// stays legible at 60px on a Home Screen.
const BG = [20, 43, 32]
const DOT = [124, 191, 106]

function draw(size) {
  const cx = size * 0.5
  const cy = size * 0.5
  const outer = size * 0.30
  const inner = size * 0.135
  const offX = size * 0.11
  const offY = -size * 0.11
  return (x, y) => {
    const px = x + 0.5
    const py = y + 0.5
    const ringDist = Math.hypot(px - cx, py - cy)
    const dotDist = Math.hypot(px - (cx + offX), py - (cy + offY))
    const ringBand = Math.abs(ringDist - outer) < size * 0.038
    if (dotDist < inner || ringBand) return [...DOT, 255]
    return [...BG, 255]
  }
}

mkdirSync(OUT, { recursive: true })
for (const size of [180, 192, 512]) {
  const file = join(OUT, `icon-${size}.png`)
  writeFileSync(file, png(size, draw(size)))
  console.log(`wrote ${file}`)
}
writeFileSync(join(OUT, 'favicon.png'), png(32, draw(32)))
console.log(`wrote ${join(OUT, 'favicon.png')}`)
