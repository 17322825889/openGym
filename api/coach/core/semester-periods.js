export const periodTypes = { exam: '考试周', holiday: '假期', competition: '比赛周', busy: '繁忙日' }

function calendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value
}

export function validPeriod(p) {
  return !!p && Object.hasOwn(periodTypes, p.type) && calendarDate(p.start) &&
    calendarDate(p.end) && p.start <= p.end && typeof p.note === 'string' && p.note.length <= 200
}

export function validPeriodMap(map) {
  if (map === undefined) return true
  if (!map || typeof map !== 'object' || Array.isArray(map)) return false
  return Object.entries(map).every(([id, p]) => /^[a-z0-9-]{1,64}$/i.test(id) &&
    (validPeriod(p) || (p && Object.keys(p).length === 1 && Number.isFinite(p._ts))))
}

export function listPeriods(map, day) {
  return Object.entries(map || {}).filter(([, p]) => validPeriod(p) && (!day || (p.start <= day && day <= p.end)))
    .sort(([id, a], [other, b]) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || id.localeCompare(other))
}

export function offsetDay(day, offset) {
  const date = new Date(day + 'T12:00:00Z')
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export function semesterWindow(map, today) {
  const end = offsetDay(today, 14)
  return listPeriods(map).filter(([, p]) => p.start <= end && p.end >= today)
    .map(([, { type, start, end }]) => ({ type, start, end }))
}

export function semesterToday(now, tz) {
  try {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  } catch {
    return new Date(now).toISOString().slice(0, 10)
  }
}

// Keep the acknowledgement with its period so the existing per-entry sync and deletion stamps apply.
export function endedForReview(map, reviewDay) {
  return listPeriods(map).filter(([, p]) => p.end < reviewDay && p.recoveryConfirmedEnd !== p.end)
}
