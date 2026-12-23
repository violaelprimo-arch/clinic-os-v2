/**
 * Meta (Facebook) pixel for the free-trial page (/join) only, so ads can be
 * optimised for real trial requests. It must never be loaded on clinic,
 * patient or staff pages, and no form value is ever passed to it.
 */
export const META_PIXEL_ID = '1835309914431643'

const SCRIPT_URL = 'https://connect.facebook.net/en_US/fbevents.js'

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void
  queue: unknown[][]
  push: unknown
  loaded: boolean
  version: string
  disablePushState: boolean
}
type PixelWindow = Window & { fbq?: Fbq; _fbq?: Fbq }

/** Real visits only: local runs and preview addresses must not reach the ad account. */
export function isMetaPixelHost(hostname: string): boolean {
  return /^(www\.)?yalla-clinic\.com$/i.test(hostname)
}

/** Loads the pixel once and records the page view. */
export function startMetaPixel(): void {
  if (typeof window === 'undefined' || !isMetaPixelHost(window.location.hostname)) return
  const w = window as PixelWindow
  if (!w.fbq) {
    const fbq = ((...args: unknown[]) => {
      if (fbq.callMethod) fbq.callMethod(...args)
      else fbq.queue.push(args)
    }) as Fbq
    fbq.queue = []
    fbq.push = fbq
    fbq.loaded = true
    fbq.version = '2.0'
    // Moving on to another page of the site must not be reported.
    fbq.disablePushState = true
    w.fbq = fbq
    w._fbq = fbq
    const script = document.createElement('script')
    script.async = true
    script.src = SCRIPT_URL
    document.head.appendChild(script)
    // Stops Meta from reading button texts and page contents by itself.
    fbq('set', 'autoConfig', false, META_PIXEL_ID)
    fbq('init', META_PIXEL_ID)
  }
  w.fbq('track', 'PageView')
}

/** One trial request was saved. The request number only stops double counting. */
export function trackTrialLead(requestNumber?: string): void {
  if (typeof window === 'undefined') return
  const { fbq } = window as PixelWindow
  if (!fbq) return
  if (requestNumber) fbq('track', 'Lead', {}, { eventID: `trial-${requestNumber}` })
  else fbq('track', 'Lead')
}
