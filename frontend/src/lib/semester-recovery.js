import { endedForReview, listPeriods, offsetDay } from '../../../api/coach/core/semester-periods.js'
import { effectiveRoutineIds } from './history.js'
import { todayISO } from './format.js'

export function recoveryPreview(S, today = todayISO(), reviewDay = today) {
  const ended = endedForReview(S.semesterPeriods, reviewDay < today ? reviewDay : today)
    .map(([id, { type, start, end }]) => ({ id, type, start, end }))
  if (!ended.length) return null
  const active = listPeriods(S.semesterPeriods, today).map(([, p]) => p.type)
  const recent = (S.workouts || []).map(w => w.d).filter(d => d >= offsetDay(today, -13) && d <= today).sort()
  let next = null
  for (let i = 0; i <= 14 && !next; i++) {
    const date = offsetDay(today, i)
    const ids = effectiveRoutineIds(S, date, today)
    if (ids.length) {
      next = { date, routines: ids.map(id => S.routines.find(r => r.id === id)?.name),
        limits: listPeriods(S.semesterPeriods, date).map(([, p]) => p.type) }
    }
  }
  return { today, ended, active, next, recentCount: recent.length, lastTraining: recent.at(-1) || null }
}

export function confirmRecovery(S, shown, today = todayISO(), reviewDay = today) {
  if (!shown || JSON.stringify(recoveryPreview(S, today, reviewDay)) !== JSON.stringify(shown)) return false
  for (const { id, end } of shown.ended) {
    const period = S.semesterPeriods[id]
    S.semesterPeriods[id] = { ...period, recoveryConfirmedEnd: end, _ts: Math.max(Date.now(), (period._ts || 0) + 1) }
  }
  return true
}
