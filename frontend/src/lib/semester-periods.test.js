import { describe, it, expect } from 'vitest'
import { listPeriods, validPeriodMap, periodTypes } from '../../../api/coach/core/semester-periods.js'
const range = { start: '2026-12-01', end: '2026-12-03', note: '', type: 'exam' }
describe('semester periods', () => {
  it.each(Object.keys(periodTypes))('accepts %s and single days', type => {
    expect(validPeriodMap({ a: { ...range, type, end: range.start } })).toBe(true)
  })
  it('supports legacy profiles and deletion stamps', () => {
    expect(validPeriodMap(undefined)).toBe(true)
    expect(listPeriods({ a: { _ts: 99 } })).toEqual([])
  })
  it.each([{ end: '2026-11-30' }, { start: '2026-02-30' }, { type: 'unknown' }])('rejects invalid ranges', change => {
    expect(validPeriodMap({ a: { ...range, ...change } })).toBe(false)
  })
  it('includes both boundaries and overlapping entries', () => {
    const map = { a: range, b: { ...range, type: 'busy' } }
    for (const day of [range.start, range.end]) expect(listPeriods(map, day)).toHaveLength(2)
    expect(listPeriods(map, '2026-12-04')).toEqual([])
  })
})
