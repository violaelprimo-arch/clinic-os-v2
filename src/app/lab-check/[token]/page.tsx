import type { Metadata } from 'next'
import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { readDocument } from '@/lib/server/firebase-rest'
import { parseLabCheckToken, verifyLabCheckToken } from '@/lib/server/lab-report-check'
import { labDisplayName, normalizeLabSettings } from '@/lib/lab-settings'
import type { LabOrder, LabResultRecord } from '@/lib/clinic-erp'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'التأكد من تقرير المعمل | Lab report check',
  robots: { index: false, follow: false },
  // The address carries the report's code: never pass it on to another site.
  referrer: 'no-referrer',
}

/** First name in full, the rest as initials: enough to match the paper. */
const maskName = (name: string) => {
  const [first, ...rest] = name.trim().split(/\s+/)
  return [first, ...rest.map((p) => `${p.slice(0, 1)}.`)].join(' ')
}

type Check = 'invalid' | 'unavailable' | { result: LabResultRecord; order: LabOrder; clinic: Record<string, any> }

async function loadReport(token: string): Promise<Check> {
  const parsed = parseLabCheckToken(token)
  if (!parsed) return 'invalid'
  try {
    const result = (await readDocument(`clinic_lab_results/${parsed.resultId}`)) as LabResultRecord | null
    if (!result?.clinicId || !(await verifyLabCheckToken(result.clinicId, parsed.resultId, parsed.signature))) return 'invalid'
    if (!result.approvedAt) return 'invalid'
    const [order, clinic] = await Promise.all([
      readDocument(`clinic_lab_orders/${result.orderId}`) as Promise<LabOrder | null>,
      readDocument(`clinics/${result.clinicId}`),
    ])
    if (!order || order.clinicId !== result.clinicId || order.status === 'cancelled' || !clinic || clinic.isDeleted === true) return 'invalid'
    return { result, order, clinic }
  } catch (err) {
    console.error('[lab-check]', err instanceof Error ? err.message : 'UNKNOWN')
    return 'unavailable'
  }
}

/** Opened from the QR on a printed report: shows the result as saved in the system. */
export default async function LabCheckPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const check = await loadReport(token)
  const failed = typeof check === 'string'

  return (
    <main dir="rtl" className="min-h-screen bg-background px-4 py-8 text-foreground sm:py-14">
      <div className="mx-auto max-w-xl overflow-hidden rounded-[28px] border border-border bg-card shadow-xl">
        <header className={`flex items-center gap-4 p-6 text-white ${failed ? 'bg-[#7f1d1d]' : 'bg-gradient-to-b from-[#0B1E45] to-[#071530]'}`}>
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/10">
            {failed ? <ShieldAlert className="h-8 w-8" /> : <ShieldCheck className="h-8 w-8 text-emerald-300" />}
          </span>
          <div>
            <h1 className="text-xl font-black">
              {check === 'unavailable' ? 'مقدرناش نتأكد دلوقتي' : failed ? 'التقرير ده مش متسجل عندنا' : 'التقرير ده صادر من المعمل'}
            </h1>
            <p className="mt-1 text-sm font-semibold text-white/80" dir="ltr">
              {check === 'unavailable' ? 'We could not check it right now' : failed ? 'This report is not in our records' : 'Issued by this lab'}
            </p>
          </div>
        </header>

        {failed ? (
          <div className="space-y-2 p-6 text-sm leading-relaxed">
            <p className="font-bold">{check === 'unavailable' ? 'افتح الكود تاني بعد دقيقة.' : 'ممكن النتيجة اتلغت أو بتتراجع، أو الكود اتغير. اتصل بالمعمل قبل ما تعتمد على الورقة.'}</p>
            <p className="text-muted-foreground" dir="ltr">{check === 'unavailable' ? 'Scan the code again in a minute.' : 'The result may be under review or the code was changed. Call the lab before relying on this paper.'}</p>
          </div>
        ) : (
          <div className="space-y-5 p-6">
            <div>
              <p className="text-lg font-black">{labDisplayName(check.clinic)}</p>
              <p className="text-sm text-muted-foreground"><bdi dir="ltr">{normalizeLabSettings(check.clinic.labSettings).phone || check.clinic.clinicPhone || ''}</bdi></p>
            </div>
            <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-secondary/50 p-4 text-sm">
              {[
                ['المريض | Patient', maskName(String(check.order.patientName || ''))],
                ['رقم الطلب | Order', check.order.orderNumber],
                ['التاريخ | Date', check.order.orderDate],
                ['الاعتماد | Approved', new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(check.result.approvedAt))],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-0.5 break-words font-black"><bdi>{value}</bdi></dd>
                </div>
              ))}
            </dl>
            <p className="text-sm font-bold">{(check.order.tests || []).map((t) => t.testName).join('، ')}</p>

            {check.result.resultType === 'radiology' ? (
              <div className="space-y-3 text-sm leading-relaxed" dir="auto">
                <p className="whitespace-pre-wrap">{check.result.radiologyFindings}</p>
                <p className="whitespace-pre-wrap font-black">{check.result.radiologyImpression}</p>
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="pb-2 text-start font-bold">التحليل | Test</th>
                    <th className="pb-2 text-end font-bold">النتيجة | Result</th>
                  </tr>
                </thead>
                <tbody>
                  {(check.result.rows || []).filter((r) => String(r.value ?? '').trim()).map((r, i) => (
                    <tr key={i} className="border-b border-border/60 last:border-0">
                      <td className="py-2.5 pe-3 font-bold"><bdi>{r.parameter}</bdi></td>
                      <td className="py-2.5 text-end font-black tabular-nums"><bdi dir="ltr">{r.value} <span className="text-xs font-semibold text-muted-foreground">{r.unit}</span></bdi></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm font-bold leading-relaxed text-amber-900 dark:text-amber-200">
              <p>قارن الأرقام دي بالورقة. لو فيه اختلاف، اعتمد على اللي هنا واتصل بالمعمل.</p>
              <p className="mt-1 font-semibold" dir="ltr">Compare these values with the paper. If they differ, call the lab.</p>
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
