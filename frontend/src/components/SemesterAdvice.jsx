import { useState } from 'react'
import { effectiveRoutineIds } from '../lib/history.js'
import { exTitle } from '../lib/coach.js'
import { canRestoreSemester, restoreSemester, semesterDays, semesterBlockReason, previewSemester, applySemester } from '../lib/semester-advice.js'
import { Button } from './ui.jsx'

export default function SemesterAdvice({ S, update }) {
  const [selected, select] = useState('')
  const [preview, show] = useState(null)
  const [message, report] = useState('')
  const days = semesterDays(S)
  if (!days.length) return null
  const day = days.find(d => d.date === selected) || days[0]
  const routines = effectiveRoutineIds(S, day.date).map(id => S.routines.find(r => r.id === id)).filter(Boolean)
  function inspect(routine) {
    const next = previewSemester(S, day.date, routine.id)
    show(next)
    report(next ? '' : semesterBlockReason(S, day.date, routine.id))
  }
  function confirm() {
    let ok = false
    update(s => { ok = applySemester(s, preview) })
    show(null)
    report(ok ? '已应用到所选日期的这次训练。' : '安排已变化，请重新预览。')
  }
  return <section className="card semester-form">
    <strong>学期训练建议</strong>
    <label>训练日期<select className="field" value={day.date} onChange={e => { select(e.target.value); show(null); report('') }}>
      {days.map(d => <option key={d.date} value={d.date}>{d.date} · {d.labels}</option>)}
    </select></label>
    <div className="small muted">{day.reduce ? day.labels + '期间，建议本次训练的多组动作各少做一组，留出更多时间。' : day.labels + '期间可按当天可用时间训练，时间紧张时可预览单次减量。'}</div>
    {!routines.length && <span className="small muted">这一天没有已安排的训练。</span>}
    {routines.map(r => <div key={r.id} className="semester-form"><Button variant="tinted" onClick={() => inspect(r)}>预览 · {r.name}</Button>
      {canRestoreSemester(S, day.date, r.id) && <Button onClick={() => {
        let restored = false
        update(s => { restored = restoreSemester(s, day.date, r.id) })
        show(null)
        report(restored ? r.name + ' 已恢复原有组数。' : '当前安排已变化，请重新查看。')
      }}>恢复原有组数 · {r.name}</Button>}
    </div>)}
    {preview && <div className="semester-form">
      <strong>{preview.date} · {preview.routine}</strong>
      {preview.changes.map((c, i) => <span key={i}>{exTitle(c.id)} · {c.before} → {c.after} 组</span>)}
      <Button variant="primary" onClick={confirm}>仅应用到本次训练</Button>
      <Button onClick={() => { show(null); report('已取消本次调整。') }}>取消</Button>
    </div>}
    {message && <div className="small muted" role="status">{message}</div>}
  </section>
}
