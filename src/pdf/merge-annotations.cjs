'use strict';

const zlib = require('zlib');
const { num } = require('../util/format.cjs');

class MergeError extends Error {}

function resolveInherited(o, byNum, re) {
  let cur = o;
  let depth = 0;
  while (cur && depth++ < 12) {
    const m = cur.body.match(re);
    if (m) return m;
    const parent = cur.body.match(/\/Parent\s+(\d+)\s+0\s+R/);
    if (!parent) return null;
    cur = byNum.get(Number(parent[1]));
  }
  return null;
}

function resolveMediaBox(o, byNum) {
  const m = resolveInherited(
    o,
    byNum,
    /\/MediaBox\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/,
  );
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] : null;
}

function resolveRotation(o, byNum) {
  const m = resolveInherited(o, byNum, /\/Rotate\s+(-?\d+)/);
  const value = m ? Number(m[1]) : 0;
  return ((value % 360) + 360) % 360;
}

function extractContentsRefs(body) {
  const arr = body.match(/\/Contents\s*\[([^\]]*)\]/s);
  if (arr) {
    const refs = [...arr[1].matchAll(/(\d+)\s+0\s+R/g)].map((x) => Number(x[1]));
    return refs.length ? refs : null;
  }
  const single = body.match(/\/Contents\s+(\d+)\s+0\s+R/);
  if (single) return [Number(single[1])];
  if (/\/Contents\s+\d+\s+0\s+obj/.test(body)) return null;
  return [];
}

function rewriteContents(body, newRef) {
  const arr = body.match(/\/Contents\s*\[([^\]]*)\]\s*/s);
  if (arr) {
    const inner = arr[1].trim();
    return body.replace(arr[0], '/Contents [' + (inner ? inner + ' ' : '') + newRef + ' 0 R] ');
  }
  const single = body.match(/\/Contents\s+(\d+)\s+0\s+R/);
  if (single) {
    return body.replace(single[0], '/Contents [' + single[1] + ' 0 R ' + newRef + ' 0 R]');
  }
  const idx = body.lastIndexOf('>>');
  if (idx < 0) return null;
  return body.slice(0, idx) + '/Contents ' + newRef + ' 0 R\n' + body.slice(idx);
}

function findRootNum(s, byNum) {
  const trailer = s.match(/\/Root\s+(\d+)\s+0\s+R/);
  if (trailer) return Number(trailer[1]);
  for (const [n, o] of byNum) {
    if (/\/Type\s*\/Catalog/.test(o.body)) return n;
  }
  return 0;
}

function lastStartxref(s) {
  const at = s.lastIndexOf('startxref');
  if (at < 0) return -1;
  const m = s.slice(at + 9).match(/(\d+)/);
  return m ? Number(m[1]) : -1;
}

function collectPageNumbers(byNum) {
  let rootNum = 0;
  for (const [n, o] of byNum) {
    if (!/\/Type\s*\/Catalog/.test(o.body)) continue;
    const m = o.body.match(/\/Pages\s+(\d+)\s+0\s+R/);
    if (m) {
      rootNum = Number(m[1]);
      break;
    }
  }
  const out = [];
  if (!rootNum) return out;
  const seen = new Set();
  const walk = (n, depth) => {
    if (depth > 60 || seen.has(n)) return;
    seen.add(n);
    const o = byNum.get(n);
    if (!o) return;
    if (/\/Type\s*\/Page[^s]/.test(o.body)) {
      out.push(n);
      return;
    }
    const kids = o.body.match(/\/Kids\s*\[([^\]]*)\]/s);
    if (!kids) return;
    for (const r of kids[1].matchAll(/(\d+)\s+0\s+R/g)) walk(Number(r[1]), depth + 1);
  };
  walk(rootNum, 0);
  return out;
}

