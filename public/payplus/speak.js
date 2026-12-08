// PayPlus — speaking a payment aloud on a screen or phone, plus a short "cha-ching" chime.
// Uses the store app's text-to-speech plugin if it has one, else the browser's own voices.

const BCP47 = { en: 'en-IN', hi: 'hi-IN', ml: 'ml-IN' };
let ctx;
export function unlockAudio() {
  try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); } catch { /* no audio */ }
  // iOS/Android only allow speech after a tap: say nothing once to unlock it
  try { if (window.speechSynthesis && !unlockAudio.done) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); unlockAudio.done = true; } } catch { /* ignore */ }
}
export const audioReady = () => !!ctx && ctx.state === 'running';

export function chime() {
  try {
    unlockAudio();
    if (!audioReady()) return false;
    const t0 = ctx.currentTime;
    [[1319, 0], [1760, 0.11], [2637, 0.22]].forEach(([f, d]) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = t0 + d;
      o.type = 'triangle'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.start(t); o.stop(t + 0.52);
    });
    return true;
  } catch { return false; }
}

function voiceFor(lang) {
  const vs = window.speechSynthesis?.getVoices?.() || [];
  const want = BCP47[lang] || 'en-IN';
  return vs.find(v => v.lang === want) || vs.find(v => v.lang?.startsWith(`${lang}-`) || v.lang === lang) || null;
}
/** Which languages this device can actually speak (English always works, at worst with a non-Indian voice). */
export function voices() {
  const out = { en: true, hi: !!voiceFor('hi'), ml: !!voiceFor('ml') };
  if (window.Capacitor?.Plugins?.TextToSpeech) out.hi = out.ml = true;
  return out;
}
window.speechSynthesis?.addEventListener?.('voiceschanged', () => document.dispatchEvent(new Event('payplus-voices')));

const queue = [];
let busy = false;
/** Speak one payment: chime, then the sentence in `lang` (falls back to English if there is no voice). */
export function announce(event, { lang = 'en', voice = true, sound = true } = {}) {
  queue.push({ event, lang, voice, sound });
  if (queue.length > 6) queue.splice(0, queue.length - 6); // a burst of payments: keep the latest few
  if (!busy) next();
}
async function next() {
  const job = queue.shift();
  if (!job) { busy = false; return; }
  busy = true;
  if (job.sound) chime();
  await new Promise(r => setTimeout(r, job.sound ? 650 : 0));
  if (job.voice) await say(job.event, job.lang);
  setTimeout(next, 300);
}
async function say(e, lang) {
  const tts = window.Capacitor?.Plugins?.TextToSpeech;
  if (tts) {
    try { await tts.speak({ text: e.say[lang] || e.text, lang: BCP47[lang] || 'en-IN', rate: 1.0 }); return; }
    catch { if (lang !== 'en') { try { await tts.speak({ text: e.say.en, lang: 'en-IN' }); return; } catch { /* fall through */ } } }
  }
  if (!window.speechSynthesis) return;
  const v = voiceFor(lang);
  const useLang = v ? lang : 'en';
  const u = new SpeechSynthesisUtterance(e.say[useLang] || e.text);
  u.lang = BCP47[useLang];
  if (v || voiceFor('en')) u.voice = v || voiceFor('en');
  u.rate = 0.95;
  await new Promise(r => {
    u.onend = u.onerror = r;
    setTimeout(r, 12000); // never get stuck if the engine doesn't report back
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  });
}
