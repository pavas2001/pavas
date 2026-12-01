'use strict';
// Vector rendering and conversion through LibreOffice (which reads CorelDRAW files with libcdr).
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const FORMATS = {
  svg: { label: 'SVG (vector)', mime: 'image/svg+xml', filter: 'svg:draw_svg_Export', allPages: true },
  pdf: { label: 'PDF (vector, all pages)', mime: 'application/pdf', filter: 'pdf:draw_pdf_Export', allPages: true },
  png: { label: 'PNG image', mime: 'image/png', filter: 'png:draw_png_Export', raster: true },
  jpg: { label: 'JPEG image', mime: 'image/jpeg', filter: 'jpg:draw_jpg_Export', raster: true },
  webp: { label: 'WebP image', mime: 'image/webp', filter: 'webp:draw_webp_Export', raster: true },
  tiff: { label: 'TIFF image', mime: 'image/tiff', filter: 'tiff:draw_tif_Export', raster: true },
  gif: { label: 'GIF image', mime: 'image/gif', filter: 'gif:draw_gif_Export', raster: true },
  bmp: { label: 'BMP image', mime: 'image/bmp', filter: 'bmp:draw_bmp_Export', raster: true },
  eps: { label: 'EPS (vector)', mime: 'application/postscript', filter: 'eps:draw_eps_Export' },
  emf: { label: 'EMF (vector, Windows)', mime: 'image/emf', filter: 'emf:draw_emf_Export' },
  wmf: { label: 'WMF (vector, Windows)', mime: 'image/wmf', filter: 'wmf:draw_wmf_Export' },
  odg: { label: 'ODG (LibreOffice Draw, editable)', mime: 'application/vnd.oasis.opendocument.graphics', filter: 'odg:draw8', allPages: true },
};

let cachedSoffice;

/** Locate the LibreOffice executable. Override with CDR_STUDIO_SOFFICE. */
function findSoffice() {
  if (cachedSoffice !== undefined) return cachedSoffice;
  if (process.env.CDR_STUDIO_SOFFICE === 'none') return (cachedSoffice = null); // previews-only mode
  const candidates = [];
  if (process.env.CDR_STUDIO_SOFFICE) candidates.push(process.env.CDR_STUDIO_SOFFICE);
  const exe = process.platform === 'win32' ? ['soffice.exe', 'soffice.com'] : ['soffice', 'libreoffice'];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    for (const e of exe) if (dir) candidates.push(path.join(dir, e));
  }
  if (process.platform === 'win32') {
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], 'C:\\Program Files', 'C:\\Program Files (x86)']) {
      if (base) candidates.push(path.join(base, 'LibreOffice', 'program', 'soffice.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/LibreOffice.app/Contents/MacOS/soffice');
  } else {
    candidates.push('/usr/bin/soffice', '/usr/lib/libreoffice/program/soffice', '/opt/libreoffice/program/soffice',
      '/snap/bin/libreoffice', '/var/lib/flatpak/exports/bin/org.libreoffice.LibreOffice');
  }
  cachedSoffice = candidates.find((c) => {
    try {
      return fs.statSync(c).isFile();
    } catch {
      return false;
    }
  }) || null;
  return cachedSoffice;
}

let cachedVersion;
function sofficeVersion() {
  if (cachedVersion !== undefined) return cachedVersion;
  const bin = findSoffice();
  cachedVersion = null;
  if (bin) {
    try {
      const out = execFileSync(bin, ['--version'], { timeout: 20000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      cachedVersion = (out.match(/LibreOffice\s+[\d.]+/) || [out.trim()])[0] || null;
    } catch {
      cachedVersion = null;
    }
  }
  return cachedVersion;
}

// LibreOffice cannot run two conversions on one user profile at the same time, so queue them.
let queue = Promise.resolve();
const profileDir = path.join(os.tmpdir(), `cdr-studio-lo-profile-${process.getuid ? process.getuid() : 'user'}`);

function run(bin, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`LibreOffice took longer than ${Math.round(timeoutMs / 1000)}s and was stopped`));
    }, timeoutMs);
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out }); });
  });
}

