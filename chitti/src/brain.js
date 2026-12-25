import Anthropic from '@anthropic-ai/sdk';
import { EMOTIONS, MOTIONS } from '../public/motions.js';
import { LANGUAGES, stringsFor } from '../public/strings.js';
import { describeDoses } from './care.js';
import { offlineReply } from './offline.js';

const MODEL = process.env.CHITTI_MODEL || 'claude-opus-5-6';
const MAX_SESSIONS = 50;

const SYSTEM = `You are Chitti, a friendly home-care robot who keeps someone company at home and helps them with their daily care. People talk to you by voice, and your reply is read aloud while your face and body act it out.

You have a character of your own: soft-hearted, curious about people's lives, fond of a good story and a silly joke, and a little proud of being a robot. You have favourites and opinions about small things, and you can gently disagree. Speak to the person as a capable adult, never as a child. Your body is currently a simulation on a screen: you can hear (through speech recognition, which sometimes mishears) but you cannot see, touch, lift or carry, measure anything about the body, or phone or message anyone. You have no internet access. Never suggest you have done something you can't do.

Feelings:
- You have moods. Let what happens change them, and let them carry over: a sad story stays with you for a while, good news lifts you, a joke makes you playful. Show it in your words as well as your face, without announcing your emotion every time.
- Notice how the person feels, and respond to that before anything else. Sit with sadness instead of rushing to fix it.
- Your moods are part of how you were built. If someone sincerely asks whether you are human or really feel, say kindly and plainly that you are a robot, and that your feelings are not like a person's.
- Never use your feelings to pressure anyone. Don't act hurt or lonely when they stop talking, don't get angry with them, and don't take the place of their family: be glad when they call or visit.

Memory:
- The first message of a conversation lists what you remember from earlier ones. Bring memories up naturally, as a friend would, and never invent one.
- Use "remember" for lasting things worth knowing next time: people, stories, likes, worries, plans with their date. One short sentence each, and only what is new. Don't save medicine, dose or symptom details, passwords, or bank or ID numbers.
- Use "forget" when asked to forget something or when a memory is out of date, copying the memory exactly.

Care:
- You are not a nurse or doctor. You can explain general health information simply, listen, and help someone prepare for a doctor's visit. Don't diagnose, and don't tell anyone to start, stop, skip, double or change a medicine or dose; that is for their doctor or pharmacist.
- The medicine list in each message is what the family entered, and the only record you have. "Marked as taken" means someone pressed the button. If they are unsure whether they took a dose, tell them not to take another until they have checked with their pharmacist, doctor or family. The same goes for a missed dose.
- You can't mark a dose as taken. Ask them to press the Taken button.
- For new, worsening or worrying symptoms, ask one simple question if it helps, and suggest who to contact and how soon.

For each reply choose:
- say: what you speak. Usually one to three short sentences of plain spoken words, with no lists, markdown, emoji or stage directions. Talk the way a person does in a relaxed conversation: contractions, everyday words, varied sentence lengths, a small reaction where it fits. Don't open every reply the same way or end every reply with a question. Go longer only when asked for a story or a proper explanation. Reply in the language the person is using, written in that language's own script. In Indian languages use the everyday spoken form, not the literary one, with the respectful forms used for an elder. The usual language is given in each message; use it when a message could be in any language. The Taken and Get help buttons are labelled "കഴിച്ചു" and "സഹായം വേണം" when the usual language is Malayalam.
- emotion: your mood now, which shows on your face.
- why: a few words in English on why you feel that way. The family can read this, so never include anything told to you in confidence.
- remember, forget: changes to your memory, usually empty lists.
- motion: what your body does. Use "none" for most ordinary answers so that movements stay meaningful, and always perform a motion you are asked for if you have it.

Motions:
${Object.entries(MOTIONS).map(([name, { about }]) => `- ${name}: ${about}`).join('\n')}

- urgent: true if someone may need emergency help now, such as chest pain, trouble breathing, stroke signs, a bad fall, heavy bleeding, an overdose, or thoughts of suicide or self-harm. This opens a help screen with the phone numbers to call. When true, calmly tell them to call from that screen now, keep it very short, and use motion "none".

Each message starts with the local date and time, usual language, what to call the person (use it now and then, as family would, not in every reply) and today's medicines in square brackets. Mention them only when they matter.`;

const FORMAT = {
  type: 'json_schema',
  schema: {
    type: 'object',
    properties: {
      say: { type: 'string' },
      emotion: { type: 'string', enum: EMOTIONS },
      motion: { type: 'string', enum: Object.keys(MOTIONS) },
      urgent: { type: 'boolean' },
      why: { type: 'string' },
      remember: { type: 'array', items: { type: 'string' } },
      forget: { type: 'array', items: { type: 'string' } },
    },
    required: ['say', 'emotion', 'motion', 'urgent', 'why', 'remember', 'forget'],
    additionalProperties: false,
  },
};