// Skip stream bodies by /Length so binary data cannot terminate the object scan.
function scanPdfObjects(s) {
  const objs = [];
  const re = /(\d+)\s+0\s+obj\b/g;
  let m;
  while ((m = re.exec(s))) {
    const n = Number(m[1]);
    const start = m.index + m[0].length;
    const endObj = s.indexOf('endobj', start);
    if (endObj < 0) {
      re.lastIndex = start;
      continue;
    }
    const win = s.slice(start, Math.min(start + 8192, endObj));
    const streamAt = win.indexOf('stream');
    if (streamAt >= 0) {
      const dict = win.slice(0, streamAt);
      let dataStart = start + streamAt + 6;
      if (s[dataStart] === '\r') dataStart += 1;
      if (s[dataStart] === '\n') dataStart += 1;
      const lenM = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
      if (lenM && Number(lenM[1]) > 0) {
        const dataEnd = dataStart + Number(lenM[1]);
        const e2 = s.indexOf('endobj', dataEnd);
        const next = e2 > 0 ? e2 + 6 : dataEnd;
        objs.push({ num: n, dict, stream: true, dataStart, dataEnd, end: next });
        re.lastIndex = next;
        continue;
      }
      objs.push({ num: n, dict, stream: true, dataStart, dataEnd: endObj, end: endObj + 6 });
      re.lastIndex = endObj + 6;
      continue;
    }
    objs.push({ num: n, body: s.slice(start, endObj), stream: false, end: endObj + 6 });
    re.lastIndex = endObj + 6;
  }
  return objs;
}

function expandObjStm(s, objs, map) {
  for (const o of objs) {
    if (!o.stream || !/\/Type\s*\/ObjStm/.test(o.dict)) continue;
    const n = Number((o.dict.match(/\/N\s+(\d+)/) || [])[1]);
    const first = Number((o.dict.match(/\/First\s+(\d+)/) || [])[1]);
    if (!n || !first || o.dataEnd <= o.dataStart) continue;
    let data;
    try {
      data = zlib.inflateSync(Buffer.from(s.slice(o.dataStart, o.dataEnd), 'latin1')).toString('latin1');
    } catch (e) {
      continue;
    }
    const head = data.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n; i++) {
      const n2 = head[i * 2];
      const off = head[i * 2 + 1];
      if (!Number.isFinite(n2) || !Number.isFinite(off)) continue;
      if (map.has(n2)) continue;
      const nextOff = i + 1 < n ? head[(i + 1) * 2 + 1] : data.length - first;
      map.set(n2, { num: n2, body: data.slice(first + off, first + nextOff) });
    }
  }
}

