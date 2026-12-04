'use client'

import React, { useEffect, useState } from 'react'
import { FlaskConical, FileText, ExternalLink, Clock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { LAB_STATUS_LABELS, type LabOrder, type LabResultRecord } from '@/lib/clinic-erp'

export function PatientLabResultsSection({
  slug,
  patientPhone,
  patientName,
}: {
  slug: string
  patientPhone: string
  patientName?: string
}) {
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [results, setResults] = useState<LabResultRecord[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab?historyOnly=1`, {
          cache: 'no-store',
          credentials: 'same-origin',
        })
        if (!res.ok) {
          setLoading(false)
          return
        }
        const data = await res.json().catch(() => ({}))
        if (cancelled) return
        const normPhone = String(patientPhone || '').replace(/\D/g, '').slice(-9)
        const matchingOrders = (data.orders || []).filter((o: LabOrder) => {
          const oPhone = String(o.patientPhone || '').replace(/\D/g, '').slice(-9)
          if (normPhone && oPhone && normPhone === oPhone) return true
          if (patientName && o.patientName && o.patientName.trim() === patientName.trim()) return true
          return false
        })
        setOrders(matchingOrders)
        setResults(data.results || [])
      } catch {} finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [slug, patientPhone, patientName])

  if (!loading && orders.length === 0) {
    return null
  }

  return (
    <div className="yalla-card p-5 border border-border space-y-3" dir="rtl">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="text-sm font-black text-foreground flex items-center gap-2">
          <FlaskConical className="w-5 h-5 text-teal-600" />
          <span>التحاليل ونتائج المعمل</span>
        </h3>
        <Badge variant="outline" className="text-[11px] font-mono">
          {orders.length} طلب
        </Badge>
      </div>

      {loading ? (
        <p className="text-xs text-muted-foreground">جاري تحميل سجل التحاليل...</p>
      ) : (
        <div className="space-y-2.5">
          {orders.map((ord) => {
            const resObj = results.find((r) => r.orderId === ord.id)
            return (
              <div key={ord.id} className="rounded-xl border border-border p-3.5 bg-muted/20 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-black text-foreground">
                      {(ord.tests || []).map((t) => t.testName).join('، ')}
                    </span>
                    <div className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-2">
                      <span>{ord.orderNumber}</span>
                      <span>•</span>
                      <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {ord.orderDate}</span>
                      <span>•</span>
                      <span>الفرع: {ord.branchName || 'الرئيسي'}</span>
                      <span>•</span>
                      <span>الطلب بواسطة: {ord.requestedBy}</span>
                    </div>
                  </div>
                  <Badge className="bg-teal-500/15 text-teal-800 dark:text-teal-300 border-teal-500/30">
                    {LAB_STATUS_LABELS[ord.status] || ord.status}
                  </Badge>
                </div>

                {resObj && (
                  <div className="rounded-lg bg-background border border-border p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700">
                      <span>✓ النتيجة المعتمدة ({resObj.approvedBy || 'المعمل'})</span>
                      <span>{new Date(resObj.issuedAt).toLocaleDateString('ar-EG')}</span>
                    </div>
                    {resObj.rows?.length > 0 && (
                      <div className="grid sm:grid-cols-2 gap-1.5 text-[11px]">
                        {resObj.rows.map((r, idx) => (
                          <div key={idx} className="flex items-center justify-between bg-muted/40 rounded px-2 py-1">
                            <span className="font-bold">{r.parameter}</span>
                            <span className="font-mono">{r.value} {r.unit} {r.referenceRange ? `(${r.referenceRange})` : ''}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {resObj.pdfUrl && (
                      <a
                        href={resObj.pdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-primary font-bold hover:underline"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>عرض ملف النتيجة PDF</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
