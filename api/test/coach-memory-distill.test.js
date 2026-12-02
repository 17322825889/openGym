import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runPipeline } from '../coach/core/pipeline.js';
import { validateDistill } from '../coach/core/distill.js';
import { DISTILL_SCHEMA } from '../coach/core/schemas.js';

const older = '2026-11-21', newer = '2026-11-28';
const session = { d: newer, note: 'I prefer dumbbell rows.' };
const previous = [{ d: older, note: 'I prefer dumbbell rows.' }];
const payload = { source: 'debrief', trainingData: { session, previous } };
const item = { category: 'preference', text: 'Prefers dumbbell rows.', evidence: [older, newer] };
const answer = memories => ({ coach_contract: 1, memories });

async function run(input, replies) {
  let calls = 0;
  const adapter = { spawns: false, async invoke({ schema }) {
    assert.equal(schema, DISTILL_SCHEMA);
    assert.ok(calls < replies.length, 'unexpected provider call');
    return { code: 0, text: JSON.stringify(replies[calls++]) };
  } };
  const result = await runPipeline({ adapter, kind: 'distill', cfg: {}, payload: input });
  assert.equal(calls, replies.length);
  return result;
}

test('debrief distillation uses its own schema and returns only candidate fields', async () => {
  const candidate = { ...item, evidence: [newer, older, newer], status: 'confirmed', id: 'invented' };
  assert.deepEqual(await run(payload, [answer([candidate])]), { ok: true, result: { memories: [item] } });
});

test('a review may return no durable pattern', async () => {
  const review = { source: 'review', trainingData: { window: { workouts: previous } } };
  assert.deepEqual(await run(review, [answer([])]), { ok: true, result: { memories: [] } });
  assert.deepEqual(validateDistill(answer([{ ...item, evidence: [older] }]), review).memories[0].evidence, [older]);
});

test('an unsupported evidence date gets one repair and a second failure stays unusable', async () => {
  const bad = answer([{ ...item, evidence: ['2026-10-01'] }]);
  assert.deepEqual(await run(payload, [bad, answer([item])]), { ok: true, result: { memories: [item] } });
  assert.equal((await run(payload, [bad, bad])).errorClass, 'unusable');
});

test('an already cancelled distillation never calls the provider', async () => {
  const controller = new AbortController();
  controller.abort();
  const adapter = { spawns: true, invoke: () => assert.fail('provider called after cancellation') };
  const result = await runPipeline({ adapter, kind: 'distill', cfg: {}, payload, invokeOpts: { signal: controller.signal } });
  assert.deepEqual(result, { ok: false, errorClass: 'forgotten' });
});

test('a CLI returning invalid output after consent withdrawal gets no repair request', async () => {
  const controller = new AbortController();
  const reply = Promise.withResolvers();
  let calls = 0;
  const adapter = { spawns: true, async invoke() { calls++; return reply.promise; } };
  const pending = runPipeline({ adapter, kind: 'distill', cfg: {}, payload, invokeOpts: { signal: controller.signal } });
  assert.equal(calls, 1);
  controller.abort();
  reply.resolve({ code: 0, text: 'unusable answer' });
  const result = await pending;
  assert.equal(calls, 1);
  assert.deepEqual(result, { ok: false, errorClass: 'forgotten' });
});

test('the whole batch must meet the contract before it can be persisted', () => {
  const invalid = [null, { memories: [] }, answer(null), answer(Array(4).fill(item)),
    ...[null, { ...item, category: 'new' }, { ...item, text: ' ' }, { ...item, text: '字'.repeat(201) },
      { ...item, evidence: [] }, { ...item, evidence: Array(11).fill(older) }].map(x => answer([item, x]))];
  for (const value of invalid) assert.ok(validateDistill(value, payload).errors);
});

test('an invalid calendar date in the input cannot become evidence', () => {
  const badDate = '2026-02-30';
  const review = { source: 'review', trainingData: { window: { workouts: [{ d: badDate }] } } };
  assert.ok(validateDistill(answer([{ ...item, evidence: [badDate] }]), review).errors);
});
