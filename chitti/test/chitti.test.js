import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { EMOTIONS, JOINTS, MAX_SPEED, MOTIONS, duration, samplePose, stepTowards } from '../public/motions.js';
import { createBrain } from '../src/brain.js';
import { offlineReply } from '../src/offline.js';
import { chunks, languageOf, voicesFor } from '../public/voice.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMind } from '../src/mind.js';
import { CareError, createCare } from '../src/care.js';
import { STRINGS } from '../public/strings.js';
import { isUrgent } from '../public/urgent.js';
import { createApp } from '../server.js';

const message = (content, stop_reason = 'end_turn') => ({ content, stop_reason });
const answer = (reply) => ({ type: 'text', text: JSON.stringify({ say: 'Hi', emotion: 'happy', motion: 'wave', urgent: false, why: 'a new friend', remember: [], forget: [], ...reply }) });
const careFile = () => join(mkdtempSync(join(tmpdir(), 'chitti-')), 'care.json');
const clock = (h, m = 0, day = 10) => new Date(2027, 0, day, h, m);
const plan = (times, extra) => ({ medicines: [{ name: 'Metformin', amount: '1 tablet', times, ...extra }], contact: {}, emergency: '112' });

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
  const brain = createBrain({ mind: createMind(careFile()), client });
  assert.deepEqual(await brain.reply('a', 'My name is Asha'), { say: 'Hi', emotion: 'happy', motion: 'wave', urgent: false, mode: 'ai' });
  await brain.reply('a', 'What is my name?');
  const sent = client.requests[1].messages;
  assert.equal(sent.length, 3);
  assert.deepEqual(sent[0], client.requests[0].messages[0]);
  assert.equal(sent[1].content, first);
});

test('failed turns are not remembered', async () => {
  const client = fakeClient(message([], 'refusal'), message([{ type: 'text', text: '{"say":' }], 'max_tokens'),
    message([answer({ motion: 'fly' })]), message([answer({})]));
  const brain = createBrain({ mind: createMind(careFile()), client });
  assert.equal((await brain.reply('a', 'one')).motion, 'shake_head');
  await assert.rejects(brain.reply('a', 'two'), /train of thought/);
  await assert.rejects(brain.reply('a', 'three'), /scrambled/);
  await brain.reply('a', 'four');
  assert.equal(client.requests[3].messages.length, 1);
});

test('missing credentials fall back to offline, a rejected key does not', async () => {
  const rejected = new Anthropic.AuthenticationError(401, {}, 'invalid x-api-key', new Headers());
  const brain = createBrain({ mind: createMind(careFile()), client: fakeClient(new Anthropic.AnthropicError('no credentials'), rejected) });
  assert.equal((await brain.reply('a', 'dance')).mode, 'offline');
  const log = console.error;
  console.error = () => {};
  await assert.rejects(brain.reply('a', 'dance'), /rejected my key/);
  console.error = log;
});

