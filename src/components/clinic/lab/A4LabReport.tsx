'use client'

import React from 'react'
import {
  Calendar,
  User,
  FlaskConical,
  ScanLine,
  MapPin,
  Phone,
  ShieldCheck,
  Award,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Check,
  Printer,
} from 'lucide-react'
import { toast } from 'sonner'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { BarcodeSvg } from '@/components/clinic/lab/BarcodeSvg'
import { formatPrescriptionDoctorName, prescriptionClinicDetails } from '@/lib/prescription-clinic'
import { safeImageUrl } from '@/lib/mapsHelper'
import type { LabResultRow } from '@/lib/clinic-erp'

export type LabReportDesignStyle = 'classic' | 'modern' | 'minimal'

export interface A4LabReportProps {
  clinic: any
  reportType: 'lab' | 'radiology'
  patientName: string
  patientCode?: string
  patientPhone?: string
  age?: string | number
  gender?: string
  orderNumber?: string
  reportTitle?: string
  date: string
  sampleCollectedAt?: string
  approvedBy?: string
  rows?: LabResultRow[]
  radiologyModality?: string
  radiologyFindings?: string
  radiologyImpression?: string
  radiologyRecommendations?: string
  notes?: string
  templateMode?: 'standard' | 'custom'
  designStyle?: LabReportDesignStyle
  accentColor?: string
  topOffset?: number
  pageSize?: 'a4' | 'a5'
  showHeaderFooter?: boolean
  showQrCode?: boolean
  showSignature?: boolean
  printBackground?: boolean
}

