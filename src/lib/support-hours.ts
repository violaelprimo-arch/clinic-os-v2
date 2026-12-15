export const supportDays = {
  ar: ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'],
  en: ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
}

export const defaultSupportHours = { first: 0, last: 5, start: '09:00', end: '22:00', allDay: false }
export type SupportHours = typeof defaultSupportHours

export function formatSupportHours(hours: SupportHours = defaultSupportHours, ar: boolean) {
  const { first, last, start, end, allDay } = hours
  const days = ar ? supportDays.ar : supportDays.en
  const range = (last + 1) % 7 === first
    ? (ar ? 'يوميًا' : 'Every day')
    : first === last ? days[first] : days[first] + (ar ? ' إلى ' : ' to ') + days[last]
  if (allDay) return range + (ar ? ' على مدار 24 ساعة' : ' (24 hours)')
  if (!start || !end || start === end) return ar ? 'راجع أوقات البداية والنهاية' : 'Check start and end times'
  function time(value: string) {
    const [hh, mm] = value.split(':')
    const hour = Number(hh)
    const suffix = hour < 12 ? (ar ? 'ص' : 'AM') : (ar ? 'م' : 'PM')
    return String(hour % 12 || 12).padStart(2, '0') + ':' + mm + ' ' + suffix
  }
  const next = end < start ? (ar ? ' من اليوم التالي' : ' next day') : ''
  return range + ' (' + time(start) + ' - ' + time(end) + next + ')'
}
