import { useState } from 'react'
import { todayISO, uid } from '../lib/format.js'
import { useStore } from '../store/useStore.js'
import { periodTypes, validPeriod, listPeriods } from '../../../api/coach/core/semester-periods.js'

import SemesterRecovery from './SemesterRecovery.jsx'
import SemesterAdvice from './SemesterAdvice.jsx'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'

export default function SemesterPeriods({ S, update }) {
  const [type, setType] = useState('exam')
  const [start, setStart] = useState(todayISO)
  const [end, setEnd] = useState(todayISO)
  const [note, setNote] = useState('')
  const [message, setMessage] = useState('')
  const trouble = useStore(s => ['offline', 'error', 'auth'].includes(s.sync?.status))
  const rows = listPeriods(S.semesterPeriods)
  function save(event) {
    event.preventDefault()
    const period = { type, start, end, note: note.trim() }
    if (!validPeriod(period)) { setMessage('请检查起止日期，结束日期须等于或晚于开始日期。'); return }
    const id = uid()
    update(s => { (s.semesterPeriods ??= {})[id] = { ...period, _ts: Date.now() } })
    setNote('')
    setMessage('已添加学期时段。')
  }
  function remove(id) {
    update(s => { (s.semesterPeriods ??= {})[id] = { _ts: Date.now() } })
    setMessage('已删除学期时段。')
  }
  return <details className="card semester-card">
    <summary className="row">
      <span className="semester-icon"><Icon name="calendar" /></span>
      <strong className="grow">学期安排</strong>
      <span className="small muted">{rows.length} 个时段</span>
      <span className="semester-chevron"><Icon name="chevronDown" /></span>
    </summary>
    <form className="semester-form" onSubmit={save}>
      <label>时段类型<select className="field" value={type} onChange={e => setType(e.target.value)}>
        {Object.entries(periodTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <div className="semester-dates">
        <label>开始日期<input className="field" required type="date" value={start} onChange={e => { setStart(e.target.value); if (end === start) setEnd(e.target.value) }} /></label>
        <label>结束日期<input className="field" required type="date" min={start} value={end} onChange={e => setEnd(e.target.value)} /></label>
      </div>
      <label>备注（可选）<input className="field" maxLength={200} value={note} onChange={e => setNote(e.target.value)} /></label>
      <Button variant="primary" icon="plus" type="submit">添加时段</Button>
    </form>
    <SemesterRecovery S={S} update={update} />
    <SemesterAdvice S={S} update={update} />
    <div role="status" className="small muted">{trouble ? '连接异常，请恢复连接后确认时段已同步。' : message}</div>
    {!rows.length && <p className="small muted">还没有学期时段。</p>}
    {rows.map(([id, p]) => <div key={id} className="semester-item row between">
      <div className="semester-info">
        <span className="tag acc">{periodTypes[p.type]}</span>
        <div className="small">{p.start === p.end ? p.start : p.start + ' 至 ' + p.end}</div>
        {p.note && <div className="small muted">{p.note}</div>}
      </div>
      <button type="button" className="iconbtn" aria-label={'删除' + periodTypes[p.type] + ' ' + p.start} title="删除时段" onClick={() => remove(id)}><Icon name="trash" /></button>
    </div>)}
  </details>
}
