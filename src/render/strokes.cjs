'use strict';

const { rgbOf, n2 } = require('../util/format.cjs');

function strokeCommands(stroke, options) {
  const c = (stroke && stroke.c) || {};
  const pts = c.k || [];
  if (!pts.length) return [];
  const pressure = !options || options.pressure !== false;
  const color = rgbOf(c.c | 0);
  const base = Math.max(0.6, (c.d || 5) * 0.85);
  const alphaCmd =
    color.a < 250 ? '/GS' + Math.round((color.a / 255) * 100) + ' gs ' : '';
  const colorCmd =
    (color.r / 255).toFixed(3) + ' ' +
    (color.g / 255).toFixed(3) + ' ' +
    (color.b / 255).toFixed(3) + ' RG';
  const ops = [alphaCmd + colorCmd + ' 1 J 1 j\n'];

  const widthOf = (pt) => {
    if (!pressure) return Math.round(base / 0.15) * 0.15;
    const p = typeof pt.p === 'number' ? pt.p : 0.4;
    const factor = 0.45 + 0.9 * Math.min(Math.max(p, 0), 0.95);
    return Math.round((base * factor) / 0.15) * 0.15;
  };

  const emitRun = (from, to, width) => {
    const a = pts[from];
    let s = n2(width) + ' w\n' + n2(a.x) + ' ' + n2(a.y) + ' m\n';
    if (from === to) {
      s += n2(a.x + 0.15) + ' ' + n2(a.y) + ' l\n';
    } else {
      for (let k = from + 1; k <= to; k++) {
        s += n2(pts[k].x) + ' ' + n2(pts[k].y) + ' l\n';
      }
    }
    s += 'S\n';
    ops.push(s);
  };

  if (pts.length === 1) {
    emitRun(0, 0, widthOf(pts[0]));
  } else {
    let runStart = 0;
    let runWidth = widthOf(pts[0]);
    for (let k = 1; k < pts.length; k++) {
      const width = widthOf(pts[k]);
      if (width !== runWidth) {
        emitRun(runStart, k, runWidth);
        runStart = k;
        runWidth = width;
      }
    }
    emitRun(runStart, pts.length - 1, runWidth);
  }
  return ops;
}

module.exports = { strokeCommands };
