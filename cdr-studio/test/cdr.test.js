'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { identify, publicInfo } = require('../src/cdr');
const { readZip, writeZip } = require('../src/zip');
const { parseRecords, RECORD_FORMATS } = require('../src/records');
const { createServer } = require('../src/server');
const { findSoffice, svgAspect } = require('../src/convert');

// A 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

function riff(form, chunks) {
  const body = Buffer.concat(chunks.map(([id, data]) => {
    const h = Buffer.alloc(8);
    h.write(id, 0, 'latin1');
    h.writeUInt32LE(data.length, 4);
    return Buffer.concat([h, data, Buffer.alloc(data.length & 1)]);
  }));
  const h = Buffer.alloc(12);
  h.write('RIFF', 0, 'latin1');
  h.writeUInt32LE(body.length + 4, 4);
  h.write(form, 8, 'latin1');
  return Buffer.concat([h, body]);
}

function dib(width, height) {
  const hdr = Buffer.alloc(40);
  hdr.writeUInt32LE(40, 0);
  hdr.writeInt32LE(width, 4);
  hdr.writeInt32LE(height, 8);
  hdr.writeUInt16LE(1, 12);
  hdr.writeUInt16LE(24, 14);
  const rowBytes = Math.ceil((width * 3) / 4) * 4;
  return Buffer.concat([hdr, Buffer.alloc(rowBytes * height, 0x80)]);
}

function modernCdr() {
  const vrsn = Buffer.alloc(16);
  vrsn.writeInt32LE(-1, 0);
  vrsn.writeUInt32LE(2, 4);
  vrsn.writeUInt16LE(2400, 8);
  const root = riff('CDRN', [['vrsn', vrsn], ['LIST', Buffer.from('doc ')]]);
  const metadata = `<?xml version="1.0"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description>
    <xmp:CreateDate>2025-01-02T03:04:05Z</xmp:CreateDate>
    <dc:title><rdf:Alt><rdf:li xml:lang="x-default">Shop sign &amp; logo</rdf:li></rdf:Alt></dc:title>
    <dc:creator><rdf:Seq><rdf:li>Pat</rdf:li></rdf:Seq></dc:creator>
    <cdrinfo:FontsUsed><rdf:Bag><rdf:li>Arial</rdf:li><rdf:li>Poppins</rdf:li></rdf:Bag></cdrinfo:FontsUsed>
    <cdr:ProductName>CorelDRAW 2022</cdr:ProductName><cdr:AppVersion>2400</cdr:AppVersion>
    </rdf:Description></rdf:RDF></x:xmpmeta>`;
  const container = `<?xml version="1.0"?><container><rootfiles>
    <rootfile crl:file-kind="main" full-path="content/root.dat" media-type="x" />
    <rootfile crl:file-kind="thumbnail" crl:image-height="1" crl:image-width="1" full-path="previews/thumbnail.png" media-type="image/png" />
    <rootfile crl:caption=":[Front];en:[Front];" crl:file-kind="page" crl:image-height="1" crl:image-width="1" crl:index="1" full-path="previews/page1.png" media-type="image/png" />
    <rootfile crl:caption=":[Back];" crl:file-kind="page" crl:index="2" full-path="previews/page2.png" media-type="image/png" />
    </rootfiles></container>`;
  return writeZip([
    { name: 'mimetype', data: Buffer.from('application/x-vnd.corel.zcf.draw.document+zip'), store: true },
    { name: 'content/root.dat', data: root },
    { name: 'META-INF/metadata.xml', data: Buffer.from(metadata) },
    { name: 'META-INF/container.xml', data: Buffer.from(container) },
    { name: 'previews/thumbnail.png', data: PNG, store: true },
    { name: 'previews/page1.png', data: PNG, store: true },
    { name: 'previews/page2.png', data: PNG, store: true },
  ]);
}

test('zip writer and reader round-trip', () => {
  const zip = writeZip([{ name: 'a.txt', data: Buffer.from('hello') }, { name: 'dir/b.bin', data: Buffer.alloc(1000, 7), store: true }]);
  const entries = readZip(zip);
  assert.equal(entries.get('a.txt').read().toString(), 'hello');
  assert.equal(entries.get('dir/b.bin').read().length, 1000);
});

