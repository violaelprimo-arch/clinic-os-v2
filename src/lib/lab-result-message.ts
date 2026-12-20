import type { LabOrder, LabResultRecord } from '@/lib/clinic-erp'

const MAX_SUMMARY_CHARS = 3000

function clean(text: unknown): string {
  return String(text ?? '')
    .replace(/\r/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Text of an approved result for the patient's WhatsApp message.
 * Radiology: study, findings, impression, recommendations and image links.
 * Lab: one line per filled parameter with its reference range.
 */
export function buildLabResultWhatsAppSummary(
  order: Pick<LabOrder, 'orderNumber' | 'orderType' | 'tests' | 'radiologyModality'>,
  result: Pick<
    LabResultRecord,
    | 'resultType'
    | 'testNames'
    | 'rows'
    | 'notes'
    | 'radiologyModality'
    | 'radiologyFindings'
    | 'radiologyImpression'
    | 'radiologyRecommendations'
    | 'radiologyAttachments'
  >,
): string {
  const isRadiology = result.resultType === 'radiology' || order.orderType === 'radiology'
  const studyNames = (Array.isArray(result.testNames) && result.testNames.length
    ? result.testNames
    : (order.tests || []).map((t) => t.testName)
  )
    .map(clean)
    .filter(Boolean)
    .join('، ')

  const lines: string[] = []
  if (isRadiology) {
    const modality = clean(result.radiologyModality || order.radiologyModality)
    lines.push(`🩻 *تقرير الأشعة*${modality ? ` (${modality})` : ''}`)
    if (studyNames) lines.push(`الفحص: ${studyNames}`)
    if (order.orderNumber) lines.push(`رقم الطلب: ${order.orderNumber}`)
    const impression = clean(result.radiologyImpression)
    const findings = clean(result.radiologyFindings)
    const recommendations = clean(result.radiologyRecommendations)
    if (impression) lines.push('', '*الخلاصة (Impression):*', impression)
    if (findings) lines.push('', '*التقرير التفصيلي (Findings):*', findings)
    if (recommendations) lines.push('', '*التوصيات:*', recommendations)
    const images = (result.radiologyAttachments || []).filter((a) => a && /^https:\/\//.test(String(a.url || '')))
    if (images.length) {
      lines.push('', '*صور الأشعة:*')
      images.slice(0, 6).forEach((a, i) => lines.push(`${i + 1}. ${a.url}`))
    }
  } else {
    lines.push('🧪 *نتيجة التحاليل*')
    if (studyNames) lines.push(`التحاليل: ${studyNames}`)
    if (order.orderNumber) lines.push(`رقم الطلب: ${order.orderNumber}`)
    const rows = (result.rows || []).filter((r) => clean(r.value))
    if (rows.length) {
      lines.push('')
      for (const r of rows) {
        const range = clean(r.referenceRange)
        const flag = r.flag === 'high' ? ' ⬆️' : r.flag === 'low' ? ' ⬇️' : r.flag === 'critical' || r.critical ? ' ⚠️' : ''
        lines.push(`• ${clean(r.parameter)}: ${clean(r.value)} ${clean(r.unit)}${range ? ` (${range})` : ''}${flag}`.replace(/\s+\(/, ' ('))
      }
    }
    const notes = clean(result.notes)
    if (notes) lines.push('', `ملاحظات: ${notes}`)
  }

  const text = lines.join('\n').trim()
  return text.length > MAX_SUMMARY_CHARS ? `${text.slice(0, MAX_SUMMARY_CHARS - 1)}…` : text
}
