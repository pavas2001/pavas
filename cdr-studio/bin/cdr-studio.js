#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { identify, publicInfo } = require('../src/cdr');
const { FORMATS, findSoffice, sofficeVersion, convert } = require('../src/convert');
const { RECORD_FORMATS } = require('../src/records');
const { createServer } = require('../src/server');

const HELP = `CDR Studio: view and convert CorelDRAW (.cdr) files.

Usage:
  cdr-studio [serve] [--port 5178] [--host 127.0.0.1] [--no-open]
      Start the viewer in your browser.

  cdr-studio info <file|folder>... [--json]
      Show the version, author, fonts, pages and previews of each file.

  cdr-studio convert <file|folder>... --to <format[,format...]> [--out <dir>]
                     [--width <px>] [--height <px>]
      Convert files. Folders are searched for .cdr/.cdt/.cmx files.
      Drawing formats: ${Object.keys(FORMATS).join(', ')}
      Call Detail Record formats: ${Object.keys(RECORD_FORMATS).join(', ')}
      SVG, PDF and ODG keep every page; image formats show the first page.

  cdr-studio preview <file>... [--out <dir>]
      Save the preview images CorelDRAW embeds in the file (no LibreOffice needed).

  cdr-studio doctor
      Check that LibreOffice is available for rendering.
`;

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-open') opts.open = false;
    else if (a === '--json') opts.json = true;
    else if (a === '-h' || a === '--help') opts.help = true;
    else if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      opts[k] = v !== undefined ? v : argv[++i];
    } else if (a === '-o') opts.out = argv[++i];
    else if (a === '-t') opts.to = argv[++i];
    else opts._.push(a);
  }
  return opts;
}

const INPUT_EXT = /\.(cdr|cdt|cmx|ccx)$/i;

async function expandInputs(inputs) {
  const out = [];
  for (const p of inputs) {
    const st = await fsp.stat(p).catch(() => null);
    if (!st) throw new Error(`Not found: ${p}`);
    if (st.isDirectory()) {
      for (const e of await fsp.readdir(p, { recursive: true, withFileTypes: true })) {
        if (e.isFile() && INPUT_EXT.test(e.name)) out.push(path.join(e.parentPath || e.path, e.name));
      }
    } else out.push(p);
  }
  if (!out.length) throw new Error('No .cdr files found');
  return out;
}

