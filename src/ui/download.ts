/**
 * Save a JSON file from the browser.
 *
 * The Export fallback path. It matters most exactly when the network path is
 * broken, so it uses nothing but a blob URL and an anchor click.
 */
export function downloadJson(filename: string, body: string): void {
  const blob = new Blob([body], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Revoke on the next turn: revoking synchronously can cancel the download in
  // some WebKit builds.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
