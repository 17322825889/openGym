import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../coach/core/payload.js'
import { validatePlan } from '../coach/core/validate.js'
import { LIB_BY_ID } from '../coach/core/library.js'

const plan = id => ({ routines: [{ name: 'Campus test', ex: [{ id, sets: 3, reps: 10 }] }] })
for (const [template, equipment] of [['dorm', ['body weight']], ['campus', ['body weight', 'barbell', 'bench']]]) {
  test(template + ' respects the final equipment list including accessories', () => {
    const S = { equipProfiles: [{ id: 'g', campusTemplate: template, equipment, accV: 3 }],
      activeEquipId: 'g', equipFilterOn: true, coach: { profile: { equipment: ['dumbbell'] } } }
    const p = build(S, { kind: 'create', handle: 'test' })
    const offered = new Set(p.library.map(ex => ex.id))
    assert.deepEqual(p.coachProfile.equipment, equipment)
    assert.ok(offered.size > 10)
    for (const id of offered) {
      const ex = LIB_BY_ID.get(id)
      assert.ok(equipment.includes(ex.eq))
      assert.ok((ex.needs || []).every(key => equipment.includes(key)))
    }
    const ctx = { offered, equipment, strictEquipment: true }
    assert.equal(validatePlan(plan(p.library[0].id), ctx).ok, true)
    const unavailable = [...LIB_BY_ID.values()].find(e => e.eq === 'dumbbell')
    const pullup = [...LIB_BY_ID.values()].find(e => e.eq === 'body weight' && e.needs?.includes('pull-up bar'))
    for (const ex of [unavailable, pullup]) assert.equal(validatePlan(plan(ex.id), ctx).ok, false)
    delete S.equipProfiles[0].campusTemplate
    assert.equal(build(S, { kind: 'create', handle: 'test' }).strictEquipment, undefined)
  })
}
