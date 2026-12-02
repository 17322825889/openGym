// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { todayISO } from '../lib/format.js'
import SemesterAdvice from './SemesterAdvice.jsx'

it('displays the affected date and allows cancelling before confirming a one-session change', () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const d = todayISO()
  const S = { workouts: [], unit: 'kg', week: {}, dayPlan: { [d]: 'r' },
    routines: [{ id: 'r', name: 'Upper', ex: [{ id: '0025', weight: 50, reps: 8, sets: 3 }] }],
    semesterPeriods: { a: { start: d, end: d, type: 'exam', note: '' } } }
  const host = document.createElement('div')
  const root = createRoot(host)
  const click = label => act(() => [...host.querySelectorAll('button')].find(b => b.textContent.includes(label)).click())
  try {
    act(() => root.render(<SemesterAdvice S={S} update={mut => mut(S)} />))
    expect(host.textContent).toContain(d + ' · 考试周')
    click('预览')
    expect(host.textContent).toContain('3 → 2 组')
    click('取消')
    expect(S.sessionTargets).toBeUndefined()
    click('预览')
    click('仅应用到本次训练')
    expect(Object.values(S.sessionTargets)).toHaveLength(1)
    expect(S.routines[0].ex[0].sets).toBe(3)
  } finally { act(() => root.unmount()) }
})
