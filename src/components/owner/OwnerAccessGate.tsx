'use client'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import {
  signInWithEmailAndPassword,
  signOut,
  setPersistence,
  browserSessionPersistence,
} from 'firebase/auth'
import { auth } from '@/lib/firebase'
import { OWNER_EMAIL } from '@/lib/owner-session'
import { ShieldCheck, LoaderCircle, LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PasswordInput } from '@/components/ui/password-input'
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage } from '@/lib/utils'
export function OwnerAccessGate({ children }: { children: ReactNode }) {
  const { isRtl } = useLanguage()
  const [state, setState] = useState<'loading' | 'login' | 'ready'>('loading')
  const [email, setEmail] = useState(OWNER_EMAIL),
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
  if (state === 'loading')
    return (
      <div className="min-h-96 grid place-items-center" role="status">
        <LoaderCircle className="animate-spin text-primary" />
        <span>
          {isRtl ? 'جارٍ التحقق من حساب المالك…' : 'Checking owner session…'}
        </span>
      </div>
    )
  if (state === 'ready')
    return (
      <>
        <div className="flex justify-end mb-5">
          <Button variant="outline" disabled={busy} onClick={logout}>
            <LogOut />
            {isRtl ? 'تسجيل الخروج' : 'Sign out'}
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {children}
      </>
    )
  return (
    <div className="max-w-md mx-auto my-12 rounded-3xl border border-border bg-card p-8 shadow-xl">
      <ShieldCheck className="size-10 text-primary mb-5" />
      <h1 className="text-2xl font-black">
        {isRtl ? 'دخول مالك المنصة' : 'Platform owner login'}
      </h1>
      <p className="text-muted-foreground text-sm mt-2 mb-7">
        {isRtl
          ? 'استخدم حساب المالك لإدارة العيادات والواجهة الرئيسية.'
          : 'Use the owner account to manage clinics and the landing page.'}
      </p>
      <form onSubmit={login} className="space-y-5">
        <label className="grid gap-2 text-sm font-bold">
          {isRtl ? 'البريد الإلكتروني' : 'Email'} *
          <input
            name="email"
            type="email"
            dir="ltr"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-12 rounded-xl border border-border bg-background px-4"
          />
        </label>
        <label className="grid gap-2 text-sm font-bold">
          {isRtl ? 'كلمة المرور' : 'Password'} *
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
          <p role="alert" className="text-sm text-destructive leading-7">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy} className="w-full h-12">
          {busy ? <LoaderCircle className="animate-spin" /> : <ShieldCheck />}
          {isRtl ? 'تسجيل الدخول' : 'Sign in'}
        </Button>
      </form>
    </div>
  )
}
