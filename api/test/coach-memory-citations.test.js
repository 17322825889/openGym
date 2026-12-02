import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from '../coach/core/payload.js';
import { runPipeline } from '../coach/core/pipeline.js';
import { hasUnverifiedMemoryClaim } from '../coach/core/memory-attribution.js';
import { sampleState } from './helpers.mjs';

const rest = {
  category: 'preference', text: 'Prefers a longer rest between heavy sets.',
  evidence: ['2026-05-08', '2026-05-15'], status: 'confirmed', source: 'review', updatedAt: 3
};
const grip = {
  category: 'preference', text: 'Prefers a neutral grip for rows.',
  evidence: ['2026-04-03'], status: 'confirmed', source: 'review', updatedAt: 2
};
const manual = {
  category: 'preference', text: 'Likes shorter morning sessions.',
  evidence: [], status: 'confirmed', source: 'manual', updatedAt: 1
};

// Run the actual request builder, provider response parser, validators and single repair
// round. Only the provider is a stub, so no personal data or API credentials are needed.
async function run(kind, memories, replies) {
  const state = sampleState();
  state.workouts[0].d = '2026-07-20';
  state.bodyweight = [];
  const payload = build(state, { kind, handle: 'test', memories, workoutId: 'w1', now: Date.UTC(2026, 6, 21),
    today: state.workouts[0], focus: { entry: 0, reason: 'tired' } });
  const calls = [];
  const adapter = {
    spawns: false,
    async invoke(request) {
      const reply = replies[calls.length];
      assert.ok(reply, 'unexpected extra provider call');
      calls.push(request);
      return { code: 0, text: JSON.stringify({ coach_contract: 1, ...reply }) };
    }
  };
  const attempt = await runPipeline({ kind, cfg: {}, payload, adapter });
  return { attempt, calls };
}

