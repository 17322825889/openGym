// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { it, expect } from 'vitest'
import { todayISO } from '../lib/format.js'
import { offsetDay } from '../../../api/coach/core/semester-periods.js'
import SemesterRecovery from './SemesterRecovery.jsx'

it('shows the first review automatically, defers without writing, and persists confirmation', () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const d = offsetDay(todayISO(), -1)
  const S = { routines: [], week: {}, dayPlan: {}, workouts: [], semesterPeriods: {
    exam: { type: 'exam', start: d, end: d, note: '' }
  } }
  const host = document.createElement('div')
  const root = createRoot(host)
  const reviewAt = Date.now()
  const render = () => root.render(<SemesterRecovery S={S} reviewAt={reviewAt} update={mut => { mut(S); render() }} />)
  const click = label => act(() => [...host.querySelectorAll('button')].find(b => b.textContent.includes(label)).click())
  try {
    act(render)
    expect(host.textContent).toContain('考试周已于')
    click('稍后处理')
    expect(S.semesterPeriods.exam.recoveryConfirmedEnd).toBeUndefined()
    click('复盘已结束')
    click('确认恢复安排')
    expect(host.textContent).toContain('已确认恢复安排')
    expect(host.querySelector('button')).toBeNull()
  } finally { act(() => root.unmount()) }
})
