import { offsetDay, semesterWindow, periodTypes } from '../../../api/coach/core/semester-periods.js'
import { todayISO } from './format.js'
import { effectiveRoutineIds, modeOf, isPerSide } from './history.js'
import { buildSessionEntries } from './session-start.js'
import { checkTarget, targetsFor } from './session-targets.js'
import { applyAdapt } from './coach-adapt.js'
import { hasCompletedWork, isWarmupRow } from './workout-model.js'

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

function runningRoutine(active, date, rid) {
  if (!active || active.editingWorkoutId || active.d !== date) return false
  return active.routineId === rid || active.routineIds?.includes(rid) || active.entries?.some(e => e.rid === rid)
}

function livePreview(active, routine, day) {
  const changes = []
  const edits = []
  const single = (active.routineIds?.length || 1) === 1
  for (const [i, entry] of (active.entries || []).entries()) {
    if (entry.rid !== routine.id && !(single && !entry.rid && routine.ex.some(cfg => cfg.id === entry.id))) continue
    const work = entry.sets.filter(row => !isWarmupRow(row))
    const remaining = work.filter(row => !hasCompletedWork(row)).length
    if (work.length < 2 || !remaining || remaining > 11) continue
    changes.push({ id: entry.id, before: work.length, after: work.length - 1 })
    edits.push({ id: 'slot-' + i, type: 'sets', entry: i, exId: entry.id, sets: remaining - 1 })
  }
  if (!edits.length) return null
  return { date: day.date, rid: routine.id, routine: routine.name, labels: day.labels, changes,
    adapt: { kind: 'adapt', activeId: active.id, changes: edits } }
}

export function semesterBlockReason(S, date, rid) {
  if (runningRoutine(S.active, date, rid)) return '本次训练没有可再减少的未完成工作组。已记录的组和热身组会保留。'
  const key = 'semester:' + date + ':' + rid
  if (S.sessionTargets?.[key]?.used) return '这次学期减量目标已经用于已完成的训练。'
  if (targetsFor(S, rid, date).some(t => t.id !== key)) return '这一天的这项训练已有其他单次处方，请先查看原目标。'
  return '这项训练没有可减的多组动作。每个动作至少保留一组，预览支持常规计次和计时动作。'
}

export function previewSemester(S, date, rid, today = todayISO()) {
  const day = semesterDays(S, today).find(d => d.date === date)
  if (!day || !effectiveRoutineIds(S, date, today).includes(rid)) return null
  const routine = S.routines.find(r => r.id === rid)
  if (!routine) return null
  if (runningRoutine(S.active, date, rid)) return livePreview(S.active, routine, day)
  const key = 'semester:' + date + ':' + rid
  if (S.sessionTargets?.[key]?.used || targetsFor(S, rid, date).some(t => t.id !== key)) return null
  const target = { rid, d: date, by: '学期安排', unit: S.unit || 'kg', ex: [] }
  const changes = []
  const entries = buildSessionEntries({ ...S, active: { d: date } }, routine)
  entries.forEach((entry, slot) => {
    const cfg = routine.ex[slot]
    if (isPerSide(cfg) || !['reps', 'time'].includes(modeOf(cfg))) return
    const sets = entry.sets
    if (sets.some(s => s.drops?.length || s.clusters?.length || s.failure || s.amrap)) return
    const work = sets.filter(s => !isWarmupRow(s))
    if (work.length < 2) return
    const rows = sets.filter(s => s !== work.at(-1)).map(s => ({
      w: s.w || 0, ...(modeOf(cfg) === 'time' ? { sec: s.sec } : { r: s.r }),
      ...(isWarmupRow(s) ? { warmup: true } : {}), ...(s.restSec != null ? { rest: s.restSec } : {})
    }))
    const item = { id: cfg.id, slot, rows }
    if (!checkTarget({ ...target, ex: [item] }, routine, { modeOf, isPerSide }).ok) return
    target.ex.push(item)
    changes.push({ id: cfg.id, before: work.length, after: work.length - 1 })
  })
  // Keep earlier reductions for slots already down to one work set.
  const prior = S.sessionTargets?.[key]
  if (changes.length && prior) {
    for (const item of prior.ex || []) {
      if (!target.ex.some(next => next.slot === item.slot)) target.ex.push(item)
    }
  }
  if (!changes.length || !checkTarget(target, routine, { modeOf, isPerSide }).ok) return null
  return { date, rid, routine: routine.name, labels: day.labels, changes, target }
}

