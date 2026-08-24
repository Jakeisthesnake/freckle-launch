export const MAX_NOTE = 4000
export const MAX_MESSAGE = 4000
export const MAX_STACK = 8000
export const MAX_DETAIL = 2000

/**
 * Control characters, except tab (09), newline (0A) and carriage return (0D).
 * Covers C0 (00-1F), DEL (7F) and C1 (80-9F).
 */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g

/**
 * Strip control characters and cap length.
 *
 * This is not cosmetic. `bin/launch-fix` cats a device log verbatim into the
 * prompt of an agent it then runs with --dangerously-skip-permissions
 * (launch-fix:82, :116, :137), and the endpoint that writes those logs has no
 * auth. ANSI escapes and control bytes have no business in that pipeline.
 *
 * Tab, newline and carriage return survive: they are legitimate in a typed note
 * and in a stack trace.
 */
export function sanitizeText(input: string, max: number): string {
  const stripped = input.replace(CONTROL_CHARS, '')
  return stripped.length > max ? stripped.slice(0, max) : stripped
}

/** Empty or whitespace-only notes become null rather than an empty string. */
export function normalizeNote(note: string | null | undefined): string | null {
  if (note == null) return null
  const clean = sanitizeText(note, MAX_NOTE)
  return clean.trim().length === 0 ? null : clean
}
