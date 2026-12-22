'use client'

import React from 'react'
import QRCode from 'qrcode'
import { MapPin, Phone, ShieldCheck } from 'lucide-react'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { BarcodeSvg } from '@/components/clinic/lab/BarcodeSvg'
import { formatPrescriptionDoctorName, prescriptionClinicDetails } from '@/lib/prescription-clinic'
import { safeImageUrl } from '@/lib/mapsHelper'
import type { LabResultRow, RadiologyAttachment } from '@/lib/clinic-erp'
import { labParameterKey, type PreviousLabValue } from '@/lib/lab-insights'
import {
  labSheetUrl, normalizeLabSettings, paginateReport, splitReportText, type LabReportDesign,
} from '@/lib/lab-settings'

export interface A4LabReportProps {
  clinic: any
  reportType: 'lab' | 'radiology'
  patientName: string
  patientCode?: string
  age?: string | number
  gender?: string
  orderNumber?: string
  reportTitle?: string
  date: string
  approvedBy?: string
  rows?: LabResultRow[]
  radiologyModality?: string
  radiologyFindings?: string
  radiologyImpression?: string
  radiologyRecommendations?: string
  attachments?: RadiologyAttachment[]
  notes?: string
  /** The patient's last value for each parameter (see previousLabValues). */
  previous?: Record<string, PreviousLabValue>
  /** Signed code of an approved result; prints the verification QR. */
  checkToken?: string
  /** Changes on top of the design the owner saved for this clinic. */
  design?: Partial<LabReportDesign>
}

type Block =
  | { kind: 'row'; row: LabResultRow; index: number; height: number }
  | { kind: 'text'; section: string; title: string; text: string; strong?: boolean; ltr?: boolean; height: number }
  | { kind: 'images'; images: RadiologyAttachment[]; height: number }

const FLAGS = {
  critical: { ar: 'حرج !', en: 'Critical !', color: '#9f1239', bg: '#ffe4e6' },
  high: { ar: 'مرتفع ↑', en: 'High ↑', color: '#92400e', bg: '#fef3c7' },
  low: { ar: 'منخفض ↓', en: 'Low ↓', color: '#075985', bg: '#e0f2fe' },
  normal: { ar: 'طبيعي', en: 'Normal', color: '#065f46', bg: '#d1fae5' },
} as const

/** Drawn in one pass as an inline SVG, so a print right after saving never misses it. */
function ReportCheckQr({ value }: { value: string }) {
  const { size, path } = React.useMemo(() => {
    const { modules } = QRCode.create(value, { errorCorrectionLevel: 'M' })
    let out = ''
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) out += `M${x} ${y}h1v1h-1z`
    }
    return { size: modules.size, path: out }
  }, [value])
  return (
    <svg viewBox={`-1 -1 ${size + 2} ${size + 2}`} className="h-full w-full" shapeRendering="crispEdges" role="img" aria-label="QR">
      <path d={path} fill="#0f172a" />
    </svg>
  )
}

/**
 * The printed lab / radiology report. The look comes from the owner's lab
 * settings (`clinic.labSettings.report`). Long results continue on further
 * sheets, each one a full page with its own header and patient strip.
 */
