/**
 * Phone / second-device detection on the candidate's camera feed.
 *
 * Loads TensorFlow.js + COCO-SSD from a CDN on demand — no npm install required,
 * no bundle bloat for interviews that don't use it. The COCO-SSD model is ~6 MB
 * and runs in WASM on the candidate's machine. No frames leave the browser.
 *
 * Usage:
 *   const detector = await loadPhoneDetector()
 *   const flags = await detector.detect(videoEl)
 *   //  flags = [{ class: 'cell phone', score: 0.78, bbox: [x, y, w, h] }]
 */

declare global {
  interface Window {
    tf?: any
    cocoSsd?: any
  }
}

let modelPromise: Promise<any> | null = null

// Load a script tag once. Re-uses an existing tag if it already exists.
const loadScript = (src: string) => new Promise<void>((resolve, reject) => {
  if (document.querySelector(`script[src="${src}"]`)) return resolve()
  const s = document.createElement('script')
  s.src = src
  s.async = true
  s.onload = () => resolve()
  s.onerror = () => reject(new Error(`Failed to load ${src}`))
  document.head.appendChild(s)
})

export interface PhoneDetection {
  class: string
  score: number
  bbox: [number, number, number, number]   // [x, y, width, height] in pixels
}

export interface PhoneDetector {
  /** Run one pass against a live video element. Returns suspicious objects only. */
  detect: (video: HTMLVideoElement) => Promise<PhoneDetection[]>
  dispose: () => void
}

// COCO-SSD labels we treat as "second device / cheating tool"
const SUSPICIOUS_CLASSES = new Set([
  'cell phone',   // primary target
  'laptop',       // a second laptop being held up
  'tv',           // sometimes a tablet/external screen gets classified as tv
  'remote',       // rare false-positive but worth logging
  'book',         // candidate reading from a printed sheet
])

const MIN_CONFIDENCE = 0.55   // tuned to balance false positives vs. catch rate

export async function loadPhoneDetector(): Promise<PhoneDetector> {
  if (!modelPromise) {
    modelPromise = (async () => {
      // If face-api.js already injected a bundled TFJS, we skip loading our
      // CDN copy entirely — they'd collide otherwise (the "t is not a function"
      // error). face-api ships its own tfjs-core under window.tf in that case.
      const tfAlreadyLoaded = typeof window.tf !== 'undefined'
      if (!tfAlreadyLoaded) {
        await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.20.0/dist/tf.min.js')
      }
      await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js')

      if (!window.cocoSsd) throw new Error('coco-ssd failed to load')

      try {
        // 'lite_mobilenet_v2' is the smallest variant — faster, lower power, 80% as
        // accurate as the full model. Good tradeoff for periodic background checks.
        const model = await window.cocoSsd.load({ base: 'lite_mobilenet_v2' })
        return model
      } catch (e) {
        console.warn('[phone-detector] model load failed; phone detection unavailable for this session:', e)
        modelPromise = null  // reset so a future retry could work
        throw e
      }
    })()
  }
  const model = await modelPromise

  // Track whether the model has thrown — once it does, we disable further calls
  // to avoid the React error overlay flooding.
  let permanentlyDisabled = false

  return {
    async detect(video) {
      if (permanentlyDisabled) return []
      if (!video || video.readyState < 2) return []
      try {
        const predictions: any[] = await model.detect(video)
        return predictions
          .filter(p => SUSPICIOUS_CLASSES.has(p.class) && p.score >= MIN_CONFIDENCE)
          .map(p => ({ class: p.class, score: p.score, bbox: p.bbox as [number, number, number, number] }))
      } catch (e) {
        // TFJS double-load conflict (face-api bundles its own tfjs, our CDN
        // tfjs also runs). They clash inside `model.detect`. We disable phone
        // detection for the rest of the session rather than spam the console.
        console.warn('[phone-detector] inference failed; disabling for this session:', e)
        permanentlyDisabled = true
        return []
      }
    },
    dispose() {
      permanentlyDisabled = true
    },
  }
}

// Install a one-time guard so TFJS unhandled-promise-rejections don't pop
// the Next.js error overlay. Anything originating in tfjs/coco-ssd internals
// is logged but never escalated.
if (typeof window !== 'undefined' && !(window as any).__hv_tf_guard) {
  ;(window as any).__hv_tf_guard = true
  window.addEventListener('unhandledrejection', (ev) => {
    const stack = String(ev.reason?.stack || ev.reason || '')
    if (stack.includes('tf-core.esm') || stack.includes('tfjs') || stack.includes('coco-ssd')) {
      console.warn('[phone-detector] swallowed TFJS unhandledrejection:', ev.reason)
      ev.preventDefault()
    }
  })
}
