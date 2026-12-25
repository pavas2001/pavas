import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrainError, createBrain } from './src/brain.js';
import { LANGUAGES } from './public/strings.js';
import { createMind } from './src/mind.js';
import { CareError, createCare } from './src/care.js';

const PUBLIC = fileURLToPath(new URL('./public', import.meta.url));
const CARE_FILE = fileURLToPath(new URL('./data/care.json', import.meta.url));
const MIND_FILE = fileURLToPath(new URL('./data/mind.json', import.meta.url));
const THREE = fileURLToPath(new URL('./node_modules/three/build', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const MAX_TEXT = 2000;

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  // Requiring JSON stops other websites from quietly posting to this server.
  if (!req.headers['content-type']?.startsWith('application/json')) throw new BrainError('Expected JSON.', 415);
  let body = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 20_000) throw new BrainError('That message is too long.', 413);
  }
  try {
    return JSON.parse(body) ?? {};
  } catch {
    throw new BrainError('Expected JSON.', 400);
  }
}

async function chat(req, res, brain, care) {
  const { session, text, lang = 'en-IN' } = await readJson(req);
  if (typeof session !== 'string' || !session || session.length > 100) throw new BrainError('Missing session.', 400);
  if (!Object.hasOwn(LANGUAGES, lang)) throw new BrainError('Unknown language.', 400);
  if (typeof text !== 'string' || !text.trim()) throw new BrainError('Say something first.', 400);
  if (text.length > MAX_TEXT) throw new BrainError('That message is too long.', 413);
  send(res, 200, await brain.reply(session, text.trim(), { doses: care.doses(), lang, person: care.person() }));
}

async function serveFile(path, res) {
  const [root, name] = path.startsWith('/three/')
    ? [THREE, path.slice('/three'.length)]
    : [PUBLIC, path === '/' ? '/index.html' : path];
  const file = normalize(join(root, name));
  const type = TYPES[extname(file)];
  if (!type || !file.startsWith(root + sep)) return send(res, 404, { error: 'Not found' });
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch {
    send(res, 404, { error: 'Not found' });
  }
}

export function createApp({ mind = createMind(MIND_FILE), brain = createBrain({ mind }), care = createCare(CARE_FILE) } = {}) {
  return createServer(async (req, res) => {
    try {
      // Chitti only answers this computer, whatever name a request came in under.
      const host = (req.headers.host ?? '').replace(/:\d+$/, '');
      if (host !== 'localhost' && host !== '127.0.0.1') return send(res, 403, { error: 'Open Chitti at localhost.' });
      const path = decodeURIComponent(req.url.split('?')[0]);
      if (req.method === 'POST' && path === '/api/chat') return await chat(req, res, brain, care);
      if (path === '/api/mind') {
        if (req.method === 'POST') {
          mind.forget((await readJson(req)).forget);
          brain.clear();
        }
        return send(res, 200, mind.view());
      }
      if (path === '/api/care') {
        if (req.method === 'PUT') care.update(await readJson(req));
        if (req.method === 'POST') {
          const { key, taken } = await readJson(req);
          care.mark(key, taken === true);
        }
        return send(res, 200, care.view());
      }
      if (req.method === 'GET') return await serveFile(path, res);
      send(res, 405, { error: 'Method not allowed' });
    } catch (error) {
      if (error instanceof BrainError) return send(res, error.status, { error: error.message });
      if (error instanceof CareError) return send(res, 400, { error: error.message });
      if (error instanceof URIError) return send(res, 400, { error: 'Bad address' });
      console.error(error);
      send(res, 500, { error: 'Something broke inside me. The server log has the details.' });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4000;
  createApp().listen(port, '127.0.0.1', () => console.log(`Chitti is awake: http://localhost:${port}`));
}
