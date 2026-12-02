import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../coach/core/payload.js';
import { sampleState } from './helpers.mjs';

const handle = 'h'.repeat(16);
const evidence = ['2026-07-20'];
function record(text, overrides = {}) {
  return {
    category: 'preference', text, evidence, status: 'confirmed', source: 'debrief',
    createdAt: 1, updatedAt: 2, ...overrides
  };
}

for (const kind of ['create', 'review', 'debrief', 'ask', 'adapt']) {
  test(kind + ' sends only the confirmed training memory and its evidence', () => {
    const text = 'Neutral grips feel comfortable.';
    const memories = [
      record(text, { id: 'mem_0123456789ab', uid: 'private-owner', internalNote: 'private-note' }),
      record('unconfirmed observation', { status: 'pending', updatedAt: 3 }),
      record('missing confirmation', { status: undefined })
    ];
    const p = build(sampleState(), { kind, handle, workoutId: 'w1', memories });
    assert.deepEqual(p.longTermMemory, [{ category: 'preference', text, evidence }]);
    const serialized = JSON.stringify(p);
    for (const excluded of ['private-owner', 'private-note', 'mem_0123456789ab',
      'unconfirmed observation', 'missing confirmation']) assert.ok(!serialized.includes(excluded));
  });
}

test('empty memory and client-supplied memory leave the existing payload intact', () => {
  const state = sampleState();
  const forged = [record('forged client observation')];
  const altered = { ...state, memories: forged, longTermMemory: forged,
    coach: { ...state.coach, memory: forged, memories: forged, longTermMemory: forged,
      profile: { ...state.coach.profile, memory: forged } } };
  const opts = { kind: 'review', handle, now: Date.UTC(2026, 6, 20) };
  const baseline = build(state, opts);
  assert.ok(!Object.hasOwn(baseline, 'longTermMemory'));
  for (const memories of [undefined, [], [record('unconfirmed', { status: 'pending' })]]) {
    assert.deepEqual(build(altered, { ...opts, memories }), baseline);
  }
});

test('the twenty most recently updated confirmed records win regardless of storage order', () => {
  const records = Array.from({ length: 23 }, (_, i) =>
    record('Routine ' + i, { updatedAt: 100 + i, createdAt: 30 - i }));
  const pending = record('New pending record', { status: 'pending', updatedAt: 200 });
  const p = build(sampleState(), { kind: 'review', handle, memories: [...records, pending] });
  assert.deepEqual(p.longTermMemory.map(item => item.text),
    records.slice(-20).reverse().map(item => item.text));
});

test('the 2000-character budget counts Unicode code points and keeps complete records', () => {
  const recent = Array.from({ length: 10 }, (_, i) =>
    record('💪'.repeat(198) + i, { updatedAt: 20 - i }));
  // Ten records of 199 code points leave room for a complete ten-character observation.
  const overflow = record('Train twice on Tuesdays.', { updatedAt: 9 });
  const exactFit = record('Rows first', { updatedAt: 8 });
  const noRoom = record('X', { updatedAt: 7 });
  const p = build(sampleState(), {
    kind: 'ask', handle, memories: [noRoom, exactFit, overflow, ...recent]
  });
  assert.deepEqual(p.longTermMemory.map(item => item.text), [...recent, exactFit].map(item => item.text));
  assert.equal(p.longTermMemory.reduce((count, item) => count + [...item.text].length, 0), 2000);
});

test('private text and malformed evidence are dropped while valid manual observations survive', () => {
  const manual = record('Likes short sessions.', { source: 'manual', evidence: [] });
  const bad = [
    record('Email user@example.invalid for coaching.'),
    record('False date', { evidence: ['2026-02-30'] }),
    record('Unstructured evidence', { evidence: '2026-07-20' }),
    record('Embedded private detail', { evidence: [...evidence, { uid: 'private-owner' }] }),
    record('Too many dates', { evidence: Array.from({ length: 11 }, (_, i) => '2026-07-' + (10 + i)) }),
    record('No training evidence', { evidence: [] }),
    record('Unknown category', { category: 'private-notes' }),
    record('x'.repeat(201))
  ];
  const opts = { kind: 'debrief', handle, workoutId: 'w1' };
  assert.ok(!Object.hasOwn(build(sampleState(), { ...opts, memories: bad }), 'longTermMemory'));
  assert.deepEqual(build(sampleState(), { ...opts, memories: [...bad, manual] }).longTermMemory,
    [{ category: manual.category, text: manual.text, evidence: [] }]);
});

test('confirmed legacy records omit personal name and dorm labels while exercise names and settings survive', () => {
  const safe = record('动作名字：哑铃划船，常在宿舍训练。');
  const memories = [record('宿舍：B-301。'), record('名字：测试甲。'), safe];
  const p = build(sampleState(), { kind: 'ask', handle, memories });
  assert.deepEqual(p.longTermMemory, [{ category: safe.category, text: safe.text, evidence }]);
});