test('each inline reference renders only the observation and dates of its current entry', async () => {
  // Deliberately shuffle storage order, and use each reference in a different displayed field.
  const { attempt, calls } = await run('debrief', [manual, grip, rest], [{
    score: 7, summary: 'Take time between heavy sets. {{memory:1}}',
    nextTime: ['Try neutral handles. {{memory:2}}', 'Keep the warm-up brief. {{memory:3}}']
  }]);
  assert.equal(attempt.ok, true);
  assert.equal(calls.length, 1);
  const { summary, nextTime } = attempt.result;
  for (const [text, entry] of [[summary, rest], [nextTime[0], grip], [nextTime[1], manual]]) {
    assert.ok(text.includes(entry.text));
    assert.deepEqual(text.match(/\d{4}-\d{2}-\d{2}/g) || [], entry.evidence);
    assert.doesNotMatch(text, /\{\{/);
  }
});

for (const kind of ['review', 'adapt']) {
  test(kind + ' renders a valid citation in the no-change reading', async () => {
    const { attempt } = await run(kind, [grip], [{ nochange: true, reading: 'Keep the handles. {{memory:1}}' }]);
    assert.equal(attempt.nochange, true);
    assert.ok(attempt.reading.includes(grip.text));
    assert.ok(attempt.reading.includes(grip.evidence[0]));
    assert.doesNotMatch(attempt.reading, /\{\{/);
  });
}

for (const [label, kind, memories, bad] of [
  ['date borrowed from another confirmed entry', 'ask', [rest, grip],
    { answer: 'Your confirmed memory from 2026-04-03 says you prefer longer rests between heavy sets.' }],
  ['invented date on an undated manual entry', 'ask', [manual],
    { answer: '你的已确认记忆显示，你在 2026-06-01 记录了喜欢晨间短训。' }],
  ['invented memory in chat', 'ask', [],
    { answer: 'Your confirmed training memory says you prefer shorter workouts.' }],
  ['invented memory in a no-change reading', 'review', [],
    { nochange: true, reading: '根据你的长期记忆，今天仍保持原方案。' }],
  ['index outside the supplied entries', 'ask', [rest], { answer: 'Rest longer. {{memory:2}}' }],
  ['index starting at zero', 'ask', [rest], { answer: 'Rest longer. {{memory:0}}' }],
  ['undated note described as a dated personal statement', 'ask', [manual],
    { answer: 'As you mentioned on 2026-05-02, you like brief sessions before work.' }],
  ['future date presented as evidence', 'ask', [grip],
    { answer: 'Try neutral handles {{memory:1}}. Supporting workout date: 2030-12-20.' }],
  ['reference when the entire memory field is absent', 'ask', [], { answer: 'Rest longer. {{memory:1}}' }],
  ['made-up date attached to a valid reference', 'ask', [grip],
    { answer: 'Use a neutral grip as on 2026-04-11 {{memory:1}}.' }],
  ['localized date attached to a valid reference', 'ask', [grip],
    { answer: '沿用2026年4月11日的中立握法 {{memory:1}}。' }],
  ['separate source date belongs only to a different memory', 'ask', [rest, grip],
    { answer: 'Use a neutral grip {{memory:2}}. Supporting workout date: 2026-05-08.' }],
  ['a disclaimer followed by a new affirmative attribution', 'ask', [],
    { answer: 'You have no confirmed memories about squats. Your confirmed memory says you prefer narrow rows.' }],
  ['Spanish attribution of a preference to a nonexistent record', 'ask', [],
    { answer: 'Tu memoria confirmada dice que prefieres entrenar menos.' }]
]) {
  test(label + ' requests a repair and accepts its corrected answer', async () => {
    const fixed = kind === 'ask' ? { answer: 'Keep the load steady.' } : { nochange: true, reading: 'Keep the load steady.' };
    const { attempt, calls } = await run(kind, memories, [bad, fixed]);
    assert.equal(calls.length, 2);
    assert.equal(attempt.ok, true);
    assert.equal(kind === 'ask' ? attempt.result.answer : attempt.reading, 'Keep the load steady.');
  });
}

test('repeated invalid attribution exhausts the single repair without returning advice', async () => {
  const wrong = { answer: 'Use longer rests. {{memory:5}}' };
  const { attempt, calls } = await run('ask', [manual], [wrong, wrong]);
  assert.equal(calls.length, 2);
  assert.equal(attempt.ok, false);
  assert.equal(attempt.errorClass, 'unusable');
  assert.equal(attempt.result, undefined);
});

test('ordinary workout dates and an explicit absence of memory remain valid advice', async () => {
  const answer = 'You have no confirmed memories. In your workout on 2026-07-20, the first set felt hard.';
  const { attempt, calls } = await run('ask', [], [{ answer }]);
  assert.equal(calls.length, 1);
  assert.equal(attempt.result.answer, answer);
});

test('discussion of managing memories and negated sources do not count as attributions', () => {
  for (const text of [
    "I don't have any confirmed memories yet.",
    "I don't see any saved records that mention your preferred handle.",
    'Your confirmed memories show up in settings.',
    'How do I edit or remove saved memories?',
    '我没有可以参考的已确认记忆。',
    '沒有可供參考的已確認記憶顯示你偏愛哪種器械。',
    'Puedes editar o borrar tus memorias confirmadas en los ajustes.',
    'Selon votre journal d’entraînement, vous avez terminé trois séries.'
  ]) assert.equal(hasUnverifiedMemoryClaim(text), false, text);
});

test('explicit written claims from multiple supported languages use the same citation policy', () => {
  for (const text of [
    "D'après votre mémoire confirmée, vous préférez les séances courtes.",
    'Laut deiner bestätigten Notiz trainierst du lieber morgens.',
    'Secondo la tua memoria confermata, preferisci sessioni più brevi.',
    'Согласно вашей подтверждённой записи вам нравятся короткие тренировки.',
    '확인된 훈련 기억에 따르면 짧은 운동을 선호합니다.',
    '根據你的長期訓練記憶，你偏好短訓。',
    '我没有可以参考的已确认记忆。但你的长期记忆显示你偏好短训。'
  ]) assert.equal(hasUnverifiedMemoryClaim(text), true, text);
});

test('a real workout date in its own sentence can accompany a valid memory citation', async () => {
  const { attempt, calls } = await run('ask', [grip], [{
    answer: 'The first set of your workout on 2026-07-20 felt hard. Try neutral handles {{memory:1}}.'
  }]);
  assert.equal(calls.length, 1);
  assert.ok(attempt.result.answer.includes('2026-07-20'));
  assert.ok(attempt.result.answer.includes(grip.evidence[0]));
});

test('a proposed future workout date can accompany a verified citation', async () => {
  const { attempt, calls } = await run('ask', [grip], [{
    answer: 'Schedule the next session on 2030-07-20. Try the neutral handles {{memory:1}}.'
  }]);
  assert.equal(calls.length, 1);
  assert.ok(attempt.result.answer.includes('2030-07-20'));
  assert.ok(attempt.result.answer.includes(grip.evidence[0]));
});

test('a full plan with a stale citation in one nested exercise reason also needs repair', async () => {
  const plan = why => ({
    name: 'Three short sessions', summary: 'Do three sets each day.',
    week: { 1: 'r1', 3: 'r1', 5: 'r1' },
    routines: [{ id: 'r1', name: 'Morning training', ex: [{ id: '0001', sets: 3, reps: 8, why }] }]
  });
  const old = plan('Your confirmed memory from 2026-01-02 says you prefer long morning sessions.');
  const fixed = plan('Keep sessions short. {{memory:1}}');
  const { attempt, calls } = await run('create', [manual], [old, fixed]);
  assert.equal(calls.length, 2);
  const why = attempt.result.bundle.routines[0].ex[0].why;
  assert.ok(why.includes(manual.text));
  assert.doesNotMatch(why, /2026-01-02|\{\{/);
});

test('an expanded reference that would be truncated on the card goes back for repair', async () => {
  // Raw text fits adapt.reading (600); inserting the verified text and dates pushes it over.
  const long = { nochange: true, reading: 'Continue resting. '.repeat(32) + '{{memory:1}}' };
  const short = { nochange: true, reading: 'Continue resting. {{memory:1}}' };
  assert.ok(long.reading.length < 600);
  const { attempt, calls } = await run('adapt', [rest], [long, short]);
  assert.equal(calls.length, 2);
  assert.ok(attempt.reading.includes(rest.text));
  assert.ok(rest.evidence.every(date => attempt.reading.includes(date)));
});
