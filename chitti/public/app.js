import { JOINTS, MOTIONS } from './motions.js';
import { createRobot } from './robot.js';
import { stringsFor } from './strings.js';
import { isUrgent } from './urgent.js';
import { createMindScreen } from './mind-screen.js';
import { createCareScreen } from './care-screen.js';
import { chunks, languageOf, voiceLang, voicesFor } from './voice.js';

const $ = (id) => document.getElementById(id);
const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
const sessionId = crypto.randomUUID();

const t = () => stringsFor($('lang').value);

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
  $('talk').textContent = t()[{ idle: 'talk', speaking: 'stop' }[next] ?? next];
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

const savedVoice = (lang) => localStorage.getItem(`voice:${lang}`);

function listVoices() {
  const lang = $('lang').value;
  const voices = voicesFor(window.speechSynthesis?.getVoices() ?? [], lang);
  $('voice').replaceChildren(...voices.map((v) => new Option(v.name, v.voiceURI)));
  $('voice').disabled = !voices.length;
  $('voice-note').hidden = voices.length > 0;
  if (!voices.length) $('voice').add(new Option('None installed', ''));
  else if (voices.some((v) => v.voiceURI === savedVoice(lang))) $('voice').value = savedVoice(lang);
}

function speak(text) {
  const id = ++speech;
  const synth = window.speechSynthesis;
  const finish = () => {
    if (id !== speech) return;
    setState('idle');
    if ($('handsfree').checked && Recognition) listen();
  };
  const options = voicesFor(synth?.getVoices() ?? [], languageOf(text));
  const voice = options.find((v) => v.voiceURI === savedVoice(languageOf(text))) ?? options[0];

  setState('speaking');
  if (!voice) { // this computer can't say it, so hold the caption for reading time
    setTimeout(finish, Math.min(12_000, 1200 + text.length * 55));
    return;
  }
  const parts = chunks(text);
  parts.forEach((part, i) => {
    const utterance = new SpeechSynthesisUtterance(part);
    Object.assign(utterance, { voice, lang: voiceLang(voice) });
    if (i === parts.length - 1) utterance.onend = finish;
    utterance.onerror = finish;
    synth.speak(utterance);
  });
}

async function ask(text) {
  stopSpeaking();
  recognition?.abort();
  $('heard').textContent = `${t().you}: ${text}`;
  if (isUrgent(text)) return getHelp();
  setState('thinking');
  show('…');
  robot.emotion = 'curious';
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session: sessionId, text, lang: $('lang').value }),
    });
    const reply = await response.json();
    if (!response.ok) throw new Error(reply.error);
    $('mode').hidden = reply.mode !== 'offline';
    robot.emotion = reply.emotion;
    mindScreen.refresh();
    if (reply.motion !== 'none') robot.play(reply.motion);
    show(reply.say);
    if (reply.urgent) careScreen.openHelp();
    speak(reply.say);
  } catch (error) {
    robot.emotion = 'sad';
    show(error instanceof TypeError ? t().noServer : t().problem(error.message), true);
    setState('idle');
  }
}

/** Say something Chitti decided to say, rather than an answer from the brain. */
function announce(text, emotion, motion) {
  stopSpeaking();
  recognition?.abort();
  robot.emotion = emotion;
  if (motion) robot.play(motion);
  show(text);
  speak(text);
}

function getHelp() {
  careScreen.openHelp();
  announce(careScreen.helpMessage(), 'neutral');
}

const careScreen = createCareScreen({
  canInterrupt: () => state === 'idle' || (state === 'listening' && !$('heard').textContent),
  announce,
  strings: t,
});
const mindScreen = createMindScreen({ onMood: (emotion) => { if (state === 'idle') robot.emotion = emotion; } });
$('help').addEventListener('click', getHelp);

function listen() {
  const session = recognition = new Recognition();
  session.lang = $('lang').value;
  session.interimResults = true;
  let final = '';
  session.onresult = (event) => {
    const results = [...event.results];
    $('heard').textContent = `${t().you}: ${results.map((r) => r[0].transcript).join('')}`;
    final = results.filter((r) => r.isFinal).map((r) => r[0].transcript).join('').trim();
  };
  session.onerror = ({ error }) => {
    if (session !== recognition || error === 'aborted' || error === 'no-speech') return;
    show({
      'not-allowed': t().micBlocked,
      'audio-capture': t().micMissing,
      network: t().micNetwork,
      'language-not-supported': t().micLanguage,
    }[error] ?? t().micOther, true);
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

function translate() {
  document.documentElement.lang = $('lang').value;
  for (const node of document.querySelectorAll('[data-t]')) node.textContent = t()[node.dataset.t];
  $('text').placeholder = t().type;
  careScreen.render();
  listVoices();
  setState(state);
}
if (localStorage.getItem('lang')) $('lang').value = localStorage.getItem('lang');
translate();
show(Recognition ? t().start : t().typeOnly);
window.speechSynthesis?.addEventListener('voiceschanged', listVoices); // the list loads late
$('lang').addEventListener('change', () => {
  localStorage.setItem('lang', $('lang').value);
  translate();
  if (state === 'idle') show(Recognition ? t().start : t().typeOnly);
});
$('voice').addEventListener('change', () => {
  localStorage.setItem(`voice:${$('lang').value}`, $('voice').value);
  if (state === 'listening' || state === 'thinking') return;
  stopSpeaking();
  speak({
    'ta-IN': 'வணக்கம், நான் சிட்டி.', 'hi-IN': 'नमस्ते, मैं चिट्टी हूँ।', 'te-IN': 'నమస్కారం, నేను చిట్టి.', 'kn-IN': 'ನಮಸ್ಕಾರ, ನಾನು ಚಿಟ್ಟಿ.',
  }[$('lang').value] ?? t().hello);
});
if (!Recognition) $('talk').title = 'Voice input needs Chrome or Edge';
