import type { Check } from '../types'

export interface Frame {
  width: number
  height: number
}

export interface CameraDeps {
  /** Undefined when `navigator.mediaDevices` is missing, which is what iOS does
   *  outside a secure context. */
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>
  grabFrame?: (stream: MediaStream) => Promise<Frame>
}

/** Draw one frame from the stream into a canvas and report its real size. */
async function defaultGrabFrame(stream: MediaStream): Promise<Frame> {
  const video = document.createElement('video')
  video.srcObject = stream
  video.muted = true
  video.setAttribute('playsinline', 'true') // iOS refuses inline playback without it
  await video.play()

  // Safari reports 0x0 until metadata lands.
  if (!video.videoWidth) {
    await new Promise<void>((resolve) => {
      const done = () => resolve()
      video.addEventListener('loadedmetadata', done, { once: true })
      setTimeout(done, 2000)
    })
  }

  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  const ctx = canvas.getContext('2d')
  if (ctx && canvas.width > 0) ctx.drawImage(video, 0, 0)

  video.pause()
  video.srcObject = null
  return { width: canvas.width, height: canvas.height }
}

function defaultDeps(): CameraDeps {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
  return {
    ...(md ? { getUserMedia: (c: MediaStreamConstraints) => md.getUserMedia(c) } : {}),
    grabFrame: defaultGrabFrame,
  }
}

/**
 * Proves the camera actually produces pixels, not just that a permission was
 * granted. A stream that opens and yields a 0x0 frame is a real iOS failure
 * mode and it does not throw, so it has to be asserted explicitly.
 */
export function createCameraCheck(deps?: CameraDeps): Check {
  return {
    id: 'camera-frame',
    label: 'Camera captures a frame',
    feature: 'harness',
    requiresGesture: true,
    timeoutMs: 15_000,
    run: async (ctx) => {
      const d = deps ?? defaultDeps()
      if (!d.getUserMedia) {
        return {
          status: 'fail',
          detail:
            'navigator.mediaDevices is undefined. iOS hides the camera API outside a ' +
            'secure context rather than denying it. Fix: open the https:// URL.',
        }
      }

      let stream: MediaStream
      try {
        stream = await d.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      } catch (e) {
        return { status: 'fail', detail: cameraErrorHelp(e) }
      }

      try {
        ctx.log('camera stream opened')
        const frame = await (d.grabFrame ?? defaultGrabFrame)(stream)
        if (!frame.width || !frame.height) {
          return {
            status: 'fail',
            detail:
              'The camera opened but the captured frame was 0x0, so no pixels reached the ' +
              'canvas. This usually means the video element never got metadata. ' +
              'Fix: retry; if it repeats, close other apps using the camera.',
            data: { ...frame },
          }
        }
        return {
          status: 'pass',
          detail: `Captured a ${frame.width}x${frame.height} frame.`,
          data: { ...frame, tracks: stream.getTracks().length },
        }
      } finally {
        // Always release the camera. A self-test that leaves the camera light on
        // looks like a bug even when everything passed.
        for (const track of stream.getTracks()) {
          try { track.stop() } catch { /* already stopped */ }
        }
      }
    },
  }
}

/** Problem, cause, fix. iOS never re-prompts after a denial, so the recovery
 *  path has to be spelled out or the check is permanently red. */
function cameraErrorHelp(e: unknown): string {
  const name = e instanceof Error ? e.name : 'Error'
  const message = e instanceof Error ? e.message : String(e)

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return (
      'Camera permission was denied, and iOS will not ask again on its own. ' +
      'Fix, in a Safari tab: tap the aA button in the address bar > Website Settings > ' +
      'Camera > Allow. From the Home Screen app: Settings > Apps > Safari > Camera. ' +
      'Then run the self-test again.'
    )
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `${name}: no camera was found on this device. (${message})`
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `${name}: the camera exists but could not be started, usually because another app holds it. Fix: close other camera apps and retry. (${message})`
  }
  return `${name}: ${message}`
}
