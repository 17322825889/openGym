import { buildCombinedEntries } from './session-merge.js'
import { expect, it } from 'vitest'
import { build } from '../../../api/coach/core/payload.js'
import { semesterDays, previewSemester, applySemester, canRestoreSemester, restoreSemester } from './semester-advice.js'
import { buildSessionEntries } from './session-start.js'
const day = '2026-12-02'
const period = (type, start, end) => ({ type, start, end, note: 'private note' })
const make = () => ({
  unit: 'kg', workouts: [], routines: [{ id: 'r', name: 'Upper', ex: [{ id: '0025', weight: 55, reps: 10, sets: 3 }] }],
  dayPlan: {}, week: { 3: ['r'] }, reminder: { tz: 'Asia/Shanghai' },
  semesterPeriods: { a: period('exam', '2026-11-30', day), b: period('competition', day, day),
    c: period('busy', '2026-12-16', '2026-12-17'), d: period('holiday', '2026-12-17', '2026-12-20'),
    e: period('exam', '2026-11-20', '2026-12-01') }
})
it.each(['create', 'review'])('passes only intersecting types and dates to %s', kind => {
  const S = make()
  const opts = { handle: 'test', kind, now: Date.parse('2026-12-01T18:00:00Z') }
  const p = build(S, opts)
  expect(p.meta.today).toBe(day)
  expect(p.semesterPeriods.map(x => x.type)).toEqual(['exam', 'competition', 'busy'])
  expect(JSON.stringify(p)).not.toContain('private note')
  delete S.semesterPeriods
  expect(build(S, opts)).not.toHaveProperty('semesterPeriods')
})
it('previews without writing, confirms once, changes only the selected session', () => {
  const S = make()
  const before = structuredClone(S)
  expect(semesterDays(S, day)[0].labels).toBe('考试周、比赛周')
  const p = previewSemester(S, day, 'r', day)
  expect(p.changes[0]).toMatchObject({ before: 3, after: 2 })
  expect(S).toEqual(before)
  expect(applySemester(S, p, day)).toBe(true)
  expect(applySemester(S, p, day)).toBe(false)
  for (const [d, count] of [[day, 2], ['2026-12-09', 3]]) {
    expect(buildSessionEntries({ ...S, active: { d } }, S.routines[0])[0].sets.filter(s => !s.warmup)).toHaveLength(count)
  }
  expect(S.routines).toEqual(before.routines)
  expect(S.week).toEqual(before.week)
})
it('rejects a stale preview when the session or underlying period changes', () => {
  const S = make()
  const p = previewSemester(S, day, 'r', day)
  S.routines[0].ex[0].sets = 4
  expect(applySemester(S, p, day)).toBe(false)
  S.semesterPeriods = {}
  expect(applySemester(S, p, day)).toBe(false)
  expect(S.sessionTargets).toBeUndefined()
})

import { buildStarterPlan } from './starter.js'
it('allows each PPL starter routine on the same exam day', () => {
  const S = make()
  S.routines = buildStarterPlan('ppl').routines
  S.week = { 3: S.routines.map(r => r.id) }
  for (const r of S.routines) {
    const p = previewSemester(S, day, r.id, day)
    expect(p?.changes.length, r.name).toBeGreaterThan(0)
  }
})
it('can reduce again with a new preview and leaves at least one working set', () => {
  const S = make()
  for (const n of [3, 2]) {
    const p = previewSemester(S, day, 'r', day)
    expect(p.changes[0].before).toBe(n)
    expect(applySemester(S, p, day)).toBe(true)
  }
  expect(previewSemester(S, day, 'r', day)).toBeNull()
})
it('allows other scheduled routines during a workout and preserves logged rows when reducing the active routine', () => {
  const S = make()
  S.active = { id: 'active', d: day, routineId: 'other', entries: [] }
  expect(previewSemester(S, day, 'r', day)).toBeTruthy()
  S.active.routineId = 'r'
  const logged = { w: 55, r: 8, done: true }
  S.active.entries = [{ id: '0025', rid: 'r', sets: [logged, { r: 8 }, { r: 8 }] }]
  const p = previewSemester(S, day, 'r', day)
  expect(applySemester(S, p, day)).toBe(true)
  expect(S.active.entries[0].sets).toEqual([logged, { r: 8 }])
  expect(S.routines[0].ex[0].sets).toBe(3)
})

it('starts a combined Pull + Leg workout with exactly the confirmed Pull sets', () => {
  const S = make()
  const [, pull, leg] = buildStarterPlan('ppl').routines
  S.routines = [pull, leg]
  S.week = { 3: [pull.id, leg.id] }
  const preview = previewSemester(S, day, pull.id, day)
  expect(applySemester(S, preview, day)).toBe(true)
  const { entries } = buildCombinedEntries({ ...S, active: { d: day } }, S.week[3])
  const firstPull = entries.find(e => e.rid === pull.id)
  expect(firstPull.sets.filter(s => !s.warmup)).toHaveLength(3)
  expect(firstPull.planned.sets).toBe(4)
  expect(entries.find(e => e.rid === leg.id).sets.filter(s => !s.warmup)).toHaveLength(4)
})

it('can restore before starting, then preview the original workload again', () => {
  const S = make()
  const p = previewSemester(S, day, 'r', day)
  expect(applySemester(S, p, day)).toBe(true)
  expect(canRestoreSemester(S, day, 'r')).toBe(true)
  expect(restoreSemester(S, day, 'r')).toBe(true)
  expect(canRestoreSemester(S, day, 'r')).toBe(false)
  expect(previewSemester(S, day, 'r', day)).toEqual(p)
})
it.each([true, false])('restores running sets without changing a logged row, saved originals %s', saved => {
  const S = make()
  applySemester(S, previewSemester(S, day, 'r', day), day)
  S.active = { id: 'active', d: day, routineId: 'r', entries: [] }
  S.active.entries = buildCombinedEntries(S, ['r']).entries
  const e = S.active.entries[0]
  if (!saved) delete e.semesterOriginalRows
  Object.assign(e.sets[0], { done: true, w: 44, r: 7 })
  const logged = structuredClone(e.sets[0])
  expect(e.sets).toHaveLength(2)
  expect(restoreSemester(S, day, 'r')).toBe(true)
  expect(e.sets).toHaveLength(3)
  expect(e.sets[0]).toEqual(logged)
  expect(e.sets[2].done).toBeFalsy()
  expect(restoreSemester(S, day, 'r')).toBe(false)
})
it('restores repeated in-workout reductions to the pre-adjustment count', () => {
  const S = make()
  S.active = { id: 'active', d: day, routineId: 'r', entries: [] }
  S.active.entries = buildCombinedEntries(S, ['r']).entries
  for (let i = 0; i < 2; i++) applySemester(S, previewSemester(S, day, 'r', day), day)
  expect(S.active.entries[0].sets).toHaveLength(1)
  expect(restoreSemester(S, day, 'r')).toBe(true)
  expect(S.active.entries[0].sets).toHaveLength(3)
})