test('the server serves the app, answers chat and refuses bad requests', async (t) => {
  const app = createApp({ mind: createMind(careFile()), brain: createBrain({ mind: createMind(careFile()), client: fakeClient(message([answer({})])) }), care: createCare(careFile()) });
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

test('doses go from upcoming to due to missed, and can be marked taken once due', () => {
  const file = careFile();
  const care = createCare(file);
  care.update(plan(['08:00', '20:00']), clock(7));
  const status = (now) => care.doses(now).map((d) => d.status);
  assert.deepEqual(status(clock(7, 59)), ['upcoming', 'upcoming']);
  assert.deepEqual(status(clock(8)), ['due', 'upcoming']);
  assert.deepEqual(status(clock(9, 59)), ['due', 'upcoming']);
  assert.deepEqual(status(clock(10)), ['missed', 'upcoming']);
  const [morning, evening] = care.doses(clock(8, 5));
  assert.throws(() => care.mark(evening.key, true, clock(8, 5)), /isn't due/);
  care.mark(morning.key, true, clock(8, 5));
  assert.deepEqual(createCare(file).doses(clock(12)).map((d) => d.status), ['taken', 'upcoming']);
  care.mark(morning.key, false, clock(8, 6));
  assert.equal(status(clock(8, 6))[0], 'due');
  assert.deepEqual(status(clock(8, 0, 11)), ['due', 'upcoming'], 'the next day starts fresh');
});

test('a late-night dose stays due after midnight', () => {
  const care = createCare(careFile());
  care.update(plan(['23:30']), clock(12));
  assert.deepEqual(care.doses(clock(0, 30, 11)).map((d) => d.status), ['due', 'upcoming']);
  assert.deepEqual(care.doses(clock(2, 0, 11)).map((d) => d.status), ['upcoming']);
});

test('adding a medicine does not ask for doses from earlier in the day, and editing keeps records', () => {
  const care = createCare(careFile());
  care.update(plan(['08:00', '20:00']), clock(9));
  assert.deepEqual(care.doses(clock(9)).map((d) => d.time), ['20:00']);
  care.mark(care.doses(clock(20))[0].key, true, clock(20));
  const { id } = care.view(clock(20)).medicines[0];
  care.update(plan(['20:00', '21:00'], { id }), clock(20, 5));
  assert.deepEqual(care.doses(clock(20, 5)).map((d) => d.status), ['taken', 'upcoming']);
});

test('bad care details are refused and an unreadable file is never overwritten', () => {
  const file = careFile();
  const care = createCare(file);
  for (const bad of [plan([]), plan(['8am']), plan(['25:00']), plan(['08:00'], { amount: '' }), { ...plan(['08:00']), emergency: '' }, {}]) {
    assert.throws(() => care.update(bad), CareError);
  }
  writeFileSync(file, '{broken');
  assert.throws(() => createCare(file), /Can't read/);
});

test('urgent phrases open the help screen, everyday ones do not', () => {
  for (const text of ['I have chest pain', 'I can’t breathe', 'I fell down', "I've fallen", 'help', 'Help me!', 'I took too many tablets', 'I want to die', 'நெஞ்சு வலி', 'सीने में दर्द है', 'my husband is not breathing',
    'എനിക്ക് നെഞ്ചുവേദന', 'നെഞ്ച് വേദനിക്കുന്നു', 'നെഞ്ചിൽ വേദന', 'ശ്വാസം മുട്ടുന്നു', 'ശ്വാസം കിട്ടുന്നില്ല', 'ഞാൻ വീണു', 'ഞാൻ വീണുപോയി', 'എഴുന്നേൽക്കാൻ പറ്റുന്നില്ല',
    'എഴുന്നേല്\u200Dക്കാന്\u200D വയ്യ', 'രക്ഷിക്കണേ', 'സഹായിക്കൂ', 'എന്നെ സഹായിക്കണേ', 'ചോര വരുന്നു', 'ബോധം പോയി', 'ഗുളിക കൂടുതൽ കഴിച്ചു', 'എനിക്ക് മരിക്കണം']) {
    assert.ok(isUrgent(text), text);
  }
  for (const text of ['hello', 'help me write a letter', 'what time is it', 'tell me about autumn', 'I slept well', 'did I take my tablet',
    'നമസ്കാരം', 'സമയം എത്രയായി', 'ഗുളിക കഴിച്ചു', 'വീണ്ടും പറയൂ', 'ഞാൻ ഊണു കഴിച്ചു', 'ഒരു കഥ പറയാമോ']) {
    assert.ok(!isUrgent(text), text);
  }
});

test('the AI is told about today\'s medicines, and offline answers use them too', async () => {
  const care = createCare(careFile());
  care.update(plan(['08:00']), clock(7));
  const client = fakeClient(message([answer({ urgent: true })]));
  const reply = await createBrain({ mind: createMind(careFile()), client }).reply('a', 'hello', { doses: care.doses(clock(8)) });
  assert.equal(reply.urgent, true);
  assert.match(client.requests[0].messages[0].content, /08:00 Metformin, 1 tablet: due now, not marked as taken/);
  assert.match(offlineReply('did I take my tablet?', { doses: care.doses(clock(8)) }).say, /Due now and not marked as taken: Metformin/);
  assert.match(offlineReply('my medicine', { doses: care.doses(clock(11)) }).say, /ask your doctor or pharmacist/);
});

test('every Malayalam string exists and matches the English one', () => {
  const [en, ml] = [STRINGS['en-IN'], STRINGS['ml-IN']];
  assert.deepEqual(Object.keys(ml), Object.keys(en));
  for (const key of Object.keys(en)) {
    assert.equal(typeof ml[key], typeof en[key], key);
    assert.match(typeof ml[key] === 'function' ? `${ml[key]}` : ml[key], /[\u0D00-\u0D7F]/, key);
  }
});

test('Malayalam works without the AI, and the AI is told the usual language', async () => {
  const care = createCare(careFile());
  care.update(plan(['08:00']), clock(7));
  const doses = care.doses(clock(8));
  assert.match(offlineReply('മരുന്ന് കഴിച്ചോ', { doses }).say, /ഇപ്പോൾ കഴിക്കാനുള്ളത്: Metformin/);
  assert.equal(offlineReply('ഹലോ').motion, 'wave');
  assert.match(offlineReply('hmm', { lang: 'ml-IN' }).say, /[\u0D00-\u0D7F]/);
  const client = fakeClient(message([answer({})]));
  await createBrain({ mind: createMind(careFile()), client }).reply('a', 'ഹലോ', { doses, lang: 'ml-IN', person: 'അമ്മൂമ്മേ' });
  assert.match(client.requests[0].messages[0].content, /Usual language: Malayalam\. Address them as: അമ്മൂമ്മേ\./);
  assert.match(offlineReply('ഹലോ', { person: 'അമ്മൂമ്മേ' }).say, /^നമസ്കാരം, അമ്മൂമ്മേ!/);
  assert.match(offlineReply('hello').say, /^Hello! /);
  care.update({ ...plan(['08:00']), person: ' അമ്മൂമ്മേ ' });
  assert.equal(care.person(), 'അമ്മൂമ്മേ');
});

test('memories and mood last between conversations, and can be forgotten', async () => {
  const file = careFile();
  const likes = 'She loves jackfruit.';
  const first = fakeClient(message([answer({ emotion: 'loving', why: 'a sweet story', remember: [likes, likes, ' '] })]));
  await createBrain({ client: first, mind: createMind(file) }).reply('a', 'hello');
  assert.match(first.requests[0].messages[0].content, /nothing yet/);

  const mind = createMind(file); // as after a restart
  const second = fakeClient(message([answer({})]), message([answer({ forget: [likes] })]));
  const brain = createBrain({ client: second, mind });
  await brain.reply('b', 'hello');
  assert.match(second.requests[0].messages[0].content, /Your mood: loving \(a sweet story\)[^]*\n- She loves jackfruit\.\]/);
  await brain.reply('b', 'forget that');
  assert.doesNotMatch(second.requests[1].messages[2].content, /What you remember/);
  assert.deepEqual(mind.memories(), []);
});

test('a mood fades overnight and memory has a limit', () => {
  const mind = createMind(careFile());
  mind.update({ emotion: 'sad', why: 'x', forget: [], remember: Array.from({ length: 200 }, (_, i) => `fact ${i}`) }, 1000);
  assert.equal(mind.mood(1000 + 3_600_000).emotion, 'sad');
  assert.equal(mind.mood(1000 + 9 * 3_600_000).emotion, 'neutral');
  assert.equal(mind.memories().length, 150);
  assert.equal(mind.memories().at(-1), 'fact 199');
});
