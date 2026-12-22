'use client'
import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import {
  signInWithEmailAndPassword,
  signOut,
  setPersistence,
  browserSessionPersistence,
} from 'firebase/auth'
import { auth } from '@/lib/firebase'
import { OWNER_EMAIL } from '@/lib/owner-session'
import { ShieldCheck, LoaderCircle, ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { ClinicLoading } from '@/components/clinic/ClinicLoading'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { Button } from '@/components/ui/button'
import { PasswordInput } from '@/components/ui/password-input'
import { CONTENT_ACCESS_EVENT } from '@/lib/useContentTranslations'
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage } from '@/lib/utils'
type OwnerSession = { logout: () => Promise<void>; busy: boolean; error: string }
const OwnerSessionContext = createContext<OwnerSession | null>(null)
/** Sign-out and session state for screens inside the owner gate (sidebar footer). */
export function useOwnerSession() {
  return useContext(OwnerSessionContext)
}

export function OwnerAccessGate({ children }: { children: ReactNode }) {
  const { isRtl } = useLanguage()
  const [state, setState] = useState<'loading' | 'login' | 'ready'>('loading')
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function exchangeFirebaseToken(idToken: string) {
    const response = await fetch('/api/auth/owner-login', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    })
    const text = await response.text()
    let data: any
    try {
      data = JSON.parse(text)
    } catch {
      throw Error(response.status === 503 || response.status === 504 || response.status === 502
        ? (isRtl ? 'الخدمة غير متاحة مؤقتاً أو استنفذ الخادم وقت المعالجة. يرجى إعادة المحاولة.' : 'The service is temporarily unavailable or the server timed out. Please try again.')
        : (isRtl ? `استجابة غير متوقعة من الخادم (${response.status}).` : `Unexpected server response (${response.status}).`))
    }
    if (!response.ok)
      throw Error((serverMessage(data.error, isRtl) || (isRtl ? 'تعذر تسجيل الدخول.' : 'Could not sign in.')) + (data.code ? ` [${data.code}]` : ''))
    return data
  }

  useEffect(() => {
    let cancelled = false
    async function restore() {
      try {
        await auth.authStateReady()
        const user = auth.currentUser
        if (!user || user.email?.toLowerCase() !== OWNER_EMAIL) {
          if (!cancelled) setState('login')
          return
        }
        await exchangeFirebaseToken(await user.getIdToken(true))
        if (!cancelled) setState('ready')
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : (isRtl ? 'تعذر التحقق من جلسة المالك.' : 'Could not verify the owner session.'))
          setState('login')
        }
      }
    }
    void restore()
    return () => { cancelled = true }
  }, [])

  async function login(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    let firebaseSignedIn = false
    try {
      await setPersistence(auth, browserSessionPersistence)
      const credential = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password)
      firebaseSignedIn = true
      await exchangeFirebaseToken(await credential.user.getIdToken(true))
      setPassword('')
      setState('ready')
    } catch (e) {
      if (firebaseSignedIn) await signOut(auth).catch(() => undefined)
      setError(e instanceof Error ? e.message : (isRtl ? 'تعذر تسجيل الدخول.' : 'Could not sign in.'))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (state !== 'ready') return
    window.dispatchEvent(new Event(CONTENT_ACCESS_EVENT))
    // Renew the short-lived server cookie using the existing Firebase session.
    const renewal = setInterval(async () => {
      try {
        const user = auth.currentUser
        if (!user || user.email?.toLowerCase() !== OWNER_EMAIL)
          throw Error((isRtl ? 'انتهت جلسة المالك. سجّل الدخول مرة أخرى.' : 'The owner session ended. Please sign in again.'))
        await exchangeFirebaseToken(await user.getIdToken(true))
      } catch {
        setState('login')
        setError((isRtl ? 'انتهت صلاحية جلسة المالك. سجّل الدخول مرة أخرى.' : 'The owner session expired. Please sign in again.'))
      }
    }, 45 * 60 * 1000)
    return () => clearInterval(renewal)
  }, [state])

  async function logout() {
    setBusy(true)
    try {
      const response = await fetch('/api/auth/owner-session', {
        method: 'DELETE',
        credentials: 'same-origin',
      })
      if (!response.ok) throw Error((isRtl ? 'تعذر إنهاء الجلسة. حاول مرة أخرى.' : 'Could not end the session. Please try again.'))
      await signOut(auth)
      setState('login')
      setPassword('')
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : (isRtl ? 'تعذر تسجيل الخروج.' : 'Could not sign out.'))
    } finally {
      setBusy(false)
    }
  }
  // The whole owner panel (sidebar included) stays hidden until the session is
  // confirmed, so visitors never see the dashboard frame behind the login form.
  if (state === 'loading')
    return <ClinicLoading fullScreen size="lg" label={isRtl ? 'جاري التحقق من صلاحية الوصول...' : 'Checking access...'} />
  if (state === 'ready')
    return (
      <OwnerSessionContext.Provider value={{ logout, busy, error }}>
        {children}
      </OwnerSessionContext.Provider>
    )
  return (
    <div className="min-h-dvh bg-[#F4FAFF] dark:bg-background flex flex-col items-center justify-center p-4 sm:p-6 font-sans" dir={isRtl ? 'rtl' : 'ltr'}>
      <div className="mb-4 flex w-full max-w-4xl items-center justify-between">
        <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4 rtl:rotate-180" />
          {isRtl ? 'الموقع الرئيسي' : 'Main website'}
        </Link>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <LanguageToggle />
        </div>
      </div>
      <div className="motion-enter grid w-full max-w-4xl overflow-hidden rounded-3xl border border-slate-200/80 bg-card shadow-[0_30px_80px_-30px_rgba(6,26,56,0.45)] dark:border-white/10 lg:grid-cols-12">
        <aside className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-b from-[#0B1E45] to-[#06132E] p-8 text-white lg:col-span-5 lg:flex">
          <div className="pointer-events-none absolute -top-20 -start-16 size-72 rounded-full bg-[#087CF4]/35 blur-3xl" />
          <div className="relative"><ClinicLogo size="md" variant="dark" /></div>
          <div className="relative space-y-3">
            <span className="grid size-14 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/15">
              <ShieldCheck className="size-7 text-[#02CFF3]" />
            </span>
            <h2 className="text-2xl font-black leading-tight">{isRtl ? 'لوحة إدارة المنصة' : 'Platform control panel'}</h2>
            <p className="text-sm leading-7 text-white/65">
              {isRtl ? 'العيادات، الاشتراكات، الواجهة الرئيسية وواتساب من مكان واحد.' : 'Clinics, subscriptions, the landing page and WhatsApp in one place.'}
            </p>
          </div>
          <p className="relative text-[0.6875rem] font-semibold text-white/45">{isRtl ? 'دخول مؤمّن للمالك فقط' : 'Secure owner-only access'}</p>
        </aside>
        <div className="p-6 sm:p-10 lg:col-span-7">
          <div className="mb-6 flex justify-center lg:hidden"><ClinicLogo size="md" /></div>
          <h1 className="text-2xl font-black text-foreground sm:text-3xl">{isRtl ? 'دخول مالك المنصة' : 'Platform owner sign-in'}</h1>
          <p className="mt-2 mb-7 text-sm text-muted-foreground">
            {isRtl ? 'سجّل بحساب المالك عشان تدير العيادات والواجهة الرئيسية.' : 'Sign in with the owner account to manage clinics and the landing page.'}
          </p>
          <form onSubmit={login} className="space-y-5">
            <label className="grid gap-2 text-xs font-bold text-muted-foreground">
              {isRtl ? 'البريد الإلكتروني' : 'Email'}
              <input
                name="email"
                type="email"
                dir="ltr"
                autoComplete="username"
                required
                placeholder="owner@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-12 rounded-xl border border-border bg-background px-4 text-sm text-foreground outline-none focus:border-[#087CF4] focus:ring-4 focus:ring-[#087CF4]/15"
              />
            </label>
            <label className="grid gap-2 text-xs font-bold text-muted-foreground">
              {isRtl ? 'كلمة المرور' : 'Password'}
              <PasswordInput
                name="password"
                dir="ltr"
                autoComplete="current-password"
                required
                maxLength={256}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-12 rounded-xl border border-border bg-background px-4"
              />
            </label>
            {error && (
              <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm leading-7 text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" disabled={busy} className="motion-press h-12 w-full rounded-xl bg-[#087CF4] text-sm font-black text-white hover:bg-[#0769D1]">
              {busy ? <LoaderCircle className="animate-spin" /> : <ShieldCheck />}
              {isRtl ? 'تسجيل الدخول' : 'Sign in'}
            </Button>
          </form>
        </div>
      </div>
    </div>
  )
}