function fmtBytes(n) {
  return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`;
}

async function cmdInfo(opts) {
  const files = await expandInputs(opts._);
  const all = [];
  for (const f of files) {
    const info = publicInfo(identify(await fsp.readFile(f), path.basename(f)));
    if (opts.json) { all.push({ path: f, ...info }); continue; }
    console.log(`\n${f}`);
    const row = (k, v) => v !== undefined && v !== null && v !== '' && console.log(`  ${k.padEnd(14)}${v}`);
    row('Type', info.label);
    row('Size', fmtBytes(info.size));
    if (info.kind === 'cdr') row('Format', info.container === 'zip' ? 'ZIP container (X4 or later)' : 'RIFF (CorelDRAW X3 or earlier)');
    row('Pages', info.pageCount);
    const m = info.metadata || {};
    row('Title', m.title); row('Author', m.author); row('Last saved by', m.lastAuthor);
    row('Saved with', m.savedWith && m.build ? `${m.savedWith} (build ${m.build})` : m.savedWith);
    row('Created', m.created); row('Modified', m.modified);
    if (m.fonts?.length) row('Fonts', m.fonts.join(', ') + (m.fontsEmbedded ? ' (embedded)' : ''));
    if (info.previews.length) row('Previews', info.previews.map((p) => `${p.name}${p.width ? ` ${p.width}x${p.height}` : ''}`).join(', '));
    if (info.records) row('Records', `${info.records.rowCount} calls, ${info.records.columns.length} columns${info.records.format === 'asterisk' ? ' (Asterisk format)' : ''}`);
    for (const w of info.warnings) row('Warning', w);
  }
  if (opts.json) console.log(JSON.stringify(all, null, 2));
}

async function cmdConvert(opts) {
  if (!opts.to) throw new Error('Choose an output format with --to (for example --to pdf or --to svg,png)');
  const formats = String(opts.to).toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  const files = await expandInputs(opts._);
  let failed = 0;
  for (const f of files) {
    const buf = await fsp.readFile(f);
    const info = identify(buf, path.basename(f));
    const outDir = opts.out ? path.resolve(opts.out) : path.dirname(path.resolve(f));
    const base = path.basename(f, path.extname(f));
    for (const format of formats) {
      try {
        let target;
        if (info.records) {
          const rf = RECORD_FORMATS[format];
          if (!rf) throw new Error(`Call Detail Records convert to ${Object.keys(RECORD_FORMATS).join(', ')}`);
          await fsp.mkdir(outDir, { recursive: true });
          target = path.join(outDir, `${base}.${rf.ext}`);
          await fsp.writeFile(target, rf.build(info.records));
        } else {
          if (!info.renderable) throw new Error(info.warnings[0] || `${info.label}: cannot be converted`);
          if (!FORMATS[format]) throw new Error(`Unknown format "${format}". Use: ${Object.keys(FORMATS).join(', ')}`);
          // LibreOffice picks the importer from the extension, so give mislabelled files their real one.
          let input = path.resolve(f);
          let tmp = null;
          if (path.extname(f).slice(1).toLowerCase() !== info.sourceExt) {
            tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'cdr-studio-in-'));
            input = path.join(tmp, `${base}.${info.sourceExt}`);
            await fsp.writeFile(input, buf);
          }
          try {
            target = await convert(input, format, { outDir, outName: base, width: opts.width, height: opts.height });
          } finally {
            if (tmp) await fsp.rm(tmp, { recursive: true, force: true });
          }
        }
        console.log(`✔ ${f} → ${target}`);
      } catch (err) {
        failed++;
        console.error(`✘ ${f} → ${format}: ${err.message}`);
        if (err.code === 'NO_LIBREOFFICE') { process.exitCode = 2; return; }
      }
    }
  }
  if (failed) process.exitCode = 1;
}

async function cmdPreview(opts) {
  const files = await expandInputs(opts._);
  for (const f of files) {
    const info = identify(await fsp.readFile(f), path.basename(f));
    if (!info.previews.length) { console.error(`✘ ${f}: no embedded preview`); process.exitCode = 1; continue; }
    const outDir = opts.out ? path.resolve(opts.out) : path.dirname(path.resolve(f));
    await fsp.mkdir(outDir, { recursive: true });
    const base = path.basename(f, path.extname(f));
    for (const p of info.previews) {
      const target = path.join(outDir, `${base}-${p.name.replace(/[^\w-]+/g, '-').toLowerCase()}.${p.ext}`);
      await fsp.writeFile(target, p.data);
      console.log(`✔ ${f} → ${target}`);
    }
  }
}

function cmdDoctor() {
  const bin = findSoffice();
  console.log(`Node.js      ${process.version}`);
  if (bin) {
    console.log(`LibreOffice  ${sofficeVersion() || 'found'} (${bin})`);
    console.log('Ready: CorelDRAW files can be viewed and converted.');
  } else {
    console.log('LibreOffice  not found');
    console.log('Without it you can still read file details and embedded previews, but not render or convert drawings.');
    console.log('Install it from https://www.libreoffice.org/download/ or set CDR_STUDIO_SOFFICE to the path of soffice.');
    process.exitCode = 2;
  }
}

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => {}).unref();
  } catch { /* no browser available */ }
}

function cmdServe(opts) {
  const port = Number(opts.port || process.env.PORT || 5178);
  const host = opts.host || process.env.HOST || '127.0.0.1';
  const server = createServer();
  server.listen(port, host, () => {
    const url = `http://${host === '0.0.0.0' ? 'localhost' : host}:${server.address().port}`;
    console.log(`CDR Studio is running at ${url}`);
    if (!findSoffice()) console.log('Note: LibreOffice was not found. Files open with their embedded previews only; run "cdr-studio doctor" for help.');
    console.log('Press Ctrl+C to stop.');
    if (opts.open !== false && !process.env.CI) openBrowser(url);
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) return console.log(HELP);
  const cmd = ['serve', 'info', 'convert', 'preview', 'doctor', 'help'].includes(opts._[0]) ? opts._.shift() : (opts._.length ? 'info' : 'serve');
  if (cmd === 'help') return console.log(HELP);
  if (cmd !== 'serve' && cmd !== 'doctor' && !opts._.length) throw new Error(`Missing file name.\n\n${HELP}`);
  if (cmd === 'serve') return cmdServe(opts);
  if (cmd === 'info') return cmdInfo(opts);
  if (cmd === 'convert') return cmdConvert(opts);
  if (cmd === 'preview') return cmdPreview(opts);
  if (cmd === 'doctor') return cmdDoctor();
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});