test('reads a CorelDRAW X6+ (ZIP) file: version, metadata, previews and pages', () => {
  const info = identify(modernCdr(), 'sign.cdr');
  assert.equal(info.kind, 'cdr');
  assert.equal(info.container, 'zip');
  assert.equal(info.version, 24);
  assert.equal(info.product, 'CorelDRAW 2022');
  assert.equal(info.label, 'CorelDRAW 2022 drawing');
  assert.equal(info.metadata.title, 'Shop sign & logo');
  assert.equal(info.metadata.author, 'Pat');
  assert.deepEqual(info.metadata.fonts, ['Arial', 'Poppins']);
  assert.equal(info.pageCount, 2);
  assert.deepEqual(info.previews.map((p) => p.name), ['Thumbnail', 'Front', 'Back']);
  assert.ok(info.previews[0].data.equals(PNG));
  assert.equal(info.renderable, true);
  const pub = publicInfo(info);
  assert.equal(pub.previews[0].data, undefined);
  assert.equal(pub.previews[2].index, 2);
});

test('reads an old RIFF CorelDRAW file and turns its DISP preview into a BMP', () => {
  const vrsn = Buffer.alloc(2);
  vrsn.writeUInt16LE(1300);
  const disp = Buffer.concat([Buffer.alloc(4), dib(3, 2)]);
  const info = identify(riff('CDRD', [['vrsn', vrsn], ['DISP', disp], ['LIST', Buffer.from('page')]]), 'old.cdr');
  assert.equal(info.kind, 'cdr');
  assert.equal(info.container, 'riff');
  assert.equal(info.version, 13);
  assert.equal(info.product, 'CorelDRAW X3');
  assert.equal(info.previews.length, 1);
  const bmp = info.previews[0].data;
  assert.equal(bmp.toString('latin1', 0, 2), 'BM');
  assert.equal(bmp.readUInt32LE(2), bmp.length);
  assert.equal(bmp.readUInt32LE(10), 54);
  assert.equal(info.previews[0].width, 3);
});

test('falls back to the form letter for the version, and flags very old files', () => {
  assert.equal(identify(riff('CDR9', [['LIST', Buffer.alloc(4)]])).version, 9);
  assert.equal(identify(riff('CDRA', [['LIST', Buffer.alloc(4)]])).version, 10);
  const old = identify(riff('CDR5', [['LIST', Buffer.alloc(4)]]));
  assert.equal(old.version, 5);
  assert.ok(old.warnings.some((w) => /limited support/.test(w)));
});

test('recognises CDT templates and CMX files', () => {
  const t = identify(riff('CDTC', [['LIST', Buffer.alloc(4)]]), 'x.cdt');
  assert.equal(t.template, true);
  assert.equal(t.sourceExt, 'cdt');
  assert.match(t.label, /template/);
  const cmx = identify(riff('CMX1', [['cont', Buffer.alloc(4)]]), 'x.cmx');
  assert.equal(cmx.kind, 'cmx');
  assert.equal(cmx.renderable, true);
});

test('detects files that only carry a .cdr name', () => {
  const svg = identify(Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'), 'logo.cdr');
  assert.equal(svg.kind, 'svg');
  assert.equal(svg.sourceExt, 'svg');
  const pdf = identify(Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(100)]), 'x.cdr');
  assert.equal(pdf.kind, 'pdf');
  const junk = identify(Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 'x.cdr');
  assert.equal(junk.kind, 'unknown');
  assert.equal(junk.renderable, false);
  const zipNotCdr = identify(writeZip([{ name: 'a.txt', data: Buffer.from('x') }]), 'x.cdr');
  assert.equal(zipNotCdr.kind, 'unknown');
});

test('parses Asterisk call detail records', () => {
  const text = [
    '"","1001","2002","from-internal","""Alice"" <1001>","SIP/1001-0001","SIP/2002-0002","Dial","SIP/2002,30","2026-11-30 09:00:01","2026-11-30 09:00:05","2026-11-30 09:03:10",189,185,"ANSWERED","DOCUMENTATION","1701.1",""',
    '"","1003","5551234","from-internal","\\"Bob\\" <1003>","SIP/1003-0003","","Dial","SIP/trunk","2026-11-30 10:12:00","","2026-11-30 10:12:30",30,0,"NO ANSWER","DOCUMENTATION","1702.4",""',
  ].join('\n');
  const info = identify(Buffer.from(text), 'Master.cdr');
  assert.equal(info.kind, 'records');
  assert.equal(info.records.format, 'asterisk');
  assert.equal(info.records.rows.length, 2);
  assert.equal(info.records.rows[0][4], '"Alice" <1001>');
  assert.equal(info.records.rows[1][4], '"Bob" <1003>');
  assert.equal(info.records.rows[0][8], 'SIP/2002,30');
  assert.equal(info.records.rows[1][14], 'NO ANSWER');
});