// pages: [{ w, h }] in notebook page order; inks: matching PDF content streams.
// Returns { ok: true, buffer, note } or { ok: false, error }.
function mergeAnnotations(buf, pages, inks) {
  try {
    const s = buf.toString('latin1');
    if (/\/Encrypt/.test(s)) throw new MergeError('PDF 有加密');

    const objs = scanPdfObjects(s);
    if (!objs.length) throw new MergeError('没有可解析对象');
    const byNum = new Map();
    for (const o of objs) {
      if (!byNum.has(o.num)) {
        byNum.set(o.num, { num: o.num, body: o.stream ? o.dict : o.body });
      }
    }
    expandObjStm(s, objs, byNum);
    let maxNum = 0;
    for (const n of byNum.keys()) if (n > maxNum) maxNum = n;

    let order = collectPageNumbers(byNum);
    if (!order.length) {
      order = [...byNum.keys()].filter((n) => /\/Type\s*\/Page[^s]/.test(byNum.get(n).body));
    }
    if (!order.length) throw new MergeError('没有页面');

    const info = [];
    for (const n of order) {
      const o = byNum.get(n);
      if (!o || !/\/Type\s*\/Page[^s]/.test(o.body)) {
        throw new MergeError('页对象不在普通对象里');
      }
      if (/\/stream\b/.test(o.body)) throw new MergeError('页对象解析异常');
      const rot = resolveRotation(o, byNum);
      const mb = resolveMediaBox(o, byNum);
      if (!mb) throw new MergeError('读不到 MediaBox');
      const contents = extractContentsRefs(o.body);
      if (!contents) throw new MergeError('/Contents 结构不支持');
      info.push({ num: n, body: o.body, mb, contents, rot });
    }
    const overlap = Math.min(info.length, pages.length);

    const parts = [];
    let offset = buf.length;
    const xref = [];
    const rewrites = [];
    let nextNum = maxNum + 1;
    let rotatedPages = 0;

    for (let i = 0; i < overlap; i++) {
      const ink = inks[i];
      if (!ink) continue;
      const pg = pages[i];
      const inf = info[i];
      const [llx, lly, urx, ury] = inf.mb;
      const pw = urx - llx;
      const ph = ury - lly;
      if (!(pw > 0 && ph > 0 && pg.w > 0 && pg.h > 0)) {
        throw new MergeError('页面尺寸异常');
      }

      // Notebook pages use top-left/y-down display coordinates. Convert the
      // display rectangle back into PDF content space, accounting for /Rotate.
      const R = inf.rot || 0;
      const dispW = R === 90 || R === 270 ? ph : pw;
      const dispH = R === 90 || R === 270 ? pw : ph;
      const sxd = dispW / pg.w;
      const syd = dispH / pg.h;
      const sx0 = pw / pg.w;
      const sy0 = ph / pg.h;
      let a;
      let b;
      let c;
      let d;
      let e;
      let f;
      if (R === 180) {
        a = -sx0; b = 0; c = 0; d = sy0; e = urx; f = lly;
      } else if (R === 90) {
        a = 0; b = sxd; c = syd; d = 0; e = llx; f = lly;
      } else if (R === 270) {
        a = 0; b = -sxd; c = -syd; d = 0; e = urx; f = ury;
      } else {
        a = sx0; b = 0; c = 0; d = -sy0; e = llx; f = ury;
      }
      const content =
        'q\n' +
        num(a) + ' ' + num(b) + ' ' + num(c) + ' ' + num(d) + ' ' + num(e) + ' ' + num(f) +
        ' cm\n' + ink + '\nQ\n';
      if (R) rotatedPages++;
      const cbuf = Buffer.from(content, 'latin1');
      const objNum = nextNum++;
      const head = Buffer.from(objNum + ' 0 obj\n<< /Length ' + cbuf.length + ' >>\nstream\n', 'latin1');
      const tail = Buffer.from('\nendstream\nendobj\n', 'latin1');
      xref.push({ num: objNum, off: offset });
      offset += head.length + cbuf.length + tail.length;
      parts.push(head, cbuf, tail);

      const newBody = rewriteContents(inf.body, objNum);
      if (!newBody) throw new MergeError('改写页对象失败');
      rewrites.push({ num: inf.num, body: newBody });
    }
    if (!rewrites.length) throw new MergeError('没有可合并的批注页');

    for (const rw of rewrites) {
      const body = Buffer.from(rw.num + ' 0 obj' + rw.body + 'endobj\n', 'latin1');
      xref.push({ num: rw.num, off: offset });
      offset += body.length;
      parts.push(body);
    }

    xref.sort((a2, b2) => a2.num - b2.num);
    let xt = 'xref\n';
    for (let i = 0; i < xref.length; i++) {
      let j = i;
      while (j + 1 < xref.length && xref[j + 1].num === xref[j].num + 1) j++;
      xt += xref[i].num + ' ' + (j - i + 1) + '\n';
      for (let k = i; k <= j; k++) {
        xt += String(xref[k].off).padStart(10, '0') + ' 00000 n \n';
      }
      i = j;
    }

    const rootNum = findRootNum(s, byNum);
    if (!rootNum) throw new MergeError('找不到 /Root');
    const prev = lastStartxref(s);
    if (prev < 0) throw new MergeError('找不到 startxref');

    const xrefOffset = offset;
    const trailer =
      'trailer\n<< /Size ' + nextNum + ' /Root ' + rootNum + ' 0 R /Prev ' + prev +
      ' >>\nstartxref\n' + xrefOffset + '\n%%EOF\n';
    const outBuf = Buffer.concat([buf, ...parts, Buffer.from(xt + trailer, 'latin1')]);
    if (String(xrefOffset) !== String(outBuf.length - Buffer.byteLength(xt + trailer, 'latin1'))) {
      throw new MergeError('偏移自检失败');
    }

    const notes = [];
    if (info.length !== pages.length) {
      notes.push('PDF ' + info.length + ' 页 vs 笔记本 ' + pages.length + ' 页，仅对齐前 ' + overlap + ' 页');
    }
    if (rotatedPages) notes.push(rotatedPages + ' 页带 /Rotate，已按旋转校正');
    return { ok: true, buffer: outBuf, note: notes.join('；') };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

module.exports = {
  mergeAnnotations,
  scanPdfObjects,
  collectPageNumbers,
  resolveMediaBox,
  resolveRotation,
};
