'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Eye, FileText, Printer } from 'lucide-react'
import { A4LabReport, type A4LabReportProps } from '@/components/clinic/lab/A4LabReport'
import { LabCard, LabEmpty, LabTabs, labButton, useLabText } from '@/components/clinic/lab/LabKit'
import { labSheetUrl, normalizeLabSettings, type LabReportDesign } from '@/lib/lab-settings'

/** Paper scaled to the width it is given, so the preview never needs sideways scrolling. */
export function LabReportSheet({ report, maxHeight = '44rem' }: { report: A4LabReportProps; maxHeight?: string }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const pageSize = report.design?.pageSize || normalizeLabSettings(report.clinic?.labSettings).report.pageSize
  const paperPx = ((pageSize === 'a5' ? 148 : 210) / 25.4) * 96

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div className="overflow-y-auto overflow-x-hidden rounded-2xl border border-border bg-secondary/50 p-2" style={{ maxHeight }}>
      <div ref={boxRef}>
        {width > 0 && (
          <div style={{ zoom: Math.min(1, width / paperPx), width: paperPx }} className="mx-auto">
            <A4LabReport {...report} />
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Report preview beside the result editor, and the sheet that is printed.
 * The design is the one the owner saved; the switches here only change what
 * is printed now and reset when the page is opened again.
 */
export function LabReportPanel({ report, emptyText }: { report: A4LabReportProps | null; emptyText: string }) {
  const { L } = useLabText()
  const [changes, setChanges] = useState<Partial<LabReportDesign>>({})
  const clinic = report?.clinic
  const saved = useMemo(() => normalizeLabSettings(clinic?.labSettings).report, [clinic?.labSettings])
  const design = { ...saved, ...changes }
  const set = (patch: Partial<LabReportDesign>) => setChanges((prev) => ({ ...prev, ...patch }))
  const hasSheet = Boolean(labSheetUrl(clinic, design))
  const toggles: { key: 'showHeader' | 'showFooter' | 'showCode' | 'showFlags' | 'showImages' | 'showSignature' | 'showPrevious' | 'showVerify'; label: string; show: boolean }[] = [
    { key: 'showHeader', label: L('الهيدر', 'Header'), show: design.mode === 'standard' },
    { key: 'showFooter', label: L('الفوتر', 'Footer'), show: design.mode === 'standard' },
    { key: 'showCode', label: L('كود المريض', 'Patient code'), show: true },
    { key: 'showFlags', label: L('التقييم', 'Flags'), show: report?.reportType === 'lab' },
    { key: 'showImages', label: L('الصور', 'Images'), show: report?.reportType === 'radiology' },
    { key: 'showPrevious', label: L('النتيجة السابقة', 'Previous result'), show: Object.keys(report?.previous || {}).length > 0 },
    { key: 'showSignature', label: L('التوقيع', 'Signature'), show: true },
    { key: 'showVerify', label: L('كود التأكد', 'Check code'), show: design.showSignature && Boolean(report?.checkToken) },
  ]

  return (
    <>
      <LabCard
        className="print:hidden xl:sticky xl:top-0"
        icon={Eye}
        title={L('شكل التقرير', 'Report preview')}
        action={report && <button type="button" onClick={() => window.print()} className={labButton.outline}><Printer className="h-4 w-4" />{L('طباعة', 'Print')}</button>}
      >
        {!report ? <LabEmpty icon={FileText} title={emptyText} /> : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <LabTabs
                label={L('الورق', 'Paper')}
                value={design.mode}
                onChange={(mode) => set({ mode })}
                options={[
                  { id: 'standard', label: L('تصميم المعمل', 'Lab design') },
                  ...(hasSheet ? [{ id: 'custom' as const, label: L('التصميم الخاص', 'Custom sheet') }] : []),
                  { id: 'letterhead', label: L('ورق مطبوع', 'Letterhead') },
                ]}
              />
              <LabTabs label={L('المقاس', 'Size')} value={design.pageSize} onChange={(pageSize) => set({ pageSize })} options={[{ id: 'a4', label: 'A4' }, { id: 'a5', label: 'A5' }]} />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {toggles.filter((t) => t.show).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={design[t.key]}
                  onClick={() => set({ [t.key]: !design[t.key] })}
                  className={`min-h-9 cursor-pointer rounded-xl border px-3 text-xs font-bold transition-colors ${design[t.key] ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border text-muted-foreground line-through hover:bg-secondary/60'}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <LabReportSheet report={{ ...report, design }} />
          </div>
        )}
      </LabCard>

      {/* Printed from the body, so no hidden or scrolling parent of the page can blank or clip it. */}
      {report && createPortal(
        <div data-lab-print className="hidden print:block">
          <style>{'@media print { body > *:not([data-lab-print]) { display: none !important; } }'}</style>
          <A4LabReport {...report} design={design} />
        </div>,
        document.body,
      )}
    </>
  )
}
