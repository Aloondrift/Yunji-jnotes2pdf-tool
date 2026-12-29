'use strict';

const fs = require('fs');
const zlib = require('zlib');
const { le16, le32 } = require('../util/bytes.cjs');

function readZipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (le32(buf, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a valid ZIP: end of central directory not found');

  const count = le16(buf, eocd + 10);
  let off = le32(buf, eocd + 16);
  const entries = [];
  for (let n = 0; n < count; n++) {
    if (le32(buf, off) !== 0x02014b50) throw new Error('ZIP central directory corrupted');
    const method = le16(buf, off + 10);
    const compSize = le32(buf, off + 20);
    const nameLen = le16(buf, off + 28);
    const extraLen = le16(buf, off + 30);
    const commentLen = le16(buf, off + 32);
    const localOff = le32(buf, off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    entries.push({ name, method, compSize, localOff });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function readZipEntry(buf, entry) {
  const lo = entry.localOff;
  if (le32(buf, lo) !== 0x04034b50) throw new Error('ZIP local header corrupted');
  const nameLen = le16(buf, lo + 26);
  const extraLen = le16(buf, lo + 28);
  const start = lo + 30 + nameLen + extraLen;
  const raw = buf.subarray(start, start + entry.compSize);
  if (entry.method === 0) return Buffer.from(raw);
  if (entry.method === 8) return zlib.inflateRawSync(raw);
  throw new Error('unsupported ZIP compression method ' + entry.method);
}

function readContainer(buf) {
  const inner = readZipEntries(buf)
    .filter((entry) => /\.jzip$/i.test(entry.name))
    .sort((a, b) => b.compSize - a.compSize)[0];
  if (!inner) throw new Error('no .Jzip entry inside package');
  return readZipEntry(buf, inner);
}

function readInnerStream(file) {
  return readContainer(fs.readFileSync(file));
}

module.exports = { readContainer, readInnerStream, readZipEntries, readZipEntry };
