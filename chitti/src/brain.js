import Anthropic from '@anthropic-ai/sdk';
import { EMOTIONS, MOTIONS } from '../public/motions.js';
import { offlineReply } from './offline.js';

const MODEL = process.env.CHITTI_MODEL || 'claude-opus-5-6';
const MAX_SESSIONS = 50;

const SYSTEM = `You are Chitti, a friendly humanoid robot. People talk to you by voice, and your reply is read aloud while your face and body act it out.

You are quick-witted, warm, a little proud of being a robot, and honest when you don't know something. Your body is currently a simulation on a screen: you can hear (through speech recognition, which sometimes mishears) but you cannot see, carry things or move around the room. You have no internet access.

For each reply choose:
- say: what you speak. Usually one to three short sentences of plain spoken words, with no lists, markdown, emoji or stage directions. Talk the way a person does in a relaxed conversation: contractions, everyday words, varied sentence lengths, a small reaction where it fits. Don't open every reply the same way or end every reply with a question. Go longer only when asked for a story or a proper explanation. Reply in the language the person is using, written in that language's own script.
- emotion: the look on your face.
- motion: what your body does. Use "none" for most ordinary answers so that movements stay meaningful, and always perform a motion you are asked for if you have it.

Motions:
${Object.entries(MOTIONS).map(([name, { about }]) => `- ${name}: ${about}`).join('\n')}

Each message starts with the local date and time in square brackets. Mention it only when it matters.`;

const FORMAT = {
  type: 'json_schema',
  schema: {
    type: 'object',
    properties: {
      say: { type: 'string' },
      emotion: { type: 'string', enum: EMOTIONS },
      motion: { type: 'string', enum: Object.keys(MOTIONS) },
    },
    required: ['say', 'emotion', 'motion'],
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

function parseReply(content) {
  const text = (blocks) => blocks.filter((b) => b.type === 'text').map((b) => b.text).join('');
  // If a fallback model took over part-way, its own text may be the whole reply.
  const afterFallback = content.slice(content.findLastIndex((b) => b.type === 'fallback') + 1);
  for (const candidate of [text(content), text(afterFallback)]) {
    try {
      const reply = JSON.parse(candidate);
      if (typeof reply.say === 'string' && reply.say.trim()
        && EMOTIONS.includes(reply.emotion) && Object.hasOwn(MOTIONS, reply.motion)) {
        return { say: reply.say, emotion: reply.emotion, motion: reply.motion };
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

export function createBrain({ client = new Anthropic({ timeout: 60_000, maxRetries: 1 }) } = {}) {
  const sessions = new Map(); // id -> { messages, busy }

  function openSession(id) {
    const session = sessions.get(id) ?? { messages: [], busy: false };
    sessions.delete(id); // re-insert, so the least recently used is first
    sessions.set(id, session);
    if (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
    return session;
  }

  return {
    async reply(sessionId, text) {
      const session = openSession(sessionId);
      if (session.busy) throw new BrainError('One moment, I am still thinking.', 409);
      session.busy = true;
      const now = new Date().toLocaleString('en-IN', { dateStyle: 'full', timeStyle: 'short' });
      const messages = [...session.messages, { role: 'user', content: `[${now}] ${text}` }];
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
          return { say: "I can't help with that one. Ask me something else?", emotion: 'neutral', motion: 'shake_head', mode: 'ai' };
        }
        if (response.stop_reason !== 'end_turn') {
          throw new BrainError('I lost my train of thought. Please ask again.');
        }
        const reply = parseReply(response.content);
        // Only finished turns are remembered, and earlier ones are never edited:
        // the API checks that the history it is sent back is unchanged.
        session.messages = [...messages, { role: 'assistant', content: response.content }];
        return { ...reply, mode: 'ai' };
      } catch (error) {
        const known = explain(error);
        if (known) {
          if (known !== error) console.error(error);
          throw known;
        }
        // The SDK raises a plain AnthropicError when it finds no credentials.
        if (error instanceof Anthropic.AnthropicError) return { ...offlineReply(text), mode: 'offline' };
        throw error;
      } finally {
        session.busy = false;
      }
    },
  };
}