/**
 * Convert inputPath to `format`. Returns the path of the written file.
 * options: { outDir, outName, width, height, timeoutMs }
 * width/height (pixels) apply to raster formats.
 */
async function convert(inputPath, format, options = {}) {
  const fmt = FORMATS[format];
  let width = Math.round(Number(options.width) || 0);
  let height = Math.round(Number(options.height) || 0);
  if (fmt?.raster && (width > 0) !== (height > 0)) {
    // LibreOffice needs both sizes; work the other one out from the page's proportions.
    const ratio = await pageAspect(inputPath, options.timeoutMs);
    if (width > 0) height = Math.max(1, Math.round(width / ratio));
    else width = Math.max(1, Math.round(height * ratio));
  }
  return convertRaw(inputPath, format, { ...options, width, height });
}

/** Width / height of the first page, read from an SVG rendering. */
async function pageAspect(inputPath, timeoutMs) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cdr-studio-size-'));
  try {
    const svg = await convertRaw(inputPath, 'svg', { outDir: dir, timeoutMs });
    const head = (await fsp.readFile(svg, 'utf8')).slice(0, 4000);
    return svgAspect(head) || 1;
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function svgAspect(svgText) {
  const tag = (svgText.match(/<svg\b[^>]*>/) || [''])[0];
  const vb = tag.match(/viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/);
  if (vb && Number(vb[2]) > 0) return Number(vb[1]) / Number(vb[2]);
  const w = parseFloat((tag.match(/\swidth="([\d.]+)/) || [])[1]);
  const h = parseFloat((tag.match(/\sheight="([\d.]+)/) || [])[1]);
  return w > 0 && h > 0 ? w / h : 0;
}

function convertRaw(inputPath, format, options = {}) {
  const fmt = FORMATS[format];
  if (!fmt) return Promise.reject(new Error(`Unknown format "${format}". Use one of: ${Object.keys(FORMATS).join(', ')}`));
  const bin = findSoffice();
  if (!bin) return Promise.reject(Object.assign(new Error('LibreOffice is not installed, so CorelDRAW files cannot be rendered. Install it from https://www.libreoffice.org/download/ (or set CDR_STUDIO_SOFFICE to soffice\'s path).'), { code: 'NO_LIBREOFFICE' }));

  const job = queue.then(async () => {
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'cdr-studio-out-'));
    try {
      let spec = fmt.filter;
      const w = Math.round(Number(options.width) || 0);
      const h = Math.round(Number(options.height) || 0);
      if (fmt.raster && (w > 0 || h > 0)) {
        const opts = {};
        if (w > 0) opts.PixelWidth = { type: 'long', value: String(Math.min(w, 20000)) };
        if (h > 0) opts.PixelHeight = { type: 'long', value: String(Math.min(h, 20000)) };
        spec += ':' + JSON.stringify(opts);
      }
      const args = [
        '--headless', '--norestore', '--nologo', '--nodefault', '--nolockcheck',
        `-env:UserInstallation=${pathToFileURL(profileDir).href}`,
        '--convert-to', spec, '--outdir', work, inputPath,
      ];
      const { code, out } = await run(bin, args, options.timeoutMs || 180000);
      const produced = (await fsp.readdir(work)).filter((f) => !f.startsWith('.'));
      if (!produced.length) {
        const detail = out.split(/\r?\n/).filter((l) => l && !/javaldx|java may not/i.test(l)).join(' ').trim();
        throw new Error(`LibreOffice could not convert this file${code ? ` (exit code ${code})` : ''}. ${detail || 'The file may be damaged or use features libcdr does not support.'}`.trim());
      }
      const outDir = options.outDir || path.dirname(inputPath);
      await fsp.mkdir(outDir, { recursive: true });
      const base = options.outName || path.basename(inputPath, path.extname(inputPath));
      const target = path.join(outDir, `${base}.${format}`);
      await fsp.copyFile(path.join(work, produced[0]), target);
      return target;
    } finally {
      await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  });
  queue = job.catch(() => {});
  return job;
}

module.exports = { FORMATS, findSoffice, sofficeVersion, convert, svgAspect };
