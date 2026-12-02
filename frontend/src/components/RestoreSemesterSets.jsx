import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { restoreSemester } from '../lib/semester-advice.js'

export default function RestoreSemesterSets({ entry }) {
  const active = useStore(s => s.S.active)
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)
  const date = active?.d
  const rid = entry.rid || active?.routineId || entry.sessionTarget?.id?.split(':').slice(2).join(':')
  if (!rid || !date || active.editingWorkoutId) return null
  function restore() {
    let ok = false
    update(s => { ok = restoreSemester(s, date, rid) })
    toast(ok ? '本训练项已恢复原有组数。' : '未能恢复，请检查原训练项是否仍存在。')
  }
  return <button className="btn tinted sm" type="button" onClick={restore}>恢复原有组数</button>
}