test('parses headed CDR exports and converts them', () => {
  const r = parseRecords(Buffer.from('Date;Caller;Called;Duration\n2026-01-01 10:00;+911234;+919876;65\n2026-01-01 11:00;+911234;+915555;5\n'));
  assert.deepEqual(r.columns, ['Date', 'Caller', 'Called', 'Duration']);
  assert.equal(r.rows.length, 2);
  assert.equal(r.delimiter, ';');
  const csv = RECORD_FORMATS.csv.build(r).toString('utf8');
  assert.match(csv, /^﻿Date,Caller,Called,Duration\r\n2026-01-01 10:00,\+911234/);
  assert.deepEqual(JSON.parse(RECORD_FORMATS.json.build(r))[1], { Date: '2026-01-01 11:00', Caller: '+911234', Called: '+915555', Duration: '5' });
  const xlsx = readZip(RECORD_FORMATS.xlsx.build(r));
  const sheet = xlsx.get('xl/worksheets/sheet1.xml').read().toString();
  assert.match(sheet, /<c r="D2"><v>65<\/v><\/c>/);
  assert.match(sheet, /<t xml:space="preserve">\+911234<\/t>/);
});

test('reads the page proportions from an SVG', () => {
  assert.equal(svgAspect('<svg width="297mm" height="420mm" viewBox="0 0 29700 42000">'), 29700 / 42000);
  assert.equal(svgAspect('<svg width="200" height="100">'), 2);
});

test('web server: upload, details, previews, records export, close', async (t) => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const status = await (await fetch(`${base}/api/status`)).json();
  assert.ok(status.formats.some((f) => f.id === 'pdf'));

  const up = await fetch(`${base}/api/files?name=${encodeURIComponent('sign.cdr')}`, { method: 'POST', body: modernCdr() });
  assert.equal(up.status, 201);
  const info = await up.json();
  assert.equal(info.product, 'CorelDRAW 2022');
  const prev = await fetch(`${base}/api/files/${info.id}/preview/1?download`);
  assert.equal(prev.headers.get('content-type'), 'image/png');
  assert.match(prev.headers.get('content-disposition'), /sign-front\.png/);
  assert.ok(Buffer.from(await prev.arrayBuffer()).equals(PNG));

  const rec = await (await fetch(`${base}/api/files?name=calls.cdr`, { method: 'POST', body: 'src,dst,duration\n100,200,30\n101,201,40\n' })).json();
  assert.equal(rec.kind, 'records');
  const rows = await (await fetch(`${base}/api/files/${rec.id}/records`)).json();
  assert.equal(rows.total, 2);
  const csv = await fetch(`${base}/api/files/${rec.id}/export/csv`);
  assert.match(csv.headers.get('content-disposition'), /calls\.csv/);
  assert.match(await csv.text(), /src,dst,duration/);

  const cross = await fetch(`${base}/api/files?name=x.cdr`, { method: 'POST', body: 'x', headers: { Origin: 'https://evil.example' } });
  assert.equal(cross.status, 403);

  assert.equal((await fetch(`${base}/api/files/${rec.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${base}/api/files/${rec.id}`)).status, 404);
  assert.equal((await fetch(`${base}/../package.json`)).status, 404);
  assert.match(await (await fetch(`${base}/`)).text(), /CDR Studio/);
});

test('web server: renders and converts through LibreOffice', { skip: !findSoffice() && 'LibreOffice not installed' }, async (t) => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const svg = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect x="10" y="10" width="180" height="80" fill="#1f6f5c"/></svg>';
  const info = await (await fetch(`${base}/api/files?name=disguised.cdr`, { method: 'POST', body: svg })).json();
  assert.equal(info.kind, 'svg');
  const pdf = await fetch(`${base}/api/files/${info.id}/export/pdf`);
  assert.equal(pdf.status, 200);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).toString('latin1', 0, 5), '%PDF-');
  const png = Buffer.from(await (await fetch(`${base}/api/files/${info.id}/export/png?width=300`)).arrayBuffer());
  assert.equal(png.readUInt32BE(16), 300);
  assert.ok(Math.abs(png.readUInt32BE(20) - 150) <= 2);
});
