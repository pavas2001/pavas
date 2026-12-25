import { JOINTS, MOTIONS } from './motions.js';
import { createRobot } from './robot.js';

const $ = (id) => document.getElementById(id);
const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
const sessionId = crypto.randomUUID();

let robot;
try {
  robot = createRobot($('stage'));
} catch (error) { // no WebGL: Chitti can still talk
  console.error(error);
  robot = { pose: {}, play() {} };
}

// idle -> listening -> thinking -> speaking -> idle
let state = 'idle';
let recognition = null;
let speech = 0; // identifies the current reply, so an interrupted one can't change state

function setState(next) {
  state = next;
  $('talk').textContent = { idle: 'Talk', listening: 'Listening', thinking: 'Thinking', speaking: 'Stop' }[next];
  $('talk').disabled = !Recognition && next !== 'speaking' || next === 'thinking';
  $('send').disabled = next === 'thinking';
  robot.speaking = next === 'speaking';
}

function show(text, isError = false) {
  $('said').textContent = text;
  $('said').classList.toggle('error', isError);
}

function stopSpeaking() {
  speech++;
  window.speechSynthesis?.cancel();
}

function speak(text) {
  const id = ++speech;
  const synth = window.speechSynthesis;
  const finish = () => {
    if (id !== speech) return;
    setState('idle');
    if ($('handsfree').checked && Recognition) listen();
  };
  // Match the voice to the script of the reply, not only the menu.
  const scripts = { 'ta-IN': /[\u0B80-\u0BFF]/, 'hi-IN': /[\u0900-\u097F]/, 'te-IN': /[\u0C00-\u0C7F]/, 'ml-IN': /[\u0D00-\u0D7F]/, 'kn-IN': /[\u0C80-\u0CFF]/ };
  const lang = Object.keys(scripts).find((key) => scripts[key].test(text)) ?? 'en-IN';
  const voices = synth?.getVoices() ?? [];
  const norm = (v) => v.lang.replace('_', '-');
  const voice = voices.find((v) => norm(v) === lang) ?? voices.find((v) => norm(v).startsWith(lang.slice(0, 2)));

  setState('speaking');
  if (!voice) { // this computer can't say it, so hold the caption for reading time
    setTimeout(finish, Math.min(12_000, 1200 + text.length * 55));
    return;
  }
  // Browsers cut off long utterances, so speak sentence by sentence.
  const sentences = text.match(/[^.!?।]+[.!?।]*\s*/g) ?? [text];
  sentences.forEach((sentence, i) => {
    const utterance = new SpeechSynthesisUtterance(sentence);
    Object.assign(utterance, { voice, lang: norm(voice), pitch: 0.8, rate: 1.02 });
    if (i === sentences.length - 1) utterance.onend = finish;
    utterance.onerror = finish;
    synth.speak(utterance);
  });
}

async function ask(text) {
  stopSpeaking();
  recognition?.abort();
  setState('thinking');
  $('heard').textContent = `You: ${text}`;
  show('…');
  robot.emotion = 'curious';
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session: sessionId, text }),
    });
    const reply = await response.json();
    if (!response.ok) throw new Error(reply.error);
    $('mode').hidden = reply.mode !== 'offline';
    robot.emotion = reply.emotion;
    if (reply.motion !== 'none') robot.play(reply.motion);
    show(reply.say);
    speak(reply.say);
  } catch (error) {
    robot.emotion = 'sad';
    show(error instanceof TypeError ? "I can't reach my server. Is it still running?" : error.message, true);
    setState('idle');
  }
}

function listen() {
  const session = recognition = new Recognition();
  session.lang = $('lang').value;
  session.interimResults = true;
  let final = '';
  session.onresult = (event) => {
    const results = [...event.results];
    $('heard').textContent = `You: ${results.map((r) => r[0].transcript).join('')}`;
    final = results.filter((r) => r.isFinal).map((r) => r[0].transcript).join('').trim();
  };
  session.onerror = ({ error }) => {
    if (session !== recognition || error === 'aborted' || error === 'no-speech') return;
    show({
      'not-allowed': 'I need permission to use the microphone. Allow it in the browser, then press Talk.',
      'audio-capture': "I can't find a microphone. You can type to me instead.",
      network: 'Speech recognition needs the internet. You can type to me instead.',
      'language-not-supported': "This browser can't listen in that language. You can type to me instead.",
    }[error] ?? 'I could not hear that. Try again, or type to me.', true);
  };
  session.onend = () => {
    if (session !== recognition) return;
    recognition = null;
    if (state !== 'listening') return;
    if (final) ask(final);
    else setState('idle');
  };
  setState('listening');
  $('heard').textContent = '';
  session.start();
}

$('talk').addEventListener('click', () => {
  if (state === 'speaking') {
    stopSpeaking();
    setState('idle');
  } else if (state === 'listening') recognition.stop();
  else if (state === 'idle') listen();
});

$('form').addEventListener('submit', (event) => {
  event.preventDefault();
  const text = $('text').value.trim();
  if (!text || state === 'thinking') return;
  $('text').value = '';
  ask(text);
});

const label = (name) => name.replace(/_/g, ' ').replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());
for (const name of Object.keys(MOTIONS).filter((n) => n !== 'none')) {
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label(name) });
  button.addEventListener('click', () => robot.play(name));
  $('motions').append(button);
}
const readouts = Object.keys(JOINTS).map((joint) => {
  const dt = Object.assign(document.createElement('dt'), { textContent: label(joint) });
  const dd = document.createElement('dd');
  $('joints').append(dt, dd);
  return [joint, dd];
});
setInterval(() => {
  if (!$('body-panel').open) return;
  for (const [joint, dd] of readouts) dd.textContent = `${Math.round(robot.pose[joint] ?? 0)}°`;
}, 100);

window.speechSynthesis?.getVoices(); // starts loading the voice list
if (!Recognition) {
  $('talk').title = 'Voice input needs Chrome or Edge';
  show('Type to me below. To talk by voice, open me in Chrome or Edge.');
}
setState('idle');
