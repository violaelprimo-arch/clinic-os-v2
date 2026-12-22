'use client'

import { useState } from 'react'
import { FileText, Microscope, Printer, SwatchBook } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MediaUploader } from '@/components/common/MediaUploader'
import { LabReportSheet } from '@/components/clinic/lab/LabReportPanel'
import { useLanguage } from '@/context/LanguageContext'
import { labSheetUrl, type LabReportDesign, type LabSettings } from '@/lib/lab-settings'
import { labParameterKey, type PreviousLabValue } from '@/lib/lab-insights'
import type { LabResultRow } from '@/lib/clinic-erp'
import { OwnerField, OwnerSection, OwnerSegmented, OwnerToggle, ownerControl } from './OwnerFormParts'

/** Made-up values, only to show how a report will look. */
const SAMPLE_ROWS: LabResultRow[] = [
  { parameter: 'Hemoglobin (الهيموجلوبين)', value: '10.8', unit: 'g/dL', referenceRange: '12 - 16', flag: 'low' },
  { parameter: 'WBC (كرات الدم البيضاء)', value: '7.2', unit: '10^3/uL', referenceRange: '4 - 11', flag: 'normal' },
  { parameter: 'Platelets (الصفائح)', value: '265', unit: '10^3/uL', referenceRange: '150 - 450', flag: 'normal' },
  { parameter: 'Fasting Glucose (سكر صائم)', value: '128', unit: 'mg/dL', referenceRange: '70 - 100', flag: 'high' },
  { parameter: 'Creatinine (كرياتينين)', value: '0.9', unit: 'mg/dL', referenceRange: '0.6 - 1.2', flag: 'normal' },
]
const SAMPLE_PREVIOUS: Record<string, PreviousLabValue> = {
  [labParameterKey(SAMPLE_ROWS[0].parameter)]: { value: '10.1', unit: 'g/dL', date: '2025-10-10', trend: 'up' },
  [labParameterKey(SAMPLE_ROWS[3].parameter)]: { value: '141', unit: 'mg/dL', date: '2025-10-10', trend: 'down' },
}

/**
 * Lab identity and report design of one clinic, edited by the platform owner.
 * The preview is the same component the lab prints, so it always matches.
 */
