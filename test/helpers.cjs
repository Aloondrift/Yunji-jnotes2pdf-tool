'use strict';

const zlib = require('zlib');

function be16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(n, 0);
  return b;
}

function be32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0, 0);
  return b;
}

function le16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n, 0);
  return b;
}

function le32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0, 0);
  return b;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function record(name, id, ref, payload, ns = 'DB') {
  const nameBuf = Buffer.from(name, 'ascii');
  const nsBuf = Buffer.from(ns, 'ascii');
  const idBuf = Buffer.from(id, 'utf8');
  const refBuf = Buffer.from(ref, 'utf8');
  return Buffer.concat([
    be32(1),
    be16(nameBuf.length), nameBuf,
    be16(nsBuf.length), nsBuf,
    be16(idBuf.length), idBuf,
    be32(0),
    be32(payload.length),
    be16(refBuf.length), refBuf,
    payload,
  ]);
}

function jsonRecord(name, id, ref, json) {
  return record(name, id, ref, Buffer.from(JSON.stringify(json), 'utf8'));
}

function zipStore(name, data) {
  const nameBuf = Buffer.from(name, 'utf8');
  const crc = crc32(data);
  const local = Buffer.concat([
    le32(0x04034b50), le16(20), le16(0), le16(0), le16(0), le16(0),
    le32(crc), le32(data.length), le32(data.length),
    le16(nameBuf.length), le16(0), nameBuf, data,
  ]);
  const central = Buffer.concat([
    le32(0x02014b50), le16(20), le16(20), le16(0), le16(0), le16(0), le16(0),
    le32(crc), le32(data.length), le32(data.length),
    le16(nameBuf.length), le16(0), le16(0), le16(0), le16(0), le32(0),
    le32(0), nameBuf,
  ]);
  const eocd = Buffer.concat([
    le32(0x06054b50), le16(0), le16(0), le16(1), le16(1),
    le32(central.length), le32(local.length), le16(0),
  ]);
  return Buffer.concat([local, central, eocd]);
}

function buildJnotes(records, innerName = 'note.Jzip') {
  return zipStore(innerName, Buffer.concat(records));
}

function minimalPdf({ content = '0 0 m 10 10 l S\n', mediabox = [0, 0, 200, 400], rotate = 0 } = {}) {
  const contentBuf = Buffer.from(content, 'latin1');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [' + mediabox.join(' ') + '] /Contents 4 0 R' +
      (rotate ? ' /Rotate ' + rotate : '') + ' >>',
    '<< /Length ' + contentBuf.length + ' >>\nstream\n' + content + 'endstream',
  ];
  const chunks = [Buffer.from('%PDF-1.4\n', 'latin1')];
  let offset = chunks[0].length;
  const offsets = [];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(offset);
    const b = Buffer.from((i + 1) + ' 0 obj\n' + objects[i] + '\nendobj\n', 'latin1');
    chunks.push(b);
    offset += b.length;
  }
  const xrefAt = offset;
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (const off of offsets) xref += String(off).padStart(10, '0') + ' 00000 n \n';
  const trailer = 'trailer\n<< /Size ' + (objects.length + 1) +
    ' /Root 1 0 R >>\nstartxref\n' + xrefAt + '\n%%EOF\n';
  chunks.push(Buffer.from(xref + trailer, 'latin1'));
  return Buffer.concat(chunks);
}

module.exports = { crc32, zlib, record, jsonRecord, zipStore, buildJnotes, minimalPdf };
