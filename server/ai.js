'use strict';
// AI client for NVIDIA Nemotron 3 Ultra (or any OpenAI-compatible chat endpoint).
// Configured with environment variables only, so the API key never reaches the database, backups or browsers:
//   NVIDIA_API_KEY   key from build.nvidia.com (required to turn AI features on)
//   NVIDIA_BASE_URL  default https://integrate.api.nvidia.com/v1 (point it at your own vLLM/NIM server to self-host)
//   NVIDIA_MODEL     default nvidia/nemotron-3-ultra-550b-a55b
const U = require('./util');
// Errors from here carry a message written for staff, so they are shown even when the status is 5xx.
const httpError = (status, message) => Object.assign(U.httpError(status, message), { expose: true });

const DEFAULT_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';

function config() {
  const key = (process.env.NVIDIA_API_KEY || '').trim();
  const baseUrl = (process.env.NVIDIA_BASE_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  const model = (process.env.NVIDIA_MODEL || DEFAULT_MODEL).trim();
  // A self-hosted server (vLLM / NIM) may not need a key; a custom base URL alone turns AI on.
  const enabled = !!key || !!process.env.NVIDIA_BASE_URL;
  return { key, baseUrl, model, enabled };
}

// Nemotron is a reasoning model: it may "think" before answering. Only the final answer is shown.
function stripThinking(text) {
  let s = String(text || '');
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, '');
  // An unterminated <think> block (answer cut off mid-thought) leaves no usable answer.
  if (/<think>/i.test(s)) s = s.slice(0, s.search(/<think>/i));
  // Some servers return only the closing tag (the opening one is part of the prompt template).
  if (/<\/think>/i.test(s)) s = s.slice(s.search(/<\/think>/i) + 8);
  return s.trim();
}

async function chat(messages, { maxTokens = 4096, temperature = 1.0, topP = 0.95, timeoutMs = 120e3 } = {}) {
  const cfg = config();
  if (!cfg.enabled) throw httpError(503, 'AI is not set up. Ask the administrator to set NVIDIA_API_KEY on the server.');
  let res;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...(cfg.key ? { authorization: `Bearer ${cfg.key}` } : {}) },
      body: JSON.stringify({ model: cfg.model, messages, max_tokens: maxTokens, temperature, top_p: topP, stream: false }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') throw httpError(504, 'The AI took too long to answer. Please try again.');
    console.error('[ai] request failed:', e.message);
    throw httpError(502, 'Could not reach the AI service. Check the server\'s internet connection.');
  }
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = null; }
  if (!res.ok) {
    console.error(`[ai] ${res.status} from AI service:`, text.slice(0, 500));
    if (res.status === 401 || res.status === 403) throw httpError(502, 'The AI service rejected the API key. Check NVIDIA_API_KEY on the server.');
    if (res.status === 429) throw httpError(429, 'The AI service is busy or the usage limit was reached. Try again in a minute.');
    if (res.status === 404) throw httpError(502, `The AI model "${cfg.model}" was not found. Check NVIDIA_MODEL on the server.`);
    throw httpError(502, 'The AI service returned an error. Please try again.');
  }
  const choice = body?.choices?.[0];
  const answer = stripThinking(choice?.message?.content);
  if (!answer) {
    if (choice?.finish_reason === 'length') throw httpError(502, 'The AI ran out of room before answering. Try a shorter or more specific question.');
    throw httpError(502, 'The AI returned an empty answer. Please try again.');
  }
  return { text: answer, model: body.model || cfg.model, finish_reason: choice?.finish_reason || null };
}

// Simple in-memory rate limit per user: default 30 requests per 10 minutes.
const hits = new Map();
function rateLimit(userId, { max = 30, windowMs = 10 * 60e3 } = {}) {
  const now = Date.now();
  const list = (hits.get(userId) || []).filter(t => now - t < windowMs);
  if (list.length >= max) throw httpError(429, 'Too many AI requests. Please wait a few minutes.');
  list.push(now);
  hits.set(userId, list);
}

module.exports = { config, chat, stripThinking, rateLimit, DEFAULT_BASE_URL, DEFAULT_MODEL };