export function OwnerLabSettings({ clinic, value, onChange }: {
  /** Clinic as it will be after saving; used for the preview and the fallbacks. */
  clinic: any
  value: LabSettings
  onChange: (next: LabSettings) => void
}) {
  const { isRtl } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const [kind, setKind] = useState<'lab' | 'radiology'>('lab')
  const report = value.report
  const set = <K extends keyof LabSettings>(key: K, v: LabSettings[K]) => onChange({ ...value, [key]: v })
  const setReport = (patch: Partial<LabReportDesign>) => onChange({ ...value, report: { ...report, ...patch } })

  const text = (label: string, v: string, change: (v: string) => void, extra: { hint?: string; placeholder?: string; ltr?: boolean; max?: number } = {}) => (
    <OwnerField label={label} hint={extra.hint}>
      <Input value={v} onChange={(e) => change(e.target.value)} placeholder={extra.placeholder} maxLength={extra.max || 200} dir={extra.ltr ? 'ltr' : undefined} aria-label={label} className={ownerControl} />
    </OwnerField>
  )
  const space = (label: string, key: 'topSpace' | 'bottomSpace' | 'sideSpace', max: number) => (
    <OwnerField label={label}>
      <div className="flex items-center gap-3">
        <input type="range" min={0} max={max} value={report[key]} onChange={(e) => setReport({ [key]: Number(e.target.value) })} aria-label={label} className="h-10 min-w-0 flex-1 cursor-pointer accent-[#087CF4]" />
        <span className="w-14 shrink-0 text-end text-sm font-bold tabular-nums">{report[key]} {L('مم', 'mm')}</span>
      </div>
    </OwnerField>
  )
  const usesOwnPaper = report.mode !== 'standard'
  const fallbackSheet = !report.templateUrl && Boolean(labSheetUrl(clinic, report))

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
      <div className="min-w-0 space-y-4">
        <OwnerSection title={L('هوية المعمل', 'Lab identity')} hint={L('اللي تسيبه فاضي بياخد بيانات العيادة', 'Anything left empty uses the clinic details')} icon={Microscope}>
          <div className="grid gap-4 md:grid-cols-2">
            {text(L('اسم المعمل', 'Lab name'), value.name, (v) => set('name', v), { placeholder: clinic?.clinicName, max: 100 })}
            {text(L('رقم المعمل', 'Lab phone'), value.phone, (v) => set('phone', v), { placeholder: clinic?.clinicPhone, ltr: true, max: 40 })}
            {text(L('عنوان المعمل', 'Lab address'), value.address, (v) => set('address', v), { placeholder: clinic?.clinicAddress })}
            {text(L('رقم الترخيص', 'License number'), value.license, (v) => set('license', v), { ltr: true, max: 60 })}
            <div className="md:col-span-2">
              <MediaUploader label={L('شعار المعمل', 'Lab logo')} value={value.logoUrl} onChange={(v) => set('logoUrl', v)} folder="logos" />
            </div>
          </div>
        </OwnerSection>

        <OwnerSection title={L('تصميم التقرير', 'Report design')} hint={L('شكل ورقة نتائج التحاليل والأشعة', 'How lab and radiology results are printed')} icon={FileText}>
          <OwnerSegmented
            label={L('نوع الورقة', 'Paper type')}
            value={report.mode}
            onChange={(mode) => setReport({ mode })}
            options={[
              { id: 'standard', label: L('تصميم جاهز', 'Built-in') },
              { id: 'custom', label: L('تصميم خاص', 'Custom sheet') },
              { id: 'letterhead', label: L('ورق مطبوع', 'Letterhead') },
            ]}
          />
          <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
            {report.mode === 'standard'
              ? L('الهيدر والفوتر بيتعملوا من بيانات المعمل.', 'The header and footer are built from the lab details.')
              : report.mode === 'custom'
                ? L('ارفع تصميم ورقتك والنتائج هتتطبع فوقه.', 'Upload your sheet and results print on top of it.')
                : L('للورق اللي عليه الهيدر مطبوع قبل كده. النتائج بس هي اللي بتتطبع.', 'For paper with the header already on it. Only the results are printed.')}
          </p>

          {report.mode === 'custom' && (
            <>
              <MediaUploader label={L('تصميم ورقة المعمل (A4)', 'Lab sheet design (A4)')} value={report.templateUrl} onChange={(v) => setReport({ templateUrl: v })} folder="lab" maxSizeMB={10} />
              {fallbackSheet && <p className="text-xs font-bold text-amber-700 dark:text-amber-300">{L('لسه مرفعتش ورقة للمعمل، فالتقرير بيستخدم ورقة الروشتة.', 'No lab sheet yet, so the report uses the prescription sheet.')}</p>}
              {!report.templateUrl && !fallbackSheet && <p className="text-xs font-bold text-amber-700 dark:text-amber-300">{L('لحد ما ترفع الورقة، التقرير هيطلع بالتصميم الجاهز.', 'Until you upload a sheet, the built-in design is used.')}</p>}
            </>
          )}
          {usesOwnPaper && (
            <div className="grid gap-4 md:grid-cols-3">
              {space(L('المساحة من فوق', 'Space at the top'), 'topSpace', 120)}
              {space(L('المساحة من تحت', 'Space at the bottom'), 'bottomSpace', 80)}
              {space(L('المساحة من الجنبين', 'Space on the sides'), 'sideSpace', 40)}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <OwnerField label={L('ستايل الجدول', 'Table style')}>
              <OwnerSegmented label={L('ستايل الجدول', 'Table style')} value={report.style} onChange={(style) => setReport({ style })} options={[{ id: 'classic', label: L('كلاسيك', 'Classic') }, { id: 'modern', label: L('حديث', 'Modern') }, { id: 'minimal', label: L('بسيط', 'Minimal') }]} />
            </OwnerField>
            <OwnerField label={L('لغة التقرير', 'Report language')}>
              <OwnerSegmented label={L('لغة التقرير', 'Report language')} value={report.language} onChange={(language) => setReport({ language })} options={[{ id: 'both', label: L('اللغتين', 'Both') }, { id: 'ar', label: L('عربي', 'Arabic') }, { id: 'en', label: L('إنجليزي', 'English') }]} />
            </OwnerField>
            <OwnerField label={L('المقاس', 'Paper size')}>
              <OwnerSegmented label={L('المقاس', 'Paper size')} value={report.pageSize} onChange={(pageSize) => setReport({ pageSize })} options={[{ id: 'a4', label: 'A4' }, { id: 'a5', label: 'A5' }]} />
            </OwnerField>
            <OwnerField label={L('لون التقرير', 'Report color')} hint={report.accentColor ? undefined : L('ماشي مع لون العيادة', 'Follows the clinic color')}>
              <div className="flex gap-2">
                <input type="color" value={report.accentColor || (/^#[0-9a-f]{6}$/i.test(clinic?.primaryColor || '') ? clinic.primaryColor : '#087CF4')} onChange={(e) => setReport({ accentColor: e.target.value })} aria-label={L('لون التقرير', 'Report color')} className="h-10 w-14 cursor-pointer rounded-xl border border-slate-200 bg-white p-1 dark:border-white/10" />
                {report.accentColor && <Button type="button" variant="outline" onClick={() => setReport({ accentColor: '' })} className="h-10 cursor-pointer rounded-xl text-sm font-bold">{L('لون العيادة', 'Clinic color')}</Button>}
              </div>
            </OwnerField>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {!usesOwnPaper && <OwnerToggle label={L('الهيدر', 'Header')} checked={report.showHeader} onChange={(v) => setReport({ showHeader: v })} />}
            {!usesOwnPaper && <OwnerToggle label={L('الفوتر', 'Footer')} checked={report.showFooter} onChange={(v) => setReport({ showFooter: v })} />}
            <OwnerToggle label={L('كود المريض', 'Patient code')} checked={report.showCode} onChange={(v) => setReport({ showCode: v })} />
            <OwnerToggle label={L('تقييم مرتفع ومنخفض', 'High and low flags')} checked={report.showFlags} onChange={(v) => setReport({ showFlags: v })} />
            <OwnerToggle label={L('صور الأشعة في التقرير', 'Images in radiology reports')} checked={report.showImages} onChange={(v) => setReport({ showImages: v })} />
            <OwnerToggle label={L('النتيجة السابقة جنب الحالية', 'Previous result beside the new one')} checked={report.showPrevious} onChange={(v) => setReport({ showPrevious: v })} />
            <OwnerToggle label={L('كود التأكد من التقرير', 'Report verification code')} hint={L('اللي يصوره يشوف النتيجة المسجلة عندنا', 'Scanning it shows the result saved in the system')} checked={report.showVerify} onChange={(v) => setReport({ showVerify: v })} />
          </div>
          {!usesOwnPaper && (
            <div className="grid gap-4 md:grid-cols-2">
              {text(L('سطر أعلى التقرير', 'Line at the top'), report.headerNote, (v) => setReport({ headerNote: v }), { placeholder: clinic?.reportHeaderNote })}
              {text(L('سطر أسفل التقرير', 'Line at the bottom'), report.footerNote, (v) => setReport({ footerNote: v }), { placeholder: clinic?.receiptFooterNote })}
            </div>
          )}
        </OwnerSection>

        <OwnerSection title={L('التوقيع والختم', 'Signature and stamp')} icon={SwatchBook}>
          <OwnerToggle label={L('خانة التوقيع', 'Signature area')} checked={report.showSignature} onChange={(v) => setReport({ showSignature: v })} />
          {report.showSignature && (
            <div className="grid gap-4 md:grid-cols-2">
              {text(L('اسم المسؤول', 'Signed by'), report.signerName, (v) => setReport({ signerName: v }), { max: 100 })}
              {text(L('المسمى', 'Job title'), report.signerTitle, (v) => setReport({ signerTitle: v }), { placeholder: L('استشاري تحاليل طبية', 'Consultant clinical pathologist'), max: 100 })}
              <MediaUploader label={L('صورة التوقيع', 'Signature image')} value={report.signatureUrl} onChange={(v) => setReport({ signatureUrl: v })} folder="logos" />
              <MediaUploader label={L('صورة الختم', 'Stamp image')} value={report.stampUrl} onChange={(v) => setReport({ stampUrl: v })} folder="logos" />
            </div>
          )}
        </OwnerSection>

        <OwnerSection title={L('الملصقات والرسائل', 'Labels and messages')} icon={Printer}>
          <OwnerField label={L('مقاس ملصق العينة', 'Sample label size')}>
            <OwnerSegmented label={L('مقاس ملصق العينة', 'Sample label size')} value={value.stickerSize} onChange={(v) => set('stickerSize', v)} options={[{ id: 'thermal80', label: L('حراري 80 مم', 'Thermal 80 mm') }, { id: 'label50x30', label: L('ملصق 50×30 مم', 'Label 50×30 mm') }]} />
          </OwnerField>
          <OwnerToggle label={L('اسم المريض على الملصق', 'Patient name on the label')} hint={L('لو العيادة مخفية الأسماء، الكود بس بيظهر', 'If the clinic hides names, only the code shows')} checked={value.stickerShowName} onChange={(v) => set('stickerShowName', v)} />
          <OwnerToggle label={L('ابعت النتيجة واتساب لوحدها', 'Send results on WhatsApp automatically')} hint={L('أول ما المعمل يعتمد النتيجة', 'As soon as the lab approves a result')} checked={value.autoSendResults} onChange={(v) => set('autoSendResults', v)} />
          <OwnerToggle label={L('نبّه الدكتور بالنتيجة الحرجة', 'Alert the doctor about critical results')} hint={L('إشعار بصوت في لوحة العيادة', 'A notification with sound in the clinic panel')} checked={value.criticalAlerts} onChange={(v) => set('criticalAlerts', v)} />
        </OwnerSection>
      </div>

      <aside className="min-w-0 space-y-3 xl:sticky xl:top-4" aria-label={L('معاينة التقرير', 'Report preview')}>
        <OwnerSegmented label={L('نوع التقرير', 'Report type')} value={kind} onChange={setKind} options={[{ id: 'lab', label: L('تحاليل', 'Lab') }, { id: 'radiology', label: L('أشعة', 'Radiology') }]} />
        <LabReportSheet
          maxHeight="42rem"
          report={{
            clinic: { ...clinic, labSettings: value },
            reportType: kind,
            patientName: L('مريض تجريبي', 'Sample patient'),
            patientCode: '1024',
            age: 34,
            orderNumber: 'LAB-1024',
            date: '2026-01-15',
            reportTitle: kind === 'lab' ? L('صورة دم وكيمياء', 'Blood count and chemistry') : L('أشعة على الصدر', 'Chest X-ray'),
            rows: SAMPLE_ROWS,
            previous: SAMPLE_PREVIOUS,
            checkToken: 'sample',
            radiologyModality: 'X-Ray',
            radiologyFindings: 'Both lung fields are clear.\nNormal cardiothoracic ratio.\nNo pleural effusion.',
            radiologyImpression: 'Normal chest X-ray study.',
            radiologyRecommendations: 'Clinical correlation.',
            design: report,
          }}
        />
        <p className="text-center text-xs text-slate-500 dark:text-slate-400">{L('بيانات تجريبية، والشكل ده هو اللي هيتطبع بالظبط.', 'Sample data. This is exactly how it prints.')}</p>
      </aside>
    </div>
  )
}
