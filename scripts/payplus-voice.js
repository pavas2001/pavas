'use strict';
// PayPlus voice pack: the WAV clips a PayPlus Soundbox plays ("two hundred", "fifty", "rupees", "received" …).
//
//   npm run payplus-voice -- en            make firmware/payplus-soundbox/data/en/*.wav with espeak-ng
//   npm run payplus-voice -- hi ml         Hindi and Malayalam
//   npm run payplus-voice -- --list en     print the clip list with the words to record (CSV), make nothing
//
// espeak-ng is a robotic but free voice that speaks numbers in each language by itself. For a natural voice,
// record each clip yourself (or with a TTS service you have rights to) using `--list`, and save them as
// <clip>.wav: 16-bit PCM, mono, 16 kHz (other rates play too). ffmpeg, if installed, converts to 16 kHz mono.
// Then upload them to the soundbox:  cd firmware/payplus-soundbox && pio run -e esp32s3 -t uploadfs
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// The clip names come from the server, so the voice pack and the announcements always match.
const CLIPS = [
  'chime', 'received', 'rupees', 'paise', 'thousand', 'lakh', 'crore', 'n_0',
  ...Array.from({ length: 99 }, (_, i) => `n_${i + 1}`), ...Array.from({ length: 9 }, (_, i) => `h_${i + 1}`),
  'via_upi', 'via_card', 'via_wallet', 'via_netbanking', 'via_cash',
];
const WORDS = {
  en: { received: 'PayPlus. Received', rupees: 'rupees', paise: 'paise', thousand: 'thousand', lakh: 'lakh', crore: 'crore', via_upi: 'via U P I', via_card: 'by card', via_wallet: 'by wallet', via_netbanking: 'by net banking', via_cash: 'in cash' },
  hi: { received: 'प्राप्त हुए', rupees: 'रुपये', paise: 'पैसे', thousand: 'हज़ार', lakh: 'लाख', crore: 'करोड़', via_upi: 'पेप्लस पर, यू पी आई से', via_card: 'पेप्लस पर, कार्ड से', via_wallet: 'पेप्लस पर, वॉलेट से', via_netbanking: 'पेप्लस पर, नेट बैंकिंग से', via_cash: 'पेप्लस पर, नकद' },
  ml: { received: 'ലഭിച്ചു', rupees: 'രൂപ', paise: 'പൈസ', thousand: 'ആയിരം', lakh: 'ലക്ഷം', crore: 'കോടി', via_upi: 'പേപ്ലസ്, യു പി ഐ വഴി', via_card: 'പേപ്ലസ്, കാർഡ് വഴി', via_wallet: 'പേപ്ലസ്, വാലറ്റ് വഴി', via_netbanking: 'പേപ്ലസ്, നെറ്റ് ബാങ്കിംഗ് വഴി', via_cash: 'പേപ്ലസ്, പണമായി' },
};
const VOICES = { en: 'en-gb', hi: 'hi', ml: 'ml' };
// Numbers are given as digits: espeak-ng reads them in the language's own words (57 → "sattavan" in Hindi).
function text(clip, lang) {
  if (clip.startsWith('n_')) return clip.slice(2);
  if (clip.startsWith('h_')) return String(Number(clip.slice(2)) * 100);
  return WORDS[lang][clip];
}

// A two-note "cha-ching", the same in every language (16 kHz, 16-bit mono)
function chimeWav() {
  const rate = 16000, notes = [[1319, 0], [1760, 0.11], [2637, 0.22]], len = Math.round(rate * 0.75);
  const pcm = Buffer.alloc(len * 2);
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    let s = 0;
    for (const [f, d] of notes) if (t >= d) { const u = t - d; s += Math.sin(2 * Math.PI * f * u) * Math.exp(-u * 9) * Math.min(1, u * 60); }
    pcm.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(s * 9000))), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// Cut espeak's silence before and after each word: the box adds its own short gaps, and it halves the size
const TRIM = 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse';
const has = cmd => { try { execFileSync(cmd, ['--version'], { stdio: 'ignore' }); return true; } catch { try { execFileSync(cmd, ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } } };

function main() {
  const args = process.argv.slice(2);
  const list = args.includes('--list');
  const langs = args.filter(a => !a.startsWith('--'));
  if (!langs.length || langs.some(l => !WORDS[l])) { console.error('Usage: npm run payplus-voice -- [--list] <en|hi|ml> [...]'); process.exit(1); }
  if (list) {
    console.log('language,clip,file,say');
    for (const l of langs) for (const c of CLIPS) console.log(`${l},${c},${l}/${c}.wav,"${c === 'chime' ? '(a short chime)' : text(c, l)}"`);
    return;
  }
  const espeak = has('espeak-ng') ? 'espeak-ng' : null;
  if (!espeak) { console.error('espeak-ng is not installed (apt install espeak-ng / brew install espeak-ng). Or record the clips yourself: npm run payplus-voice -- --list ' + langs.join(' ')); process.exit(1); }
  const ffmpeg = has('ffmpeg');
  const root = path.join(__dirname, '..', 'firmware', 'payplus-soundbox', 'data');
  for (const l of langs) {
    const dir = path.join(root, l);
    fs.mkdirSync(dir, { recursive: true });
    let bytes = 0;
    for (const c of CLIPS) {
      const out = path.join(dir, `${c}.wav`);
      if (c === 'chime') fs.writeFileSync(out, chimeWav());
      else {
        const tmp = ffmpeg ? `${out}.raw.wav` : out;
        execFileSync(espeak, ['-v', VOICES[l], '-s', '160', '-w', tmp, text(c, l)]);
        if (ffmpeg) { execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-af', TRIM, '-ac', '1', '-ar', '16000', '-sample_fmt', 's16', out]); fs.unlinkSync(tmp); }
      }
      bytes += fs.statSync(out).size;
    }
    console.log(`✓ ${l}: ${CLIPS.length} clips, ${(bytes / 1048576).toFixed(1)} MB → ${path.relative(process.cwd(), dir)}`);
  }
  console.log('Upload to the soundbox: cd firmware/payplus-soundbox && pio run -e esp32s3 -t uploadfs');
}
main();
