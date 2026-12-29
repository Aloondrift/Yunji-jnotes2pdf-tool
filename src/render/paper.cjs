'use strict';

const { num } = require('../util/format.cjs');

function blend(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function paperTextureKind(name) {
  const s = String(name || '').toLowerCase();
  if (s.indexOf('graph') >= 0 || s.indexOf('grid') >= 0 || s.indexOf('square') >= 0) return 'grid';
  if (s.indexOf('dot') >= 0 || s.indexOf('point') >= 0) return 'dots';
  if (s.indexOf('line') >= 0 || s.indexOf('ruled') >= 0 || s.indexOf('staff') >= 0) return 'lines';
  return 'none';
}

// Returns PDF operators in the page's display coordinate system (origin bottom-left).
function textureOps(kind, canvasW, canvasH, sx, sy, bg, options) {
  const out = [];
  if (!kind || kind === 'none') return out;
  const step = (options && options.gridStep) || 62;
  const luminance = (0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2]) / 255;
  const line = luminance < 0.5 ? blend(bg, [255, 255, 255], 0.1) : blend(bg, [0, 0, 0], 0.12);
  const color = line.map((x) => (x / 255).toFixed(3)).join(' ');
  const dx = step * sx;
  const dy = step * sy;
  const width = canvasW * sx;
  const height = canvasH * sy;
  out.push('q');
  if (kind === 'grid' || kind === 'lines') {
    out.push(color + ' RG 0.45 w');
    if (kind === 'grid') {
      for (let x = dx; x < width - 0.5; x += dx) {
        out.push(num(x) + ' 0 m ' + num(x) + ' ' + num(height) + ' l S');
      }
    }
    for (let y = dy; y < height - 0.5; y += dy) {
      out.push('0 ' + num(y) + ' m ' + num(width) + ' ' + num(y) + ' l S');
    }
  } else {
    const r = 0.85;
    const side = num(2 * r);
    out.push(color + ' rg');
    for (let y = dy; y < height - 0.5; y += dy) {
      for (let x = dx; x < width - 0.5; x += dx) {
        out.push(num(x - r) + ' ' + num(y - r) + ' ' + side + ' ' + side + ' re f');
      }
    }
  }
  out.push('Q');
  return out;
}

module.exports = { blend, paperTextureKind, textureOps };
