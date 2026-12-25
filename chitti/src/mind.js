import { openStore } from './store.js';

const MAX_MEMORIES = 150;
const MAX_LENGTH = 200;
const MOOD_LASTS_MS = 8 * 60 * 60_000; // a night's rest clears the mood

const clean = (text) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);

/** What Chitti remembers between conversations, and the mood it is in. */
export function createMind(file) {
  const store = openStore(file, { mood: null, memories: [] });

  const mood = (now = Date.now()) => {
    const { mood: last } = store.data;
    return last && now - last.at < MOOD_LASTS_MS ? last : { emotion: 'neutral', why: '', at: now };
  };

  return {
    mood,
    memories: () => store.data.memories.map((m) => m.text),
    view: () => ({ mood: mood(), memories: store.data.memories }),

    /** Take in what a reply changed. */
    update({ emotion, why, remember, forget }, now = Date.now()) {
      const dropped = new Set(forget.map(clean));
      const memories = store.data.memories.filter((m) => !dropped.has(m.text));
      for (const text of remember.map(clean)) {
        if (text && !memories.some((m) => m.text === text)) memories.push({ text, at: now });
      }
      store.save({ mood: { emotion, why: clean(why), at: now }, memories: memories.slice(-MAX_MEMORIES) });
    },

    forget(text) {
      store.save({ memories: store.data.memories.filter((m) => m.text !== text) });
    },
  };
}
