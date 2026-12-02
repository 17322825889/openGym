import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tempData } from './helpers.mjs';
import { validateDistill } from '../coach/core/distill.js';

const dir = tempData();
const { addMemory, listMemory, updateMemory } = await import('../coach/memory-store.js');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const date = '2026-11-21';
const payload = { source: 'debrief', trainingData: { session: { d: date } } };
const candidate = text => ({ category: 'injury', text, evidence: [date] });
const blocked = [
  '医生诊断是肩袖损伤。',
  '诊断结果：半月板撕裂。',
  '醫師診斷為肩袖損傷。',
  'Diagnosis: rotator cuff tear.',
  'My doctor diagnosed me with a rotator cuff tear.',
  '住址（示例路12号），一般在附近训练。',
  '平时从示例路１２号出发晨跑。',
  '每次从示例花园3栋2单元502室出发跑步。',
  'Trains near 123 Example Road.',
  '宿舍：B-301。习惯在晚上训练。',
  '寢室：４０２，通常晚間訓練。',
  '名字：测试甲，偏好晚间训练。'
];
const allowed = [
  '卧推时左肩不适，换中立握后没有不适。',
  '平时在宿舍做徒手训练，有空再去学校健身房。',
  'Left wrist feels sore on heavy rows; neutral grips feel comfortable.',
  'Usually trains at home or at the campus gym.',
  'Ran 3 miles on the road this week.',
  '宿舍：30分钟徒手训练，不用器械。',
  '宿舍：5 组俯卧撑，大约 10 分钟。',
  '宿舍 HIIT 徒手训练，不用器械。',
  '动作名字：哑铃划船，平时愿意多做一组。'
];

test('distillation rejects diagnoses and identifying details as a whole batch', () => {
  for (const text of blocked) {
    const result = validateDistill({ coach_contract: 1, memories: [candidate(allowed[0]), candidate(text)] }, payload);
    assert.ok(result.errors, text);
    assert.ok(!result.memories);
  }
});

test('manual memory creation and editing cannot persist diagnoses or identifying details', () => {
  const uid = 'privacy-edit';
  const { item } = addMemory(uid, candidate(allowed[0]));
  for (const text of blocked) {
    assert.throws(() => addMemory(uid, candidate(text)), { code: 'invalid' }, text);
    assert.throws(() => updateMemory(uid, { id: item.id, text }), { code: 'invalid' }, text);
  }
  assert.deepEqual(listMemory(uid).items, [item]);
});

test('movement symptoms and general training locations remain usable', () => {
  for (const text of allowed) {
    const item = candidate(text);
    assert.deepEqual(validateDistill({ coach_contract: 1, memories: [item] }, payload).memories, [item]);
    assert.equal(addMemory('training-observations', item).item.text, text);
  }
});
