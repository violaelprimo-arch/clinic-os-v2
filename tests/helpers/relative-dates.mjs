// Relative date helpers for booking/schedule tests.
//
// Booking logic rejects past dates using the real Africa/Cairo clock, so
// fixtures must never hardcode calendar dates: they silently expire and either
// fail or (worse) pass vacuously. Scenarios are anchored on a future Sunday so
// weekday-based schedules (sunday, monday, ... friday) keep their meaning.

const CAIRO_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Today's date in Africa/Cairo as YYYY-MM-DD. */
export function cairoToday(now = new Date()) {
  return CAIRO_DATE.format(now)
}

/** Adds (or subtracts) whole calendar days to a YYYY-MM-DD string. */
export function addDays(iso, offset) {
  const date = new Date(`${iso}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

/** Weekday index (0 = Sunday) of a YYYY-MM-DD string. */
export function weekdayOf(iso) {
  return new Date(`${iso}T00:00:00.000Z`).getUTCDay()
}

/**
 * First Sunday that is at least `minDaysAhead` days after today in Cairo.
 * The default of 7 keeps day(-1) (the Saturday before) in the future too.
 */
export function futureSunday(minDaysAhead = 7, now = new Date()) {
  let iso = addDays(cairoToday(now), minDaysAhead)
  while (weekdayOf(iso) !== 0) iso = addDays(iso, 1)
  return iso
}

/** A date `count` days before today in Cairo. */
export function daysAgo(count, now = new Date()) {
  return addDays(cairoToday(now), -count)
}
