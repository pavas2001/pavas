import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { EMOTIONS, JOINTS, MAX_SPEED, MOTIONS, duration, samplePose, stepTowards } from '../public/motions.js';
import { createBrain } from '../src/brain.js';
import { offlineReply } from '../src/offline.js';
import { chunks, languageOf, voicesFor } from '../public/voice.js';
import { createApp } from '../server.js';

const message = (content, stop_reason = 'end_turn') => ({ content, stop_reason });
const answer = (reply) => ({ type: 'text', text: JSON.stringify({ say: 'Hi', emotion: 'happy', motion: 'wave', ...reply }) });
function fakeClient(...responses) {
  const requests = [];
  return {
    requests,
    beta: { messages: { create: async (request) => {
      requests.push(request);
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return next;
    } } },
  };
}

for (const [name, { frames }] of Object.entries(MOTIONS)) {
  test(`motion "${name}" is safe for real servos`, () => {
    for (const [, pose] of frames) {
      for (const joint of Object.keys(pose)) assert.ok(JOINTS[joint], `unknown joint ${joint}`);
    }
    const dt = 0.01;
    let previous = samplePose(name, 0);
    for (let t = 0; t <= duration(name) + dt; t += dt) {
      const pose = samplePose(name, t);
      for (const [joint, [low, high]] of Object.entries(JOINTS)) {
        assert.ok(pose[joint] >= low && pose[joint] <= high, `${joint} is ${pose[joint]} at ${t}s`);
        const speed = Math.abs(pose[joint] - previous[joint]) / dt;
        assert.ok(speed <= MAX_SPEED, `${joint} moves at ${Math.round(speed)}°/s at ${t}s`);
      }
      previous = pose;
    }
    for (const t of [0, duration(name)]) {
      assert.ok(Object.values(samplePose(name, t)).every((angle) => angle === 0), 'starts and ends standing');
    }
  });
}

test('stepTowards limits speed and clamps to the joint range', () => {
  const pose = Object.fromEntries(Object.keys(JOINTS).map((j) => [j, 0]));
  stepTowards(pose, { head: 500 }, 0.1);
  assert.equal(pose.head, MAX_SPEED * 0.1);
  for (let i = 0; i < 50; i++) stepTowards(pose, { head: 500 }, 0.1);
  assert.equal(pose.head, JOINTS.head[1]);
});

test('the most human-sounding voice for the language comes first', () => {
  const voices = [['Microsoft Ravi', 'en-IN'], ['Google US English', 'en-US'], ['Microsoft Aria Online (Natural)', 'en-US'],
    ['Microsoft Pallavi Online (Natural)', 'ta-IN'], ['Microsoft Neerja Online (Natural)', 'en_IN']].map(([name, lang]) => ({ name, lang }));
  assert.deepEqual(voicesFor(voices, 'en-IN').map((v) => v.name.split(' ')[1]), ['Neerja', 'Aria', 'US', 'Ravi']);
  assert.equal(voicesFor(voices, languageOf('வணக்கம்'))[0].name, 'Microsoft Pallavi Online (Natural)');
  assert.deepEqual(voicesFor(voices, 'hi-IN'), []);
});

test('speech is split between sentences, not inside numbers', () => {
  assert.deepEqual(chunks('Pi is 3.14. Neat!'), ['Pi is 3.14. Neat!']);
  assert.deepEqual(chunks('One two. Three four.', 12), ['One two.', 'Three four.']);
});

test('offline replies always use real motions and emotions', () => {
  for (const text of ['hello', 'who are you', 'dance please', 'walk', 'thanks', 'bye', 'what time is it', 'what day is it', 'quantum physics']) {
    const reply = offlineReply(text);
    assert.ok(reply.say && MOTIONS[reply.motion] && EMOTIONS.includes(reply.emotion), text);
  }
  assert.equal(offlineReply('Can you dance?').motion, 'dance');
});

test('the brain remembers the conversation and sends replies back unchanged', async () => {
  const first = [{ type: 'thinking', thinking: '', signature: 'x' }, answer({})];
  const client = fakeClient(message(first), message([answer({ say: 'Asha' })]));
  const brain = createBrain({ client });
  assert.deepEqual(await brain.reply('a', 'My name is Asha'), { say: 'Hi', emotion: 'happy', motion: 'wave', mode: 'ai' });
  await brain.reply('a', 'What is my name?');
  const sent = client.requests[1].messages;
  assert.equal(sent.length, 3);
  assert.deepEqual(sent[0], client.requests[0].messages[0]);
  assert.equal(sent[1].content, first);
});

test('failed turns are not remembered', async () => {
  const client = fakeClient(message([], 'refusal'), message([{ type: 'text', text: '{"say":' }], 'max_tokens'),
    message([answer({ motion: 'fly' })]), message([answer({})]));
  const brain = createBrain({ client });
  assert.equal((await brain.reply('a', 'one')).motion, 'shake_head');
  await assert.rejects(brain.reply('a', 'two'), /train of thought/);
  await assert.rejects(brain.reply('a', 'three'), /scrambled/);
  await brain.reply('a', 'four');
  assert.equal(client.requests[3].messages.length, 1);
});

test('missing credentials fall back to offline, a rejected key does not', async () => {
  const rejected = new Anthropic.AuthenticationError(401, {}, 'invalid x-api-key', new Headers());
  const brain = createBrain({ client: fakeClient(new Anthropic.AnthropicError('no credentials'), rejected) });
  assert.equal((await brain.reply('a', 'dance')).mode, 'offline');
  const log = console.error;
  console.error = () => {};
  await assert.rejects(brain.reply('a', 'dance'), /rejected my key/);
  console.error = log;
});

test('the server serves the app, answers chat and refuses bad requests', async (t) => {
  const app = createApp({ brain: createBrain({ client: fakeClient(message([answer({})])) }) });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.address().port}`;
  const post = (body, type = 'application/json') => fetch(`${base}/api/chat`, { method: 'POST', headers: { 'Content-Type': type }, body });

  assert.match(await (await fetch(base)).text(), /<title>Chitti/);
  assert.equal((await fetch(`${base}/three/three.module.js`)).status, 200);
  assert.equal((await fetch(`${base}/..%2fserver.js`)).status, 404);
  assert.equal((await fetch(`${base}/%zz`)).status, 400);
  assert.equal((await post('{"session":"a","text":"hi"}')).status, 200);
  assert.equal((await post('{"session":"a","text":"hi"}', 'text/plain')).status, 415);
  assert.equal((await post('null')).status, 400);
  assert.equal((await post('nope')).status, 400);
  assert.equal((await post('{"session":"a","text":" "}')).status, 400);
});
