import { offsetDay, semesterWindow, periodTypes } from '../../../api/coach/core/semester-periods.js'
import { todayISO } from './format.js'
import { effectiveRoutineIds, modeOf, isPerSide } from './history.js'
import { buildSessionEntries } from './session-start.js'
import { checkTarget, targetsFor } from './session-targets.js'
import { isWarmupRow } from './workout-model.js'

export function semesterDays(S, today = todayISO()) {
  const periods = semesterWindow(S.semesterPeriods, today)
  if (!periods.length) return []
  const dates = []
  for (let offset = 0; offset <= 14; offset++) {
    const date = offsetDay(today, offset)
    const active = periods.filter(p => p.start <= date && date <= p.end)
    if (active.length) dates.push({ date, labels: [...new Set(active.map(p => periodTypes[p.type]))].join('、'),
      reduce: active.some(p => p.type === 'exam' || p.type === 'competition') })
  }
  return dates
}

export function previewSemester(S, date, rid, today = todayISO()) {
  const day = semesterDays(S, today).find(d => d.date === date)
  if (!day || !effectiveRoutineIds(S, date, today).includes(rid)) return null
  if (targetsFor(S, rid, date).length || (date === today && S.active)) return null
  const routine = S.routines.find(r => r.id === rid)
  if (!routine) return null
  const target = { rid, d: date, by: '学期安排', unit: S.unit || 'kg', ex: [] }
  const changes = []
  const entries = buildSessionEntries({ ...S, active: { d: date } }, routine)
  entries.forEach((entry, slot) => {
    const cfg = routine.ex[slot]
    if (isPerSide(cfg) || !['reps', 'time'].includes(modeOf(cfg))) return
    const sets = entry.sets
    if (sets.some(s => s.drops || s.clusters || s.failure || s.amrap)) return
    const work = sets.filter(s => !isWarmupRow(s))
    if (work.length < 2) return
    const rows = sets.filter(s => s !== work.at(-1)).map(s => ({
      w: s.w || 0, ...(modeOf(cfg) === 'time' ? { sec: s.sec } : { r: s.r }),
      ...(isWarmupRow(s) ? { warmup: true } : {}), ...(s.restSec != null ? { rest: s.restSec } : {})
    }))
    target.ex.push({ id: cfg.id, slot, rows })
    changes.push({ id: cfg.id, before: work.length, after: work.length - 1 })
  })
  if (!checkTarget(target, routine, { modeOf, isPerSide }).ok) return null
  return { date, rid, routine: routine.name, labels: day.labels, changes, target }
}

export function applySemester(S, preview, today = todayISO()) {
  const current = previewSemester(S, preview.date, preview.rid, today)
  if (!current || JSON.stringify(current) !== JSON.stringify(preview)) return false
  const key = 'semester:' + preview.date + ':' + preview.rid
  if (S.sessionTargets?.[key]?.used) return false
  S.sessionTargets ??= {}
  S.sessionTargets[key] = { ...current.target, _ts: Date.now() }
  return true
}
