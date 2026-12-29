'use strict';

const { u16, matchBracket } = require('../util/bytes.cjs');

const TYPE_NAMES = ['NOTE', 'PAGE', 'STROKE', 'IMAGE', 'COVER', 'PDF'];

function sliceJpeg(b, start) {
  for (let i = start + 2; i < b.length - 1; i++) {
    if (b[i] === 0xff && b[i + 1] === 0xd9) return b.subarray(start, i + 2);
  }
  return b.subarray(start);
}

function slicePng(b, start) {
  const iend = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  const at = b.indexOf(iend, start);
  return b.subarray(start, at > 0 ? at + 8 : b.length);
}

// Payload boundaries are located by magic bytes / balanced JSON. The record
// header's payloadLen is not reliable for records with trailing binary data.
function scanRecords(b) {
  const out = [];
  for (let i = 0; i + 8 < b.length; i++) {
    if (b[i] !== 0 || b[i + 1] !== 0 || b[i + 2] !== 0 || b[i + 3] !== 1) continue;
    const nameLen = u16(b, i + 4);
    if (nameLen < 3 || nameLen > 8) continue;
    let name = '';
    let ok = true;
    for (let j = 0; j < nameLen; j++) {
      const c = b[i + 6 + j];
      if (c < 0x41 || c > 0x5a) {
        ok = false;
        break;
      }
      name += String.fromCharCode(c);
    }
    if (!ok || TYPE_NAMES.indexOf(name) < 0) continue;

    let q = i + 6 + nameLen;
    const nsLen = u16(b, q);
    q += 2;
    if (nsLen > 8) continue;
    q += nsLen;
    const idLen = u16(b, q);
    q += 2;
    if (idLen > 200) continue;
    const id = b.toString('utf8', q, q + idLen);
    q += idLen;
    q += 8; // flags + payloadLen
    const refLen = u16(b, q);
    q += 2;
    if (refLen > 200) continue;
    const ref = b.toString('utf8', q, q + refLen);
    q += refLen;

    let ps = -1;
    let kind = '';
    for (let k = q; k < Math.min(b.length, q + 300); k++) {
      const c = b[k];
      if (c === 0x25 && b[k + 1] === 0x50 && b[k + 2] === 0x44 && b[k + 3] === 0x46) {
        ps = k;
        kind = 'pdf';
        break;
      }
      if (c === 0x7b || c === 0x5b) {
        ps = k;
        kind = 'json';
        break;
      }
      if (c === 0xff && b[k + 1] === 0xd8) {
        ps = k;
        kind = 'jpeg';
        break;
      }
      if (c === 0x89 && b[k + 1] === 0x50 && b[k + 2] === 0x4e && b[k + 3] === 0x47) {
        ps = k;
        kind = 'png';
        break;
      }
    }
    if (ps < 0) continue;

    const rec = { off: i, name, id, ref, json: null, blob: null, end: ps };
    if (kind === 'pdf') {
      const end = b.indexOf(Buffer.from('%%EOF'), ps);
      rec.blob = Buffer.from(b.subarray(ps, end > 0 ? end + 5 : b.length));
      rec.end = ps + rec.blob.length;
    } else if (kind === 'json') {
      const end = matchBracket(b, ps);
      if (end < 0) continue;
      let parsed = null;
      try {
        parsed = JSON.parse(b.toString('utf8', ps, end + 1));
      } catch (e) {
        continue;
      }
      rec.json = parsed;
      rec.end = end + 1;
      if (name === 'IMAGE') {
        const tail = b.subarray(end + 1, Math.min(b.length, end + 64));
        const jpgAt = tail.indexOf(Buffer.from([0xff, 0xd8]));
        const pngAt = tail.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
        let at = -1;
        let k2 = '';
        if (pngAt >= 0 && (jpgAt < 0 || pngAt < jpgAt)) {
          at = pngAt;
          k2 = 'png';
        } else if (jpgAt >= 0) {
          at = jpgAt;
          k2 = 'jpeg';
        }
        if (at >= 0) {
          const bs = end + 1 + at;
          rec.blob = k2 === 'png' ? Buffer.from(slicePng(b, bs)) : Buffer.from(sliceJpeg(b, bs));
          rec.end = bs + rec.blob.length;
        }
      }
    } else if (kind === 'png') {
      rec.blob = Buffer.from(slicePng(b, ps));
      rec.end = ps + rec.blob.length;
    } else {
      rec.blob = Buffer.from(sliceJpeg(b, ps));
      rec.end = ps + rec.blob.length;
    }
    out.push(rec);
    i = rec.end - 1;
  }
  return out;
}

module.exports = { TYPE_NAMES, scanRecords, sliceJpeg, slicePng };
