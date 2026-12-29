'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { readInnerStream } = require('./jnotes/archive.cjs');
const { scanRecords } = require('./jnotes/records.cjs');
const { decodePng, jpegSize } = require('./render/images.cjs');
const { strokeCommands } = require('./render/strokes.cjs');
const { paperTextureKind, textureOps } = require('./render/paper.cjs');
const { Pdf } = require('./pdf/writer.cjs');
const { mergeAnnotations } = require('./pdf/merge-annotations.cjs');
const { num, rgbOf } = require('./util/format.cjs');
const { resolveOptions } = require('./options.cjs');

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MAX_MERGE_PDF_BYTES = 320 * 1024 * 1024;

function parseProps(value) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch (e) {
    return null;
  }
}

function outputPathFor(file, outDir) {
  return path.join(outDir, path.basename(file, path.extname(file)) + '.pdf');
}

/**
 * Convert one .Jnotes file to PDF.
 *
 * config: { texture?, pressure?, gridStep?, log? }
 */
function convertFile(file, outDir, config = {}) {
  const { log = () => {}, ...rawOptions } = config;
  const writeLog = typeof log === 'function' ? log : () => {};
  const options = resolveOptions(rawOptions);
  fs.mkdirSync(outDir, { recursive: true });

  const recs = scanRecords(readInnerStream(file));
  const noteRec = recs.find((r) => r.name === 'NOTE' && r.json);
  const title = (noteRec && noteRec.json.b) || path.basename(file, path.extname(file));
  const noteProps = parseProps(noteRec && noteRec.json && noteRec.json.p);

  const pages = recs
    .filter((r) => r.name === 'PAGE' && r.json)
    .map((r) => ({
      id: r.id,
      index: r.json.c | 0,
      w: r.json.k || 1240,
      h: r.json.l || 1754,
      props: parseProps(r.json.p),
      cover: r.json.d || '',
    }))
    .sort((a, b) => a.index - b.index);

  const strokeOps = new Map();
  const imageOps = new Map();
  let strokeTotal = 0;
  for (const r of recs) {
    if (r.name === 'STROKE' && Array.isArray(r.json) && r.json.length) {
      const ops = strokeOps.get(r.ref) || [];
      for (const st of r.json) {
        strokeTotal++;
        ops.push(...strokeCommands(st, options));
      }
      strokeOps.set(r.ref, ops);
    } else if (r.name === 'IMAGE' && r.blob) {
      const list = imageOps.get(r.ref) || [];
      list.push({ json: r.json || {}, blob: r.blob });
      imageOps.set(r.ref, list);
    }
  }
  const covers = recs.filter((r) => r.name === 'COVER' && r.blob);

  // Imported-PDF notebooks have no paper of their own. Never render their
  // blank PAGE records over a notebook background; use the embedded PDF.
  const pdfRec = recs.find((r) => r.name === 'PDF' && r.blob && r.blob.length > 1024);
  if (pdfRec) {
    const outFile = outputPathFor(file, outDir);
    const latin = pdfRec.blob.toString('latin1');
    const pdfPages = (latin.match(/\/Type\s*\/Page[^s]/g) || []).length;
    let merged = null;
    let mergeError = '';
    if (strokeTotal && pages.length) {
      if (pdfRec.blob.length > MAX_MERGE_PDF_BYTES) {
        mergeError = '内嵌 PDF 超过 320 MB，跳过批注合并';
        writeLog('  内嵌 PDF 过大，跳过批注合并');
      } else {
        const inks = pages.map((pg) => (strokeOps.get(pg.id) || []).join(''));
        merged = mergeAnnotations(pdfRec.blob, pages, inks);
        if (!merged.ok) mergeError = merged.error;
      }
    }
    if (merged && merged.ok) {
      fs.writeFileSync(outFile, merged.buffer);
      writeLog(
        title + ': 内嵌 PDF + 批注合并，' + pdfPages + ' 页, ' +
        (merged.buffer.length / 1048576).toFixed(1) + ' MB（' + strokeTotal + ' 笔批注）',
      );
      return {
        outFile,
        pages: pdfPages,
        title,
        kind: 'pdf+ink',
        droppedAnnotations: 0,
        expectedPages: pages.length,
        note: merged.note || '',
      };
    }
    fs.writeFileSync(outFile, pdfRec.blob);
    const note = strokeTotal
      ? '批注合并失败（' + (mergeError || '结构不支持') + '），仅直出原件'
      : '';
    writeLog(
      title + ': 内嵌 PDF 原件直出，' + pdfPages + ' 页, ' +
      (pdfRec.blob.length / 1048576).toFixed(1) + ' MB' +
      (strokeTotal ? '，' + strokeTotal + ' 笔批注未合并' : ''),
    );
    return {
      outFile,
      pages: pdfPages,
      title,
      kind: 'pdf',
      droppedAnnotations: strokeTotal,
      expectedPages: pages.length,
      note,
    };
  }

  const pdf = new Pdf();
  pdf.add('<< /Type /Catalog /Pages 2 0 R >>');
  const pagesObjNum = pdf.add(null);
  const imageCache = new Map();

  const imageObjOf = (blob) => {
    // Hash the complete image instead of keying on length/first byte, which
    // would incorrectly reuse an image when two files have the same size.
    const key = crypto.createHash('sha1').update(blob).digest('hex');
    if (imageCache.has(key)) return imageCache.get(key);
    let result;
    if (blob[0] === 0xff && blob[1] === 0xd8) {
      const size = jpegSize(blob);
      result = {
        idx: pdf.add({
          dict:
            `/Type /XObject /Subtype /Image /Width ${size.w} /Height ${size.h} ` +
            '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',
          stream: blob,
        }),
        w: size.w,
        h: size.h,
      };
    } else {
      const png = decodePng(blob);
      if (png.alpha) {
        const smask = pdf.add({
          dict:
            `/Type /XObject /Subtype /Image /Width ${png.w} /Height ${png.h} ` +
            '/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode',
          stream: zlib.deflateSync(png.alpha),
        });
        result = {
          idx: pdf.add({
            dict:
              `/Type /XObject /Subtype /Image /Width ${png.w} /Height ${png.h} ` +
              `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /SMask ${smask} 0 R`,
            stream: zlib.deflateSync(png.rgb),
          }),
          w: png.w,
          h: png.h,
        };
      } else {
        result = {
          idx: pdf.add({
            dict:
              `/Type /XObject /Subtype /Image /Width ${png.w} /Height ${png.h} ` +
              '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode',
            stream: zlib.deflateSync(png.rgb),
          }),
          w: png.w,
          h: png.h,
        };
      }
    }
    imageCache.set(key, result);
    return result;
  };

  const kids = [];
  for (const pg of pages) {
    const sx = PAGE_WIDTH / pg.w;
    const sy = PAGE_HEIGHT / pg.h;
    const contentParts = [];
    const xobjects = [];
    const alphas = new Set();

    const props = pg.props || noteProps || {};
    const isCover = String(pg.cover || '').indexOf('/Cover/') === 0;
    if (isCover && covers.length) {
      const im = imageObjOf(covers[0].blob);
      const name = 'Cv' + covers[0].off;
      xobjects.push('/' + name + ' ' + im.idx + ' 0 R');
      contentParts.push('q ' + num(PAGE_WIDTH) + ' 0 0 ' + num(PAGE_HEIGHT) + ' 0 0 cm /' + name + ' Do Q');
    } else {
      const bg = typeof props.bgColor === 'number'
        ? rgbOf(props.bgColor)
        : { a: 255, r: 255, g: 255, b: 255 };
      contentParts.push(
        (bg.r / 255).toFixed(3) + ' ' + (bg.g / 255).toFixed(3) + ' ' + (bg.b / 255).toFixed(3) +
        ' rg 0 0 ' + num(PAGE_WIDTH) + ' ' + num(PAGE_HEIGHT) + ' re f',
      );
      const kind = paperTextureKind(props.paperBg || props.d);
      if (options.texture) {
        contentParts.push(...textureOps(kind, pg.w, pg.h, sx, sy, [bg.r, bg.g, bg.b], options));
      }
    }

    for (const item of (imageOps.get(pg.id) || [])) {
      try {
        const im = imageObjOf(item.blob);
        const j = item.json;
        const dispW = j.c || im.w;
        const dispH = j.d || im.h;
        const iw = dispW * sx;
        const ih = dispH * sy;
        const ix = (j.x || 0) * sx;
        const iy = PAGE_HEIGHT - ((j.y || 0) + dispH) * sy;
        const name = 'Im' + String(j.a || im.idx).replace(/[^A-Za-z0-9]/g, '');
        xobjects.push('/' + name + ' ' + im.idx + ' 0 R');
        contentParts.push(
          'q ' + num(iw) + ' 0 0 ' + num(ih) + ' ' + num(ix) + ' ' + num(iy) + ' cm /' + name + ' Do Q',
        );
      } catch (e) {
        writeLog('  skip image: ' + e.message);
      }
    }

    const ops = strokeOps.get(pg.id) || [];
    if (ops.length) {
      for (const s of ops) {
        const m = s.match(/\/GS(\d+) gs/);
        if (m) alphas.add(m[1]);
      }
      contentParts.push('q');
      contentParts.push('1 0 0 -1 0 ' + num(PAGE_HEIGHT) + ' cm');
      contentParts.push(num(sx) + ' 0 0 ' + num(sx) + ' 0 0 cm');
      contentParts.push(ops.join(''));
      contentParts.push('Q');
    }

    const res = [];
    if (xobjects.length) res.push('/XObject << ' + xobjects.join(' ') + ' >>');
    if (alphas.size) {
      res.push(
        '/ExtGState << ' +
        [...alphas].map((k) => '/GS' + k + ' << /Type /ExtGState /ca ' + k / 100 + ' /CA ' + k / 100 + ' >>').join(' ') +
        ' >>',
      );
    }
    const contentIdx = pdf.add({ dict: '', stream: Buffer.from(contentParts.join('\n'), 'latin1') });
    const pageIdx = pdf.add(
      '<< /Type /Page /Parent ' + pagesObjNum + ' 0 R /MediaBox [0 0 ' +
      num(PAGE_WIDTH) + ' ' + num(PAGE_HEIGHT) + '] /Resources << ' + res.join(' ') +
      ' >> /Contents ' + contentIdx + ' 0 R >>',
    );
    kids.push(pageIdx);
  }

  pdf.objs[pagesObjNum - 1] =
    '<< /Type /Pages /Kids [' + kids.map((k) => k + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>';
  const out = pdf.build();
  const outFile = outputPathFor(file, outDir);
  fs.writeFileSync(outFile, out);
  writeLog(title + ': ' + kids.length + ' pages, ' + (out.length / 1048576).toFixed(1) + ' MB -> ' + outFile);
  return {
    outFile,
    pages: kids.length,
    title,
    kind: 'vector',
    strokes: strokeTotal,
    expectedPages: pages.length,
    note: '',
  };
}

module.exports = { convertFile };
