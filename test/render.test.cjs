'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { strokeCommands } = require('../src/render/strokes.cjs');
const { paperTextureKind, textureOps } = require('../src/render/paper.cjs');

test('strokeCommands changes width with pressure', () => {
  const stroke = {
    c: {
      c: -16777216,
      d: 5,
      k: [{ x: 0, y: 0, p: 0.1 }, { x: 10, y: 10, p: 0.9 }],
    },
  };
  const on = strokeCommands(stroke, { pressure: true }).join('');
  const off = strokeCommands(stroke, { pressure: false }).join('');
  assert.match(on, /0\.000 0\.000 0\.000 RG/);
  assert.match(on, /2\.25 w/);
  assert.match(on, /5\.4 w/);
  assert.match(off, /4\.2 w/);
});

test('paper textures are recognized and emit drawing operators', () => {
  assert.equal(paperTextureKind('PageBg/Black_Graph_Paper'), 'grid');
  assert.equal(paperTextureKind('PageBg/Dot_Paper'), 'dots');
  assert.equal(paperTextureKind('PageBg/Ruled_Lines'), 'lines');
  const grid = textureOps('grid', 1240, 1754, 0.48, 0.48, [30, 30, 30], { gridStep: 62 });
  assert.ok(grid.length > 10);
  assert.ok(grid.some((op) => op.endsWith(' l S')));
  const dots = textureOps('dots', 1240, 1754, 0.48, 0.48, [255, 255, 255], { gridStep: 62 });
  assert.ok(dots.some((op) => op.endsWith(' re f')));
});
