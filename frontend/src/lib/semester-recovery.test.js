import { describe, it, expect } from 'vitest'
import { build } from '../../../api/coach/core/payload.js'
import { confirmRecovery, recoveryPreview } from './semester-recovery.js'
const today = '2026-12-02'
const make = () => ({
  semesterPeriods: {
    exam: { type: 'exam', start: '2026-11-29', end: '2026-12-01', note: 'private' },
    match: { type: 'competition', start: '2026-12-01', end: '2026-12-03', note: '' }
  },
  routines: [{ id: 'r', name: 'Pull', ex: [] }], week: { 3: ['r'] }, dayPlan: {},
  workouts: [{ d: '2026-12-01', entries: [] }],
  sessionTargets: { preserved: { d: today, rid: 'r', by: 'trainer' } }
})
describe('post-period review', () => {
  it('starts on the day after the inclusive end, never on an older review', () => {
    const S = make()
    expect(recoveryPreview(S, '2026-12-01')).toBeNull()
    expect(recoveryPreview(S, today, '2026-12-01')).toBeNull()
    expect(recoveryPreview(S, today).ended.map(p => p.id)).toEqual(['exam'])
  })
  it.each(['2026-12-01', today])('retains an overlapping or consecutive competition starting %s', start => {
    const S = make()
    S.semesterPeriods.match.start = start
    const before = structuredClone(S)
    const p = recoveryPreview(S, today)
    expect(p.active).toEqual(['competition'])
    expect(p.next).toEqual({ date: today, routines: ['Pull'], limits: ['competition'] })
    expect(p.lastTraining).toBe('2026-12-01')
    expect(S).toEqual(before)
    expect(confirmRecovery(S, p, today)).toBe(true)
    expect(S.week).toEqual(before.week)
    expect(S.routines).toEqual(before.routines)
    expect(S.sessionTargets).toEqual(before.sessionTargets)
    expect(S.semesterPeriods.match).toEqual(before.semesterPeriods.match)
    expect(recoveryPreview(S, today)).toBeNull()
    expect(confirmRecovery(S, p, today)).toBe(false)
    expect(recoveryPreview(S, '2026-12-04').ended.map(x => x.id)).toEqual(['match'])
  })
  it('uses the latest normal schedule and rejects a preview after a manual change', () => {
    const S = make()
    delete S.semesterPeriods.match
    const p = recoveryPreview(S, today)
    expect(p.next.limits).toEqual([])
    S.routines[0].name = 'Updated routine'
    expect(confirmRecovery(S, p, today)).toBe(false)
    expect(recoveryPreview(S, today).next.routines).toEqual(['Updated routine'])
  })
  it('sends expired constraints only as recovery context in reviews, using the local day', () => {
    const S = make()
    const opts = { handle: 'test', now: Date.parse('2026-12-01T17:00:00Z'), timeZone: 'Asia/Shanghai' }
    const p = build(S, { ...opts, kind: 'review' })
    expect(p.endedSemesterPeriods).toEqual([{ type: 'exam', start: '2026-11-29', end: '2026-12-01' }])
    expect(p.semesterPeriods.map(x => x.type)).toEqual(['competition'])
    expect(build(S, { ...opts, kind: 'create' })).not.toHaveProperty('endedSemesterPeriods')
    confirmRecovery(S, recoveryPreview(S, today), today)
    expect(build(S, { ...opts, kind: 'review' })).not.toHaveProperty('endedSemesterPeriods')
  })
})
