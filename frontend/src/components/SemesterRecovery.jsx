import { useState } from 'react'
import { periodTypes } from '../../../api/coach/core/semester-periods.js'
import { todayISO, isoOf } from '../lib/format.js'
import { recoveryPreview, confirmRecovery } from '../lib/semester-recovery.js'
import { Button } from './ui.jsx'

const names = types => [...new Set(types.map(type => periodTypes[type]))].join('、')

export default function SemesterRecovery({ S, update, reviewAt }) {
  const [opened, open] = useState(false)
  const [hidden, hide] = useState(null)
  const [message, report] = useState('')
  const today = todayISO()
  const manual = reviewAt === undefined
  const reviewDay = manual ? today : reviewAt ? isoOf(new Date(reviewAt)) : ''
  const preview = reviewDay && recoveryPreview(S, today, reviewDay)
  if (!preview) return message ? <p className="small muted" role="status">{message}</p> : null
  if ((manual && !opened) || (!manual && hidden === reviewAt)) {
    return <Button variant="tinted" icon="calendar" onClick={() => { open(true); hide(null); report('') }}>复盘已结束的学期时段</Button>
  }
  function confirm() {
    let ok = false
    update(s => { ok = confirmRecovery(s, preview, todayISO(), manual ? todayISO() : reviewDay) })
    report(ok ? '已标记为已读。' : '安排已更新，请重新查看恢复建议。')
  }
  const { next } = preview
  return <section className="card semester-form">
    <strong>恢复常规训练</strong>
    {preview.ended.map(p => <div key={p.id}>{periodTypes[p.type]}已于 {p.end} 结束。</div>)}
    {!!preview.active.length && <div>今天仍处于{names(preview.active)}，继续按该时段安排。</div>}
    <div>{preview.recentCount ? '近 14 天已记录 ' + preview.recentCount + ' 次训练，最近一次为 ' + preview.lastTraining + '。结合最近一次完成情况恢复常规训练。' : '近 14 天没有训练记录，建议恢复时先核对原计划的组数和重量。'}</div>
    <div>{next ? next.date + ' · ' + next.routines.join(' + ') + (next.limits.length ? '：保留' + names(next.limits) + '的安排。' : '：按当前常规计划训练。') : '接下来两周尚无已排定的训练。'}</div>
    <Button variant="primary" onClick={confirm}>已了解恢复建议</Button>
    <Button onClick={() => { open(false); hide(reviewAt); report('') }}>稍后处理</Button>
    {message && <span role="status">{message}</span>}
  </section>
}