export function applySemester(S, preview, today = todayISO()) {
  const current = previewSemester(S, preview.date, preview.rid, today)
  if (!current || JSON.stringify(current) !== JSON.stringify(preview)) return false
  if (current.adapt) {
    const edits = current.adapt.changes
    const originals = edits.map(edit => {
      const entry = S.active.entries[edit.entry]
      if (entry.semesterOriginalRows || entry.sessionTarget?.id?.startsWith('semester:') || entry.semesterAdjusted) return null
      return entry.sets.filter(row => !isWarmupRow(row)).map(row => JSON.parse(JSON.stringify(row)))
    })
    const { applied } = applyAdapt(S, current.adapt, edits.map(c => c.id))
    for (const [i, edit] of edits.entries()) {
      if (!applied.includes(edit.id)) continue
      const entry = S.active.entries[edit.entry]
      if (originals[i]) entry.semesterOriginalRows = originals[i]
      entry.semesterAdjusted = true
    }
    return applied.length > 0
  }
  const key = 'semester:' + preview.date + ':' + preview.rid
  if (S.sessionTargets?.[key]?.used) return false
  S.sessionTargets ??= {}
  S.sessionTargets[key] = { ...current.target, _ts: Date.now() }
  return true
}

function adjustedEntries(S, date, rid) {
  const active = S.active
  if (!active || active.editingWorkoutId || active.d !== date) return []
  const key = 'semester:' + date + ':' + rid
  return active.entries.filter(e => e.sessionTarget?.id === key ||
    (e.semesterAdjusted && (e.rid || active.routineId) === rid))
}

export function canRestoreSemester(S, date, rid) {
  const target = S.sessionTargets?.['semester:' + date + ':' + rid]
  return !!(target?.rid === rid && !target.used && !target.off) || adjustedEntries(S, date, rid).length > 0
}

export function restoreSemester(S, date, rid) {
  if (!rid || !canRestoreSemester(S, date, rid)) return false
  const key = 'semester:' + date + ':' + rid
  const routine = S.routines.find(r => r.id === rid)
  const entries = adjustedEntries(S, date, rid)
  // Sessions opened before restoration was available have no saved row list.
  const baseline = routine && entries.some(e => !e.semesterOriginalRows)
    ? buildSessionEntries({ ...S, sessionTargets: {} }, routine) : []
  const originals = entries.map(entry => {
    if (entry.semesterOriginalRows) return entry.semesterOriginalRows
    const siblings = S.active.entries.filter(e => (e.rid || S.active.routineId) === rid && e.id === entry.id)
    return baseline.filter(e => e.id === entry.id)[Math.max(0, siblings.indexOf(entry))]?.sets.filter(row => !isWarmupRow(row))
  })
  if (originals.some(rows => !rows)) return false
  entries.forEach((entry, i) => {
    const count = entry.sets.filter(row => !isWarmupRow(row)).length
    const missing = originals[i].length - count
    if (missing > 0) {
      const available = originals[i].filter(row => !hasCompletedWork(row))
      for (const row of available.slice(-missing)) entry.sets.push(JSON.parse(JSON.stringify(row)))
    }
    if (entry.sessionTarget?.id === key) delete entry.sessionTarget
    delete entry.semesterAdjusted
    delete entry.semesterOriginalRows
  })
  if (S.sessionTargets?.[key]?.rid === rid && !S.sessionTargets[key].used) {
    S.sessionTargets[key] = { _ts: Math.max(Date.now(), (S.sessionTargets[key]._ts || 0) + 1) }
  }
  return true
}
