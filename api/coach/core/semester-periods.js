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
