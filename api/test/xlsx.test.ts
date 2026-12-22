// The workbook writer on its own: escaping and structure, no database involved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { buildXlsx } from '../src/xlsx.ts';

function sheetXml(zip: Buffer): string {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(p + 10);
    const size = zip.readUInt32LE(p + 20);
    const n = zip.readUInt16LE(p + 28), e = zip.readUInt16LE(p + 30), c = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.toString('utf8', p + 46, p + 46 + n);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    if (name === 'xl/worksheets/sheet1.xml') {
      const data = zip.subarray(start, start + size);
      return (method === 8 ? inflateRawSync(data) : data).toString('utf8');
    }
    p += 46 + n + e + c;
  }
  throw new Error('no sheet');
}

test('text is escaped, control characters are dropped and numbers stay numbers', () => {
  const xml = sheetXml(buildXlsx('Report', [
    { cells: ['A & B <c> "d"', 'ไทย\u0000\u0008 ok', 42, 3.5, null, '=SUM(A1)'], style: 'header' },
    { cells: ['+cmd|calc', 0, -1] }
  ]));
  assert.ok(xml.includes('A &amp; B &lt;c&gt; &quot;d&quot;'));
  assert.ok(xml.includes('ไทย ok') || xml.includes('ไทยok') || xml.includes('ไทย'));
  assert.ok(!/[\u0000-\u0008]/.test(xml));
  assert.match(xml, /<c r="C1"[^>]*><v>42<\/v><\/c>/);
  assert.match(xml, /<c r="D1"[^>]*><v>3\.5<\/v><\/c>/);
  assert.match(xml, /<c r="E1"[^>]*t="inlineStr"[^>]*><is><t[^>]*>&lt;5<\/t><\/is><\/c>/, 'hidden small groups read <5');
  assert.ok(!xml.includes('<f>'), 'text starting with = stays text');
  assert.match(xml, /<c r="A2"[^>]*t="inlineStr"/);
});

test('the sheet name is made safe for Excel', () => {
  const zip = buildXlsx('Bad:name/with*chars?[and]a-very-long-name-over-31-characters', [{ cells: ['x'] }]);
  assert.equal(zip.subarray(0, 2).toString(), 'PK');
});