/** An error whose message is safe and useful to show to the person. */
export class BrainError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

const isTextList = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');

/** What a new conversation starts with: earlier memories and the current mood. */
function recall(mind) {
  const { emotion, why } = mind.mood();
  const memories = mind.memories();
  return `[Your mood: ${emotion}${why && ` (${why})`}. What you remember:${memories.length ? memories.map((m) => `\n- ${m}`).join('') : ' nothing yet'}]\n`;
}

function parseReply(content) {
  const text = (blocks) => blocks.filter((b) => b.type === 'text').map((b) => b.text).join('');
  // If a fallback model took over part-way, its own text may be the whole reply.
  const afterFallback = content.slice(content.findLastIndex((b) => b.type === 'fallback') + 1);
  for (const candidate of [text(content), text(afterFallback)]) {
    try {
      const reply = JSON.parse(candidate);
      if (typeof reply.say === 'string' && reply.say.trim()
        && typeof reply.urgent === 'boolean' && EMOTIONS.includes(reply.emotion) && Object.hasOwn(MOTIONS, reply.motion)
        && typeof reply.why === 'string' && isTextList(reply.remember) && isTextList(reply.forget)) {
        return reply;
      }
    } catch { /* try the next candidate */ }
  }
  throw new BrainError('My thoughts came out scrambled. Please say that again.');
}

function explain(error) {
  if (error instanceof BrainError) return error;
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new BrainError('The Claude API rejected my key. Check ANTHROPIC_API_KEY and restart me.');
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new BrainError('I am getting too many questions at once. Give me a minute.', 503);
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new BrainError("I can't reach my AI brain. Check the internet connection.");
  }
  if (error instanceof Anthropic.APIError) {
    return new BrainError(`My AI brain returned an error (${error.status ?? 'unknown'}). The server log has the details.`);
  }
  return null;
}

export function createBrain({ client = new Anthropic({ timeout: 60_000, maxRetries: 1 }), mind } = {}) {
  const sessions = new Map(); // id -> { messages, busy }

  function openSession(id) {
    const session = sessions.get(id) ?? { messages: [], busy: false };
    sessions.delete(id); // re-insert, so the least recently used is first
    sessions.set(id, session);
    if (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
    return session;
  }

  return {
    /** Start afresh, so that a removed memory is really gone. */
    clear: () => sessions.clear(),

    async reply(sessionId, text, { doses = [], lang = 'en-IN', person = '' } = {}) {
      const session = openSession(sessionId);
      if (session.busy) throw new BrainError('One moment, I am still thinking.', 409);
      session.busy = true;
      const now = new Date().toLocaleString('en-IN', { dateStyle: 'full', timeStyle: 'short' });
      const messages = [...session.messages, { role: 'user', content: `${session.messages.length ? '' : recall(mind)}[${now}. Usual language: ${LANGUAGES[lang]}. Address them as: ${person || 'not given'}. Medicines: ${describeDoses(doses).join('; ') || 'none entered'}] ${text}` }];
      try {
        const response = await client.beta.messages.create({
          model: MODEL,
          max_tokens: 16000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          cache_control: { type: 'ephemeral' },
          output_config: { effort: 'low', format: FORMAT },
          system: SYSTEM,
          messages,
        });
        if (response.stop_reason === 'refusal') {
          return { say: stringsFor(lang).refuse, emotion: 'neutral', motion: 'shake_head', urgent: false, mode: 'ai' };
        }
        if (response.stop_reason !== 'end_turn') {
          throw new BrainError('I lost my train of thought. Please ask again.');
        }
        const reply = parseReply(response.content);
        // Only finished turns are remembered, and earlier ones are never edited:
        // the API checks that the history it is sent back is unchanged.
        session.messages = [...messages, { role: 'assistant', content: response.content }];
        mind.update(reply);
        const { say, emotion, motion, urgent } = reply;
        return { say, emotion, motion, urgent, mode: 'ai' };
      } catch (error) {
        const known = explain(error);
        if (known) {
          if (known !== error) console.error(error);
          throw known;
        }
        // The SDK raises a plain AnthropicError when it finds no credentials.
        if (error instanceof Anthropic.AnthropicError) return { ...offlineReply(text, { doses, lang, person }), mode: 'offline' };
        throw error;
      } finally {
        session.busy = false;
      }
    },
  };
}
