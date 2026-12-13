'use client'

import { useEffect } from 'react'
import { toast } from 'sonner'

const CURRENT = process.env.NEXT_PUBLIC_APP_VERSION || ''
const CHECK_EVERY_MS = 10 * 60 * 1000
// Staff work screens hold unsaved input (prescriptions, bookings, lab results):
// never reload them on our own, ask instead.
const STAFF_PATH = /(^|\/)(admin|lab|owner)(\/|$)/

function isBusy(): boolean {
  const el = document.activeElement as HTMLElement | null
  if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return true
  return !!document.querySelector('[role="dialog"],[role="alertdialog"]')
}

/**
 * A tab opened before a deploy keeps running the old JavaScript and CSS, so it
 * keeps painting the previous design until the user reloads. deploymentId in
 * next.config makes Next hard-reload on the next navigation; this guard also
 * covers tabs that just sit open (or come back from the back/forward cache).
 */
export function AppVersionGuard() {
  useEffect(() => {
    if (!CURRENT || process.env.NODE_ENV !== 'production') return
    let notified = false
    let checking = false

    const check = async () => {
      if (checking || notified || document.visibilityState !== 'visible') return
      checking = true
      try {
        const res = await fetch('/api/version', { cache: 'no-store' })
        if (!res.ok) return
        const { version } = (await res.json()) as { version?: string }
        if (!version || version === CURRENT || version === 'dev') return
        if (!STAFF_PATH.test(window.location.pathname) && !isBusy()) {
          window.location.reload()
          return
        }
        notified = true
        const en = document.documentElement.lang === 'en'
        toast(en ? 'A new version of Yalla Clinic is available' : 'فيه نسخة أحدث من يلا كلينك', {
          id: 'yc-new-version',
          description: en ? 'Save your work, then refresh to get the latest design and fixes.' : 'احفظ شغلك وبعدين حدّث الصفحة عشان يظهر آخر تصميم وتحديثات.',
          duration: Infinity,
          action: { label: en ? 'Refresh' : 'تحديث', onClick: () => window.location.reload() },
        })
      } catch {
        // offline or blocked: try again on the next trigger
      } finally {
        checking = false
      }
    }

    const onVisible = () => { if (document.visibilityState === 'visible') void check() }
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) void check() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('focus', onVisible)
    const timer = window.setInterval(check, CHECK_EVERY_MS)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('focus', onVisible)
      window.clearInterval(timer)
    }
  }, [])

  return null
}
