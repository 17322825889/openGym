import { useState } from 'react'
import { todayISO, uid } from '../lib/format.js'
import { useStore } from '../store/useStore.js'
import { periodTypes, validPeriod, listPeriods } from '../../../api/coach/core/semester-periods.js'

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
  return <details className="card">
    <summary style={{ cursor: 'pointer', padding: '8px 0' }}>学期安排（{rows.length}）</summary>
    <form onSubmit={save} style={{ display: 'grid', gap: 12, marginBlock: 12 }}>
      <label>时段类型 <select value={type} onChange={e => setType(e.target.value)}>{Object.entries(periodTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>开始日期 <input required type="date" value={start} onChange={e => { setStart(e.target.value); if (end === start) setEnd(e.target.value) }} /></label>
      <label>结束日期 <input required type="date" min={start} value={end} onChange={e => setEnd(e.target.value)} /></label>
      <label>备注（可选） <input maxLength={200} value={note} onChange={e => setNote(e.target.value)} /></label>
      <button className="btn" type="submit">添加时段</button>
    </form>
    <div role="status">{trouble ? '连接异常，请恢复连接后确认时段已同步。' : message}</div>
    {!rows.length && <p className="muted">还没有学期时段。</p>}
    {rows.map(([id, p]) => <div key={id} className="row between">
      <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}><strong>{periodTypes[p.type]}</strong><div>{p.start} 至 {p.end}</div>{p.note && <small>{p.note}</small>}</div>
      <button type="button" aria-label={'删除' + periodTypes[p.type] + ' ' + p.start} onClick={() => remove(id)}>删除</button>
    </div>)}
  </details>
}
