'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Loader2, RefreshCw, ShieldAlert, X } from 'lucide-react'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import { Button } from '@/components/ui/button'
import { referralCopy } from '@/lib/copy/referrals'
import { formatEgyptianMobileLocal } from '@/lib/referrals/phone'
import { OwnerReferralSettings } from './OwnerReferralSettings'

interface Row {
  token: string; inviterName: string; inviteeName: string; inviteePhone: string; status: string
  createdAt: string; flagged: boolean; reviewStatus: 'pending' | 'approved' | 'rejected' | null
  flagReasons: string[]; inviteeClinicName: string
}
interface Report { sent: number; openRate: number; trialRate: number; paidRate: number; confirmed: number; rewardsApplied: number; pendingReview: number }

const STATUSES = ['sent', 'opened', 'stale', 'trial', 'confirmed', 'expired', 'revoked'] as const

async function call<T = any>(init?: RequestInit): Promise<T> {
  const res = await fetch('/api/owner/referrals', { ...init, credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json' } })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json?.success) throw new Error(typeof json?.error === 'string' ? json.error : `HTTP_${res.status}`)
  return json as T
}

/** Owner tab "دعوات الزمالة": invites with filters + flagged review, report, settings. */
export function OwnerReferralsAdmin() {
  const { language, dir } = useLanguage()
  const copy = referralCopy(language)
  const t = copy.ownerAdmin
  const [tab, setTab] = useState<'invites' | 'report' | 'settings'>('invites')
  const [rows, setRows] = useState<Row[]>([])
  const [report, setReport] = useState<Report | null>(null)
  const [filter, setFilter] = useState<string>('all')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const out = await call<{ list: Row[]; report: Report }>()
      setRows(out.list)
      setReport(out.report)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : copy.ownerSettings.loadError)
    } finally {
      setLoading(false)
    }
  }, [copy.ownerSettings.loadError])

  useEffect(() => { if (tab !== 'settings') load() }, [tab, load])

  const filtered = useMemo(() => rows.filter((r) =>
    filter === 'all' ? true : filter === 'review' ? r.flagged && r.reviewStatus === 'pending' : r.status === filter), [rows, filter])

  const review = async (token: string, approve: boolean) => {
    setBusy(token)
    try {
      await call({ method: 'POST', body: JSON.stringify({ action: 'review', token, approve }) })
      toast.success(t.reviewDone)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : copy.ownerSettings.loadError)
    } finally {
      setBusy('')
    }
  }

  const sweep = async () => {
    setBusy('sweep')
    try {
      await call({ method: 'POST', body: JSON.stringify({ action: 'sweep' }) })
      toast.success(t.sweepDone)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : copy.ownerSettings.loadError)
    } finally {
      setBusy('')
    }
  }

  const fmt = (iso: string) => {
    try { return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo' }).format(new Date(iso)) } catch { return iso }
  }

  return (
    <div className="motion-enter space-y-4" dir={dir} data-owner-referrals="">
      <div role="tablist" aria-label={copy.ownerSettings.title} className="inline-flex rounded-xl border border-border bg-card p-1">
        {(['invites', 'report', 'settings'] as const).map((id) => (
          <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => setTab(id)}
            className={`h-9 rounded-lg px-4 text-xs font-black transition-colors ${tab === id ? 'bg-[#087CF4] text-white' : 'text-muted-foreground hover:text-foreground'}`}>
            {t.tabs[id]}
            {id === 'invites' && report?.pendingReview ? <span className="ms-1.5 rounded-full bg-amber-500 px-1.5 text-[0.625rem] text-white">{report.pendingReview}</span> : null}
          </button>
        ))}
      </div>

      {tab === 'settings' && <OwnerReferralSettings />}

      {tab === 'report' && (
        loading || !report ? <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden /></div> : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                [t.report.sent, String(report.sent)],
                [t.report.openRate, `${report.openRate}%`],
                [t.report.trialRate, `${report.trialRate}%`],
                [t.report.paidRate, `${report.paidRate}%`],
                [t.report.confirmed, String(report.confirmed)],
                [t.report.rewards, String(report.rewardsApplied)],
                [t.report.pending, String(report.pendingReview)],
              ].map(([label, value]) => (
                <div key={label} className="yalla-card rounded-2xl border border-border/70 bg-card p-4">
                  <span className="block text-[0.6875rem] font-bold text-muted-foreground">{label}</span>
                  <span className="text-2xl font-black tabular-nums text-foreground">{value}</span>
                </div>
              ))}
            </div>
            <Button variant="outline" className="rounded-xl text-xs font-bold" disabled={busy !== ''} onClick={sweep}>
              {busy === 'sweep' ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="me-1.5 h-4 w-4" aria-hidden />}
              {t.runSweep}
            </Button>
          </div>
        )
      )}

      {tab === 'invites' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t.columns.status}
              className="h-10 rounded-xl border border-input bg-background px-3 text-sm">
              <option value="all">{t.filterAll}</option>
              <option value="review">{t.filterReview}</option>
              {STATUSES.map((s) => <option key={s} value={s}>{copy.referrals.status[s]}</option>)}
            </select>
            <Button variant="outline" onClick={load} className="h-10 rounded-xl" aria-label={t.runSweep}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
            </Button>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-border/70 bg-card">
            <table className="w-full min-w-[760px] text-start text-xs">
              <thead className="bg-muted/40 text-[0.6875rem] font-black text-muted-foreground">
                <tr>
                  {[t.columns.inviter, t.columns.invitee, t.columns.status, t.columns.created, t.columns.review].map((h) => (
                    <th key={h} className="px-3 py-2.5 text-start">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={5} className="py-10 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" aria-hidden /></td></tr>
                ) : filtered.length === 0 ? (
                  <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">{t.empty}</td></tr>
                ) : filtered.map((r) => (
                  <tr key={r.token} className="border-t border-border/60">
                    <td className="px-3 py-2.5 font-bold text-foreground">{r.inviterName}</td>
                    <td className="px-3 py-2.5">
                      <span className="block font-bold text-foreground">{r.inviteeName}{r.inviteeClinicName ? ` · ${r.inviteeClinicName}` : ''}</span>
                      <span className="block text-muted-foreground tabular-nums" dir="ltr">{formatEgyptianMobileLocal(r.inviteePhone)}</span>
                    </td>
                    <td className="px-3 py-2.5 font-bold">{copy.referrals.status[r.status] || r.status}</td>
                    <td className="px-3 py-2.5 text-muted-foreground">{fmt(r.createdAt)}</td>
                    <td className="px-3 py-2.5">
                      {!r.flagged ? <span className="text-muted-foreground">—</span>
                        : r.reviewStatus === 'pending' ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[0.625rem] font-black text-amber-800">
                              <ShieldAlert className="h-3 w-3" aria-hidden />{r.flagReasons.map((x) => t.flagReasons[x] || x).join('، ')}
                            </span>
                            <Button size="sm" className="h-7 rounded-lg bg-emerald-600 px-2 text-[0.6875rem] text-white hover:bg-emerald-700" disabled={busy !== ''} onClick={() => review(r.token, true)}>
                              <Check className="me-1 h-3 w-3" aria-hidden />{t.approve}
                            </Button>
                            <Button size="sm" variant="outline" className="h-7 rounded-lg px-2 text-[0.6875rem] text-rose-700" disabled={busy !== ''} onClick={() => review(r.token, false)}>
                              <X className="me-1 h-3 w-3" aria-hidden />{t.reject}
                            </Button>
                          </div>
                        ) : <span className={`font-bold ${r.reviewStatus === 'approved' ? 'text-emerald-700' : 'text-rose-700'}`}>{r.reviewStatus === 'approved' ? t.approved : t.rejected}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
