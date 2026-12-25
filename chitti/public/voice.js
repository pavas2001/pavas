// Choosing the most human-sounding voice the browser offers.

const SCRIPTS = {
  'ta-IN': /[\u0B80-\u0BFF]/, 'hi-IN': /[\u0900-\u097F]/, 'te-IN': /[\u0C00-\u0C7F]/,
  'ml-IN': /[\u0D00-\u0D7F]/, 'kn-IN': /[\u0C80-\u0CFF]/,
};

/** The language to speak a reply in, judged by its script. */
export const languageOf = (text) => Object.keys(SCRIPTS).find((lang) => SCRIPTS[lang].test(text)) ?? 'en-IN';

export const voiceLang = (voice) => voice.lang.replace('_', '-');

function quality(voice, lang) {
  let score = 0;
  if (/natural|neural/i.test(voice.name)) score += 8; // Microsoft Edge's human-like voices
  else if (/premium|enhanced/i.test(voice.name)) score += 6; // downloadable macOS voices
  else if (/google/i.test(voice.name)) score += 4; // Chrome's online voices
  if (voiceLang(voice) === lang) score += 3;
  return score;
}

/** Voices that can speak `lang`, most human-sounding first. */
export const voicesFor = (voices, lang) => voices
  .filter((voice) => voiceLang(voice).split('-')[0] === lang.split('-')[0])
  .sort((a, b) => quality(b, lang) - quality(a, lang));

/** Split a reply between sentences: browsers cut off very long utterances, but
 *  joining short sentences keeps the voice's natural rhythm. */
export function chunks(text, limit = 200) {
  const result = [];
  for (const sentence of text.split(/(?<=[.!?।])\s+/)) {
    const last = result.at(-1);
    if (last && last.length + sentence.length < limit) result[result.length - 1] = `${last} ${sentence}`;
    else result.push(sentence);
  }
  return result;
}