export function A4LabReport({
  clinic,
  reportType,
  patientName,
  patientCode,
  age,
  orderNumber,
  reportTitle,
  date,
  approvedBy,
  rows = [],
  radiologyModality,
  radiologyFindings,
  radiologyImpression,
  radiologyRecommendations,
  notes,
  templateMode = 'standard',
  designStyle = 'classic',
  accentColor,
  topOffset = 25,
  pageSize = 'a4',
  showHeaderFooter = true,
  showQrCode = true,
  showSignature = true,
  printBackground = true,
}: A4LabReportProps) {
  const pColor = accentColor || clinic?.primaryColor || '#061A38'
  const sColor = clinic?.secondaryColor || '#087CF4'
  const safeOffset = typeof topOffset === 'number' && topOffset <= 60 && topOffset >= 0 ? topOffset : 25
  const isA5 = pageSize === 'a5'
  const isCustomTemplate = templateMode === 'custom' && Boolean(clinic?.prescriptionTemplateUrl)
  const shouldPrintBg = isCustomTemplate && printBackground
  const showStandardChrome = showHeaderFooter && !shouldPrintBg

  const details = prescriptionClinicDetails(clinic)
  const doctorName = formatPrescriptionDoctorName(clinic?.doctorName, clinic?.doctorTitle || 'د.')
  const specialty = clinic?.specialty || 'التحاليل الطبية والأشعة التشخيصية'
  const credentials = [clinic?.certificationTitle, clinic?.certificationEntity].filter(Boolean).join(' • ')

  const flagBadge = (flag: LabResultRow['flag']) => {
    if (flag === 'critical') {
      return { label: 'حرج !', cls: 'bg-rose-100 text-rose-800 border-rose-300' }
    }
    if (flag === 'high') {
      return { label: 'مرتفع ↑', cls: 'bg-amber-100 text-amber-800 border-amber-300' }
    }
    if (flag === 'low') {
      return { label: 'منخفض ↓', cls: 'bg-sky-100 text-sky-800 border-sky-300' }
    }
    return { label: 'طبيعي ✓', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300' }
  }

  return (
    <>
      <style>{`
        @media print {
          @page {
            size: ${isA5 ? 'A5' : 'A4'} portrait;
            margin: ${isA5 ? '4mm' : '5mm'};
          }
          html, body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>
      <div
        dir="rtl"
        className={`yc-paper bg-white text-slate-900 mx-auto relative overflow-hidden flex flex-col justify-between shadow-xl border border-slate-200 print:shadow-none print:border-0 print:break-inside-avoid print:w-full print:max-w-none print:min-h-0 ${
          isA5 ? 'max-w-[148mm] min-h-[200mm]' : 'max-w-[210mm] min-h-[282mm]'
        }`}
        style={{
          fontFamily: "'Cairo', var(--font-cairo), -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          pageBreakInside: 'avoid',
          breakInside: 'avoid',
          ...(shouldPrintBg && clinic?.prescriptionTemplateUrl
            ? {
                backgroundImage: `url("${safeImageUrl(clinic.prescriptionTemplateUrl)}")`,
                backgroundSize: '100% 100%',
                backgroundPosition: 'top center',
                backgroundRepeat: 'no-repeat',
              }
            : {}),
        }}
      >
        {/* Luxury Vector Corner Brackets (matching A4Prescription) */}
        {showStandardChrome && (
          <>
            <svg className="absolute top-2.5 right-2.5 w-4 h-4 pointer-events-none opacity-40" viewBox="0 0 20 20" fill="none" style={{ color: sColor }}>
              <path d="M18 2h-8M18 2v8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <svg className="absolute top-2.5 left-2.5 w-4 h-4 pointer-events-none opacity-40" viewBox="0 0 20 20" fill="none" style={{ color: sColor }}>
              <path d="M2 2h8M2 2v8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <svg className="absolute bottom-2.5 right-2.5 w-4 h-4 pointer-events-none opacity-40" viewBox="0 0 20 20" fill="none" style={{ color: sColor }}>
              <path d="M18 18h-8M18 18v-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <svg className="absolute bottom-2.5 left-2.5 w-4 h-4 pointer-events-none opacity-40" viewBox="0 0 20 20" fill="none" style={{ color: sColor }}>
              <path d="M2 18h8M2 18v-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </>
        )}

        <div
          className={`relative z-10 flex-1 flex flex-col justify-between ${
            isA5 ? 'p-5 print:p-3' : 'p-7 sm:p-8 print:p-4'
          }`}
          style={shouldPrintBg ? { paddingTop: `${safeOffset}%` } : undefined}
        >
          <div className={isA5 ? 'space-y-2.5 print:space-y-2' : 'space-y-3.5 print:space-y-2.5'}>
            {/* Header matching A4Prescription */}
            {showStandardChrome && (
              <header className="mb-2">
                <div className="flex items-start justify-between gap-4 pb-2.5">
                  <div className="space-y-1">
                    <h1 className={`${isA5 ? 'text-lg' : 'text-2xl'} font-black text-slate-900`}>
                      {doctorName}
                    </h1>
                    {specialty && (
                      <p className={`${isA5 ? 'text-xs' : 'text-sm'} font-extrabold`} style={{ color: sColor }}>
                        {specialty}
                      </p>
                    )}
                    {credentials && (
                      <p className="text-[11px] flex items-center gap-1.5 text-slate-500 font-semibold">
                        <Award className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{credentials}</span>
                      </p>
                    )}
                    {clinic?.reportHeaderNote && (
                      <p className="text-[10px] font-semibold" style={{ color: sColor }}>
                        {clinic.reportHeaderNote}
                      </p>
                    )}
                  </div>

                  <div className="text-left flex flex-col items-start shrink-0 self-start" dir="ltr">
                    {clinic?.logoUrl ? (
                      <img
                        src={safeImageUrl(clinic.logoUrl)}
                        alt={details.clinicName || clinic?.clinicName || 'Clinic'}
                        className={`${isA5 ? 'h-12' : 'h-16'} w-auto max-w-[180px] object-contain object-left mb-1`}
                      />
                    ) : (
                      <ClinicLogo size="sm" variant="auto" />
                    )}
                    <span className="text-xs font-black text-slate-800 mt-0.5" dir="rtl">
                      {details.clinicName || clinic?.clinicName || 'العيادة الطبية'}
                    </span>
                    <div className="flex items-center gap-2 mt-1" dir="rtl">
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black text-white"
                        style={{ backgroundColor: sColor }}
                      >
                        {reportType === 'radiology' ? (
                          <ScanLine className="w-3 h-3" />
                        ) : (
                          <FlaskConical className="w-3 h-3" />
                        )}
                        <span>{reportType === 'radiology' ? 'تقرير أشعة' : 'تقرير تحاليل'}</span>
                      </span>
                      {orderNumber && (
                        <span className="text-[10px] font-mono font-bold text-slate-500" dir="ltr">
                          #{orderNumber}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Vector Double Accent Divider Line (matching A4Prescription) */}
                <div className="relative flex items-center justify-center my-1">
                  <div className="w-full h-[2.5px] rounded-full" style={{ backgroundColor: sColor }} />
                  <div
                    className="absolute w-3 h-3 rotate-45 border-2 bg-white"
                    style={{ borderColor: sColor }}
                  />
                </div>
              </header>
            )}

            {/* Patient Metadata + QR Code Strip */}
            <section
              className="rounded-2xl border p-3 print:p-2.5 flex items-center justify-between gap-3"
              style={{
                backgroundColor: designStyle === 'minimal' ? '#f8fafc' : `${pColor}06`,
                borderColor: designStyle === 'minimal' ? '#e2e8f0' : `${pColor}25`,
              }}
            >
              <div className="grid grid-cols-2 gap-y-1.5 gap-x-4 text-[11px] flex-1">
                <div className="flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 shrink-0" style={{ color: pColor }} />
                  <span className="text-slate-500 font-semibold">المريض:</span>
                  <span className="font-black text-slate-900">{patientName || '—'}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 shrink-0" style={{ color: pColor }} />
                  <span className="text-slate-500 font-semibold">التاريخ:</span>
                  <span className="font-bold text-slate-800 font-mono" dir="ltr">
                    {date}
                  </span>
                </div>
                {age && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-500 font-semibold">العمر:</span>
                    <span className="font-bold text-slate-800">{age}</span>
                  </div>
                )}
                {reportTitle && (
                  <div className="flex items-center gap-1.5 col-span-2 sm:col-span-1">
                    <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: sColor }} />
                    <span className="text-slate-500 font-semibold">الفحص:</span>
                    <span className="font-bold text-slate-900 truncate">{reportTitle}</span>
                  </div>
                )}
              </div>

              {showQrCode && (patientCode || orderNumber) && (
                <div className="shrink-0">
                  <BarcodeSvg
                    value={patientCode || orderNumber || '0000'}
                    mode={clinic?.patientCodeType === 'barcode' ? 'barcode' : 'qr'}
                    height={isA5 ? 28 : 34}
                  />
                </div>
              )}
            </section>

            {/* Report Body */}
            {reportType === 'lab' ? (
              <section>
                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <table className={`w-full ${isA5 ? 'text-[10px]' : 'text-[11px] print:text-[10.5px]'}`}>
                    <thead>
                      <tr className="text-white font-black" style={{ backgroundColor: pColor }}>
                        <th className="py-2 print:py-1.5 px-2.5 text-right">التحليل / المؤشر (Parameter)</th>
                        <th className="py-2 print:py-1.5 px-2 text-center">النتيجة (Result)</th>
                        <th className="py-2 print:py-1.5 px-2 text-center">الوحدة (Unit)</th>
                        <th className="py-2 print:py-1.5 px-2 text-center">المعدل الطبيعي</th>
                        <th className="py-2 print:py-1.5 px-2 text-center">التقييم</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {rows.filter((r) => r.parameter.trim()).map((r, idx) => {
                        const badge = flagBadge(r.flag)
                        const isAbnormal = r.flag !== 'normal'
                        return (
                          <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'}>
                            <td className="py-1.5 print:py-1 px-2.5 font-bold text-slate-900 text-left" dir="ltr">
                              {r.parameter}
                            </td>
                            <td
                              className={`py-1.5 print:py-1 px-2 text-center font-mono font-black ${
                                isAbnormal ? 'text-rose-700' : 'text-slate-900'
                              }`}
                              dir="ltr"
                            >
                              {r.value || '—'}
                            </td>
                            <td className="py-1.5 print:py-1 px-2 text-center text-slate-600 font-mono" dir="ltr">
                              {r.unit || '—'}
                            </td>
                            <td className="py-1.5 print:py-1 px-2 text-center text-slate-600 font-mono" dir="ltr">
                              {r.referenceRange || '—'}
                            </td>
                            <td className="py-1.5 print:py-1 px-2 text-center">
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded-full text-[9px] font-black border ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : (
              <section className="space-y-3 print:space-y-2">
                {radiologyModality && (
                  <div className="flex items-center gap-2 text-xs font-black" style={{ color: pColor }}>
                    <ScanLine className="w-4 h-4" />
                    <span>نوع الأشعة (Modality): {radiologyModality}</span>
                  </div>
                )}

                {radiologyFindings && (
                  <div className="rounded-xl border border-slate-200 p-3 print:p-2.5 space-y-1 bg-slate-50/50">
                    <h4 className="text-[11px] font-black flex items-center gap-1.5" style={{ color: pColor }}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>المشاهدات التفصيلية (Findings)</span>
                    </h4>
                    <p className="text-[11px] leading-relaxed text-slate-800 whitespace-pre-line font-medium" dir="auto">
                      {radiologyFindings}
                    </p>
                  </div>
                )}

                {radiologyImpression && (
                  <div
                    className="rounded-xl border-2 p-3 print:p-2.5 space-y-1"
                    style={{ borderColor: `${pColor}35`, backgroundColor: `${pColor}06` }}
                  >
                    <h4 className="text-[11px] font-black flex items-center gap-1.5" style={{ color: pColor }}>
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>التشخيص والانطباع النهائي (Impression)</span>
                    </h4>
                    <p className="text-[11px] leading-relaxed text-slate-900 whitespace-pre-line font-bold" dir="auto">
                      {radiologyImpression}
                    </p>
                  </div>
                )}

                {radiologyRecommendations && (
                  <div className="rounded-xl border border-slate-200 p-3 print:p-2.5 space-y-1">
                    <h4 className="text-[11px] font-black text-slate-700">التوصيات والمتابعة (Recommendations)</h4>
                    <p className="text-[11px] leading-relaxed text-slate-700 whitespace-pre-line" dir="auto">
                      {radiologyRecommendations}
                    </p>
                  </div>
                )}
              </section>
            )}

            {notes && (
              <section className="rounded-xl border border-dashed border-slate-300 p-2.5 bg-amber-50/40">
                <p className="text-[10px] font-black text-slate-700 mb-0.5">ملاحظات المختبر / الطبيب:</p>
                <p className="text-[11px] text-slate-800 whitespace-pre-line">{notes}</p>
              </section>
            )}
          </div>

          {/* Signature & Footer */}
          <footer className="pt-3 mt-3 print:pt-2 print:mt-2 space-y-2.5">
            {showSignature && (
              <div className="flex items-end justify-between gap-4 border-t border-slate-200 pt-2.5">
                <div className="text-[10px] text-slate-500 space-y-0.5">
                  <p className="flex items-center gap-1 font-bold text-slate-700">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>تقرير طبي معتمد إلكترونياً</span>
                  </p>
                  {approvedBy && <p>تم الاعتماد بواسطة: {approvedBy}</p>}
                </div>

                <div className="text-center min-w-[130px]">
                  <div className="h-6 border-b border-dashed border-slate-400 mb-1" />
                  <p className="text-[10px] font-black text-slate-700">{doctorName}</p>
                  <p className="text-[9px] text-slate-500">توقيع الطبيب / مسؤول المعمل</p>
                </div>
              </div>
            )}

            {showStandardChrome && (
              <div
                className="rounded-xl px-3.5 py-2 text-[10px] flex flex-wrap items-center justify-between gap-2 text-white"
                style={{ backgroundColor: pColor }}
              >
                <div className="flex flex-wrap items-center gap-3">
                  {details.clinicAddress && (
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3 h-3" />
                      <span>{details.clinicAddress}</span>
                    </span>
                  )}
                  {details.clinicPhone && (
                    <span className="flex items-center gap-1 font-mono" dir="ltr">
                      <Phone className="w-3 h-3" />
                      <span>{details.clinicPhone}</span>
                    </span>
                  )}
                </div>
                {clinic?.receiptFooterNote && <span className="opacity-90">{clinic.receiptFooterNote}</span>}
              </div>
            )}
          </footer>
        </div>
      </div>
    </>
  )
}

export function ReportDesignControls({
  clinic,
  templateMode,
  setTemplateMode,
  pageSize,
  setPageSize,
  showHeaderFooter,
  setShowHeaderFooter,
  showQrCode,
  setShowQrCode,
  showSignature,
  setShowSignature,
  onPrint,
}: {
  clinic: any
  templateMode: 'standard' | 'custom'
  setTemplateMode: (m: 'standard' | 'custom') => void
  pageSize: 'a4' | 'a5'
  setPageSize: (s: 'a4' | 'a5') => void
  showHeaderFooter: boolean
  setShowHeaderFooter: (v: boolean) => void
  showQrCode: boolean
  setShowQrCode: (v: boolean) => void
  showSignature: boolean
  setShowSignature: (v: boolean) => void
  onPrint?: () => void
}) {
  return (
    <div className="space-y-2.5 bg-muted/40 border border-border rounded-2xl p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border/70">
        <span className="font-bold text-foreground">تصميم التقرير:</span>
        <div className="flex items-center gap-1 bg-secondary p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setTemplateMode('standard')}
            className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
              templateMode === 'standard'
                ? 'bg-card text-primary shadow-xs ring-1 ring-primary/30'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>Option B (النموذج الفاخر)</span>
            {templateMode === 'standard' && <Check className="w-3 h-3 text-primary" />}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!clinic?.prescriptionTemplateUrl) {
                toast.info('لم يتم رفع تصميم روشتة مخصص لهذه العيادة من لوحة المالك بعد')
              } else {
                setTemplateMode('custom')
              }
            }}
            className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
              templateMode === 'custom'
                ? 'bg-card text-primary shadow-xs ring-1 ring-primary/30'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>Option A (تصميم العيادة)</span>
            {templateMode === 'custom' ? (
              <Check className="w-3 h-3 text-primary" />
            ) : clinic?.prescriptionTemplateUrl ? (
              <span className="text-[9px] px-1 bg-emerald-500/10 text-emerald-600 rounded font-normal">متاح</span>
            ) : null}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border/70">
        <span className="font-bold text-foreground">مقاس الورق:</span>
        <div className="flex items-center gap-1 bg-secondary p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setPageSize('a4')}
            className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
              pageSize === 'a4' ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            A4 (ورق كامل)
          </button>
          <button
            type="button"
            onClick={() => setPageSize('a5')}
            className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
              pageSize === 'a5' ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            A5 (نصف صفحة)
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold">
          <label className="flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={showHeaderFooter} onChange={(e) => setShowHeaderFooter(e.target.checked)} />
            <span>الترويسة</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={showQrCode} onChange={(e) => setShowQrCode(e.target.checked)} />
            <span>QR / الباركود</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={showSignature} onChange={(e) => setShowSignature(e.target.checked)} />
            <span>التوقيع</span>
          </label>
        </div>
        {onPrint && (
          <button
            type="button"
            onClick={onPrint}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-[11px] font-bold cursor-pointer"
          >
            <Printer className="w-3 h-3" />
            <span>طباعة</span>
          </button>
        )}
      </div>
    </div>
  )
}
