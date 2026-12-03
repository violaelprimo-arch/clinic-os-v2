/**
 * Keep default service cards consistent across the public clinic page and
 * the owner's unsaved responsive preview. An explicit empty services array
 * still means there are no configured services.
 */
export function getPublicBookingServices(
  clinic: { services?: unknown } | null,
  isRtl: boolean,
): any[] {
  if (Array.isArray(clinic?.services)) return clinic.services
  return [
    { id: '1', name: isRtl ? 'كشف عام' : 'General Exam', price: 250 },
    { id: '2', name: isRtl ? 'استشارة' : 'Consultation', price: 100 },
    { id: '3', name: isRtl ? 'كشف مستعجل' : 'Urgent Exam', price: 400 },
  ]
}
