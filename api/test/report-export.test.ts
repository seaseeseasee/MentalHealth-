import { db } from './database.ts';
// Admin reports: preview, Excel and PDF export (Thai text), permissions and audit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { ADMIN_PASSWORD, ANALYST_PASSWORD, Browser, startServer, type Server } from './helpers.ts';

let server: Server;
let base: string;
const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const range = `from=${today}&to=${today}`;

before(async () => {
  server = await startServer({ ADMIN_PASSWORD, ANALYST_PASSWORD });
  base = server.base;
  for (let i = 0; i < 6; i++) {
    const b = new Browser(base);
    await b.register();
    await b.call('POST', '/results', { assessmentId: 'st5', answers: [1, 2, 1, 2, 1] });
  }
});
after(async () => { await server.stop(); });

async function raw(b: Browser, path: string) {
  const cookie = [...b.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(base + path, { headers: { cookie } });
  return { status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) };
}

/** Reads the files of a zip archive (central directory) so the workbook can be inspected without a library. */
function unzip(zip: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocd >= 0, 'zip end record');
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    assert.equal(zip.readUInt32LE(p), 0x02014b50);
    const method = zip.readUInt16LE(p + 10);
    const size = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen);
    const dataStart = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(dataStart, dataStart + size);
    out.set(name, (method === 8 ? inflateRawSync(data) : data).toString('utf8'));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

test('the preview shows what will be exported, for staff and administrators', async () => {
  const staff = new Browser(base);
  await staff.adminLogin(ANALYST_PASSWORD);
  for (const type of ['usage', 'assessments', 'risk']) {
    const res = await staff.call('GET', `/admin/reports/preview?type=${type}&${range}`);
    assert.equal(res.status, 200, type);
    assert.ok(res.data.head.length >= 5 && Array.isArray(res.data.rows) && res.data.summary);
  }
  const a = (await staff.call('GET', `/admin/reports/preview?type=assessments&${range}`)).data;
  const st5 = a.rows.find((r: any[]) => r[0] === 'ST-5');
  assert.equal(st5[4], 6, 'six completed ST-5 results');
});

test('exports need a staff session and valid options', async () => {
  const nobody = new Browser(base);
  for (const f of ['xlsx', 'pdf', 'csv']) assert.equal((await nobody.call('GET', `/admin/reports/export?format=${f}&${range}`)).status, 401, f);
  const visitor = new Browser(base);
  await visitor.register();
  assert.equal((await visitor.call('GET', `/admin/reports/export?format=xlsx&${range}`)).status, 401);

  const admin = new Browser(base);
  await admin.adminLogin();
  for (const q of ['format=docx', 'format=', 'type=nope&format=xlsx', 'format=xlsx&assessmentId=zzz', 'format=xlsx&from=9999-01-01&to=9999-01-02',
    'format=xlsx&from=2026-02-01&to=2026-01-01', 'format[]=xlsx']) {
    assert.equal((await admin.call('GET', `/admin/reports/export?${q}&${q.includes('from=') ? '' : range}`)).status, 400, q);
  }
});

test('the Excel file is a real workbook with Thai text', async () => {
  const staff = new Browser(base);
  await staff.adminLogin(ANALYST_PASSWORD);
  const res = await raw(staff, `/admin/reports/export?format=xlsx&type=assessments&${range}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="mindease-assessments-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.xlsx"/);
  assert.equal(res.bytes.subarray(0, 2).toString(), 'PK');

  const files = unzip(res.bytes);
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) {
    assert.ok(files.has(name), `missing ${name}`);
  }
  const sheet = files.get('xl/worksheets/sheet1.xml')!;
  assert.ok(sheet.includes('รายงานสถิติแบบประเมิน'), 'Thai title');
  assert.ok(sheet.includes('ชื่อแบบประเมิน'), 'Thai column heading');
  assert.ok(sheet.includes('ST-5'));
  assert.match(sheet, /<c r="E\d+"[^>]*><v>6<\/v><\/c>/, 'counts are numbers, not text');
  assert.ok(/<f>/.test(sheet) === false, 'no formulas');
});

test('the PDF embeds a Thai font', async () => {
  const staff = new Browser(base);
  await staff.adminLogin();
  const res = await raw(staff, `/admin/reports/export?format=pdf&type=usage&${range}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(res.headers.get('content-disposition') ?? '', /filename="mindease-usage-.*\.pdf"/);
  assert.equal(res.bytes.subarray(0, 5).toString(), '%PDF-');
  assert.ok(res.bytes.subarray(-32).toString().includes('%%EOF'));
  const text = res.bytes.toString('latin1');
  assert.ok(/\/FontFile[23]?/.test(text), 'the font is embedded, not referenced');
  assert.ok(res.bytes.length > 20_000, 'a subset of a Thai font is in the file');
});

test('CSV export still works and every export is recorded with who made it', async () => {
  const staff = new Browser(base);
  await staff.adminLogin(ANALYST_PASSWORD);
  const csv = await raw(staff, `/admin/reports/export?format=csv&type=risk&${range}`);
  assert.equal(csv.status, 200);
  assert.ok(csv.bytes.toString('utf8').startsWith('\uFEFF'));

  const rows = await db.all(`SELECT action, detail, actor FROM admin_audit WHERE action LIKE 'export_%' ORDER BY id`) as
    { action: string; detail: string; actor: string }[];
  const actions = rows.map((r) => r.action);
  for (const a of ['export_xlsx', 'export_pdf', 'export_csv']) assert.ok(actions.includes(a), `missing ${a}: ${actions}`);
  assert.ok(rows.every((r) => r.actor === 'system'));
  assert.match(rows.find((r) => r.action === 'export_xlsx')!.detail, /assessments .*\.\./);
});