export function A4LabReport(props: A4LabReportProps) {
  const {
    clinic, reportType, patientName, patientCode, age, gender, orderNumber, reportTitle, date, approvedBy,
    rows = [], radiologyModality, radiologyFindings, radiologyImpression, radiologyRecommendations,
    attachments = [], notes, previous = {}, checkToken, design,
  } = props
  const lab = normalizeLabSettings(clinic?.labSettings)
  const d: LabReportDesign = { ...lab.report, ...design }
  const en = d.language === 'en'
  const both = d.language === 'both'
  /** Arabic with its English name on bilingual reports. */
  const T = (ar: string, english: string) => (en ? english : both ? `${ar} (${english})` : ar)
  const L = (ar: string, english: string) => (en ? english : ar)

  const a5 = d.pageSize === 'a5'
  const sheetUrl = d.mode === 'custom' ? safeImageUrl(labSheetUrl(clinic, d)) : ''
  /** The paper already carries the header and footer. */
  const ownPaper = d.mode === 'letterhead' || Boolean(sheetUrl)
  const accent = d.accentColor || clinic?.primaryColor || '#087CF4'
  const second = d.accentColor || clinic?.secondaryColor || accent
  const dark = '#061A38'
  const minimal = d.style === 'minimal'
  const modern = d.style === 'modern'
  const tableHead = minimal ? '#ffffff' : modern ? `${accent}14` : dark
  const tableHeadText = minimal || modern ? dark : '#ffffff'

  const details = prescriptionClinicDetails(clinic)
  const doctorName = clinic?.doctorName ? formatPrescriptionDoctorName(clinic.doctorName, clinic?.doctorTitle || 'د.') : ''
  const name = lab.name || details.clinicName || clinic?.clinicName || L('المعمل', 'Laboratory')
  const logo = lab.logoUrl || clinic?.logoUrl
  const phone = lab.phone || details.clinicPhone
  const address = lab.address || details.clinicAddress
  const headerNote = d.headerNote || clinic?.reportHeaderNote || ''
  const footerNote = d.footerNote || clinic?.receiptFooterNote || ''
  const isRad = reportType === 'radiology'
  // The column only shows when there is something to compare with.
  const showPrevious = d.showPrevious && rows.some((r) => previous[labParameterKey(r.parameter)])
  const checkUrl = d.showVerify && checkToken ? `https://yalla-clinic.com/lab-check/${checkToken}` : ''

  // Page geometry in millimetres.
  const pageH = a5 ? 210 : 297
  const pageW = a5 ? 148 : 210
  const side = ownPaper ? d.sideSpace : a5 ? 8 : 12
  const top = ownPaper ? d.topSpace : modern && d.showHeader ? 0 : 9
  const bottom = ownPaper ? d.bottomSpace : 7
  const headerH = ownPaper || !d.showHeader ? 0 : a5 ? 27 : 34
  const footerH = ownPaper || !d.showFooter ? 0 : 11
  const patientH = a5 ? 24 : 26
  const signatureH = d.showSignature ? (d.signatureUrl || d.stampUrl ? 31 : 23) : 0
  const rowH = a5 ? 6.2 : 7.2
  const lineH = a5 ? 4.6 : 5.2
  const charsPerLine = Math.floor((pageW - side * 2 - 8) / (a5 ? 1.6 : 1.75))
  const capacity = Math.max(40, pageH - top - bottom - headerH - footerH - patientH - (isRad ? 14 : 10) - 6)

  const textBlocks = (section: string, title: string, value: string | undefined, extra: Partial<Extract<Block, { kind: 'text' }>> = {}): Block[] =>
    splitReportText(String(value || '')).map((text, i) => ({
      kind: 'text', section, title, text, ...extra,
      height: Math.max(1, Math.ceil(text.length / charsPerLine)) * lineH + (i === 0 ? 14 : 0),
    }))

  const blocks: Block[] = []
  if (isRad) {
    blocks.push(
      ...textBlocks('findings', T('المشاهدات التفصيلية', 'Findings'), radiologyFindings),
      ...textBlocks('impression', T('الخلاصة', 'Impression'), radiologyImpression, { strong: true }),
      ...textBlocks('recommendations', T('التوصيات والمتابعة', 'Recommendations'), radiologyRecommendations),
    )
  } else {
    rows.filter((r) => String(r.parameter || '').trim()).forEach((row, index) => {
      const lines = Math.max(
        Math.ceil(row.parameter.length / (a5 ? 24 : 36)),
        Math.ceil(String(row.referenceRange || '').length / (a5 ? 15 : 22)),
        Math.ceil(String(row.value || '').length / (a5 ? 12 : 18)),
        1,
      )
      blocks.push({ kind: 'row', row, index, height: rowH + (lines - 1) * 4.4 })
    })
  }
  if (notes && !(isRad && notes === radiologyImpression)) {
    blocks.push(...textBlocks('notes', L('ملاحظات المعمل', 'Lab notes'), notes))
  }
  if (isRad && d.showImages) {
    const images = attachments.filter((a) => a?.url && !/pdf/i.test(a.type || ''))
    for (let i = 0; i < images.length; i += 2) blocks.push({ kind: 'images', images: images.slice(i, i + 2), height: a5 ? 50 : 70 })
  }
  const pages = paginateReport(blocks, capacity, signatureH)

  const meta: [string, React.ReactNode][] = [
    [L('المريض', 'Patient'), <b key="n" className="font-black">{patientName || '-'}</b>],
    [L('التاريخ', 'Date'), <bdi key="d" dir="ltr">{date}</bdi>],
    ...(orderNumber ? [[L('رقم الطلب', 'Order no.'), <bdi key="o" dir="ltr">{orderNumber}</bdi>] as [string, React.ReactNode]] : []),
    ...(patientCode ? [[L('كود المريض', 'Patient code'), <bdi key="c" dir="ltr">{patientCode}</bdi>] as [string, React.ReactNode]] : []),
    ...(age ? [[L('العمر', 'Age'), age] as [string, React.ReactNode]] : []),
    ...(gender ? [[L('النوع', 'Gender'), gender] as [string, React.ReactNode]] : []),
    ...(isRad && radiologyModality ? [[L('نوع الأشعة', 'Modality'), <bdi key="m">{radiologyModality}</bdi>] as [string, React.ReactNode]] : []),
  ]

  const heading = isRad ? L('تقرير أشعة', 'Radiology report') : L('تقرير تحاليل', 'Laboratory report')

  const header = !ownPaper && d.showHeader && (
    <header
      className="flex shrink-0 items-center justify-between gap-4 overflow-hidden"
      style={{
        height: `${headerH - 3}mm`,
        marginBottom: '3mm',
        ...(modern
          ? { marginInline: `-${side}mm`, paddingInline: `${side}mm`, background: dark, color: '#fff', borderBottom: `1.2mm solid ${accent}` }
          : { borderBottom: minimal ? '0.3mm solid #94a3b8' : `0.7mm solid ${accent}`, color: dark }),
      }}
    >
      <div className="flex min-w-0 items-center gap-3">
        {logo ? (
          <img src={safeImageUrl(logo)} alt="" className="shrink-0 object-contain" style={{ height: a5 ? '15mm' : '20mm', maxWidth: '38mm', ...(modern ? { background: '#fff', borderRadius: '2mm', padding: '1mm' } : {}) }} />
        ) : (
          <ClinicLogo size="sm" variant={modern ? 'dark' : 'light'} />
        )}
        <div className="min-w-0">
          <p className={`${a5 ? 'text-base' : 'text-xl'} truncate font-black leading-tight`}>{name}</p>
          {doctorName && <p className="truncate text-[11px] font-bold" style={{ opacity: 0.8 }}>{doctorName}{clinic?.specialty ? ` | ${clinic.specialty}` : ''}</p>}
          {headerNote && <p className="truncate text-[10px] font-semibold" style={{ color: modern ? '#cfe6ff' : '#475569' }}>{headerNote}</p>}
        </div>
      </div>
      <div className="shrink-0 text-end">
        <p className={`${a5 ? 'text-sm' : 'text-lg'} font-black`} style={{ color: modern ? '#fff' : minimal ? dark : accent }}>{heading}</p>
        {both && <p className="text-[10px] font-bold" style={{ opacity: 0.7 }} dir="ltr">{isRad ? 'Radiology report' : 'Laboratory report'}</p>}
        {lab.license && <p className="text-[10px] font-semibold" style={{ opacity: 0.75 }}>{L('ترخيص', 'License')} <bdi>{lab.license}</bdi></p>}
      </div>
    </header>
  )

  const patientStrip = (
    <section
      className="flex shrink-0 items-center justify-between gap-3 overflow-hidden px-3"
      style={{
        height: `${patientH - 3}mm`,
        marginBottom: '3mm',
        borderRadius: minimal ? 0 : '2.5mm',
        border: minimal ? 'none' : `0.25mm solid ${accent}40`,
        borderBottom: minimal ? '0.3mm solid #94a3b8' : undefined,
        background: minimal ? 'transparent' : `${accent}0a`,
      }}
    >
      <div className="min-w-0 flex-1">
        <dl className={`grid ${a5 ? 'grid-cols-2' : 'grid-cols-3'} gap-x-4 gap-y-0.5 ${a5 ? 'text-[10px]' : 'text-[11px]'}`}>
          {meta.map(([label, value]) => (
            <div key={label} className="flex min-w-0 gap-1.5">
              <dt className="shrink-0 font-semibold text-slate-500">{label}:</dt>
              <dd className="truncate font-bold text-slate-900">{value}</dd>
            </div>
          ))}
        </dl>
        {reportTitle && (
          <p className="mt-1 truncate text-[11px] font-black" style={{ color: dark }}>{reportTitle}</p>
        )}
      </div>
      {d.showCode && (patientCode || orderNumber) && (
        <div className="shrink-0" style={{ zoom: 0.85 }}>
          <BarcodeSvg value={patientCode || orderNumber || '0000'} mode={clinic?.patientCodeType === 'barcode' ? 'barcode' : 'qr'} height={a5 ? 34 : 44} showText={false} />
        </div>
      )}
    </section>
  )

  const cell = 'px-2 align-middle'
  const renderRows = (list: Extract<Block, { kind: 'row' }>[]) => (
    <table className={`w-full border-collapse ${a5 ? 'text-[10px]' : 'text-[11.5px]'}`} style={{ borderBottom: `0.3mm solid ${minimal ? '#94a3b8' : `${accent}55`}` }}>
      <thead>
        <tr style={{ height: '8mm', background: tableHead, color: tableHeadText, borderBlock: minimal ? '0.3mm solid #475569' : undefined }}>
          <th className={`${cell} text-start font-black`} style={{ width: showPrevious ? '29%' : d.showFlags ? '34%' : '40%' }}>{T('التحليل', 'Test')}</th>
          <th className={`${cell} text-center font-black`}>{T('النتيجة', 'Result')}</th>
          {showPrevious && <th className={`${cell} text-center font-black`}>{T('السابقة', 'Previous')}</th>}
          <th className={`${cell} text-center font-black`}>{T('الوحدة', 'Unit')}</th>
          <th className={`${cell} text-center font-black`}>{T('المعدل الطبيعي', 'Range')}</th>
          {d.showFlags && <th className={`${cell} text-center font-black`}>{T('التقييم', 'Flag')}</th>}
        </tr>
      </thead>
      <tbody>
        {list.map(({ row, index, height }) => {
          const filled = Boolean(String(row.value || '').trim())
          const flag = FLAGS[row.flag || 'normal'] || FLAGS.normal
          const before = previous[labParameterKey(row.parameter)]
          const abnormal = filled && Boolean(row.flag) && row.flag !== 'normal'
          return (
            <tr key={index} style={{ height: `${height}mm`, borderTop: '0.2mm solid #e2e8f0', background: !minimal && index % 2 ? '#f8fafc' : undefined }}>
              <td className={`${cell} text-start font-bold text-slate-900`}><bdi>{row.parameter}</bdi></td>
              <td className={`${cell} text-center font-black tabular-nums`} style={{ color: abnormal ? '#be123c' : '#0f172a' }}><bdi dir="ltr">{row.value || '-'}</bdi></td>
              {showPrevious && (
                <td className={`${cell} text-center tabular-nums leading-[1.15] text-slate-600`}>
                  {before ? (
                    <bdi dir="ltr" className="font-bold">
                      {before.value}{filled && before.trend === 'up' ? ' ↗' : filled && before.trend === 'down' ? ' ↘' : ''}
                      {!a5 && <span className="block text-[8px] font-semibold text-slate-500">{before.date}</span>}
                    </bdi>
                  ) : '-'}
                </td>
              )}
              <td className={`${cell} text-center text-slate-600`}><bdi dir="ltr">{row.unit || '-'}</bdi></td>
              <td className={`${cell} text-center tabular-nums text-slate-600`}><bdi dir="ltr">{row.referenceRange || '-'}</bdi></td>
              {d.showFlags && (
                <td className={`${cell} text-center`}>
                  {filled && (
                    <span className="inline-block rounded-full px-2 text-[9.5px] font-black leading-[1.7]" style={{ color: flag.color, background: minimal ? 'transparent' : flag.bg }}>
                      {en ? flag.en : flag.ar}
                    </span>
                  )}
                </td>
              )}
            </tr>
          )
        })}
      </tbody>
    </table>
  )

  const renderPage = (page: Block[], pageIndex: number) => {
    const resultRows = page.filter((b): b is Extract<Block, { kind: 'row' }> => b.kind === 'row')
    const sections: Extract<Block, { kind: 'text' }>[][] = []
    for (const b of page) {
      if (b.kind !== 'text') continue
      const last = sections[sections.length - 1]
      if (last && last[0].section === b.section) last.push(b)
      else sections.push([b])
    }
    return (
      <div className="min-h-0 flex-1 space-y-[3mm] overflow-hidden">
        {(resultRows.length > 0 || (!isRad && pageIndex === 0 && page.length === 0)) && renderRows(resultRows)}
        {sections.map((parts) => (
          <section
            key={parts[0].section}
            className="px-3 py-2"
            style={{
              borderRadius: minimal ? 0 : '2.5mm',
              border: parts[0].strong && !minimal ? `0.5mm solid ${accent}66` : '0.25mm solid #e2e8f0',
              background: parts[0].strong && !minimal ? `${accent}0a` : '#fff',
            }}
          >
            <h4 className="mb-1 text-[11px] font-black" style={{ color: minimal ? dark : accent }}>{parts[0].title}</h4>
            {parts.map((p, i) => (
              <p key={i} dir="auto" className={`${a5 ? 'text-[10.5px]' : 'text-[12px]'} text-slate-900 ${p.strong ? 'font-bold' : 'font-medium'}`} style={{ lineHeight: `${lineH}mm`, minHeight: `${lineH}mm` }}>{p.text}</p>
            ))}
          </section>
        ))}
        {page.map((b, i) => b.kind === 'images' && (
          <div key={`img-${i}`} className="grid grid-cols-2 gap-[3mm]" style={{ height: `${b.height - 3}mm` }}>
            {b.images.map((img) => (
              <img key={img.url} src={safeImageUrl(img.url)} alt={img.name || ''} className="h-full w-full bg-black object-contain" style={{ borderRadius: '2mm' }} />
            ))}
          </div>
        ))}
      </div>
    )
  }

  const signature = d.showSignature && (
    <div className="flex shrink-0 items-end justify-between gap-4 pt-2" style={{ height: `${signatureH - 3}mm`, marginTop: '3mm', borderTop: '0.25mm solid #cbd5e1' }}>
      {checkUrl && (
        <div className="flex shrink-0 items-center gap-2">
          <div style={{ width: '18mm', height: '18mm' }}><ReportCheckQr value={checkUrl} /></div>
          <p className="max-w-[26mm] text-[8.5px] font-bold leading-snug text-slate-600">{L('صوّر الكود واتأكد من النتيجة', 'Scan to check this result')}</p>
        </div>
      )}
      <div className="min-w-0 flex-1 space-y-0.5 text-[10px] text-slate-600">
        {approvedBy && (
          <p className="flex items-center gap-1 font-bold text-slate-800">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            {L('معتمد إلكترونيًا', 'Electronically approved')}
          </p>
        )}
        <p>{L('النتيجة تُقرأ مع الحالة الإكلينيكية للمريض', 'Results should be read with the clinical picture')}</p>
      </div>
      <div className="flex items-end gap-4">
        {d.stampUrl && <img src={safeImageUrl(d.stampUrl)} alt="" className="object-contain" style={{ height: '24mm', width: '24mm' }} />}
        <div className="min-w-[36mm] text-center">
          <div className="flex items-end justify-center" style={{ height: d.signatureUrl ? '13mm' : '7mm', borderBottom: '0.25mm dashed #64748b' }}>
            {d.signatureUrl && <img src={safeImageUrl(d.signatureUrl)} alt="" className="max-h-full max-w-[36mm] object-contain" />}
          </div>
          <p className="mt-0.5 text-[10.5px] font-black text-slate-900">{d.signerName || doctorName || name}</p>
          <p className="text-[9.5px] font-semibold text-slate-500">{d.signerTitle || L('مسؤول المعمل', 'Lab director')}</p>
        </div>
      </div>
    </div>
  )

  const footer = !ownPaper && d.showFooter && (
    <footer
      className="flex shrink-0 items-center justify-between gap-3 overflow-hidden px-3 text-[10px] font-semibold"
      style={{
        height: `${footerH - 2}mm`,
        marginTop: '2mm',
        ...(minimal ? { borderTop: '0.3mm solid #94a3b8', color: '#334155' } : modern ? { background: `${accent}14`, color: dark, borderRadius: '2mm' } : { background: dark, color: '#fff', borderRadius: '2mm' }),
      }}
    >
      <span className="flex min-w-0 items-center gap-3">
        {address && <span className="flex min-w-0 items-center gap-1"><MapPin className="h-3 w-3 shrink-0" style={{ color: minimal ? undefined : second }} /><span className="truncate">{address}</span></span>}
        {phone && <span className="flex shrink-0 items-center gap-1"><Phone className="h-3 w-3" /><bdi dir="ltr">{phone}</bdi></span>}
      </span>
      {footerNote && <span className="max-w-[45%] truncate">{footerNote}</span>}
    </footer>
  )

  return (
    <>
      <style>{`
        @media print {
          @page { size: ${a5 ? 'A5' : 'A4'} portrait; margin: 0; }
          html, body { background: #fff !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          [data-report-page] { box-shadow: none !important; margin: 0 !important; break-after: page; }
          [data-report-page]:last-child { break-after: auto; }
        }
      `}</style>
      <div data-lab-report className="mx-auto space-y-3 print:space-y-0" style={{ width: `${pageW}mm` }}>
        {pages.map((page, i) => (
          <div
            key={i}
            dir={en ? 'ltr' : 'rtl'}
            data-report-page={i + 1}
            data-prescription-paper={d.pageSize}
            className="yc-paper relative flex flex-col overflow-hidden bg-white text-slate-900 shadow-md"
            style={{
              width: `${pageW}mm`,
              // A hair under the paper height, so rounding never adds a blank sheet.
              height: `${pageH - 0.4}mm`,
              padding: `${top}mm ${side}mm ${bottom}mm`,
              fontFamily: "'Cairo', var(--font-cairo), 'Segoe UI', sans-serif",
              ...(sheetUrl ? { backgroundImage: `url("${sheetUrl}")`, backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat' } : {}),
            }}
          >
            {header}
            {patientStrip}
            {renderPage(page, i)}
            {i === pages.length - 1 && signature}
            {pages.length > 1 && (
              <p className="shrink-0 pt-1 text-center text-[9.5px] font-bold text-slate-500" dir="ltr">{i + 1} / {pages.length}</p>
            )}
            {footer}
          </div>
        ))}
      </div>
    </>
  )
}
