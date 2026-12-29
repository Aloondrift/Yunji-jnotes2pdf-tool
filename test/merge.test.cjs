'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeAnnotations } = require('../src/pdf/merge-annotations.cjs');
const { minimalPdf } = require('./helpers.cjs');

test('mergeAnnotations appends an ink stream and page override', () => {
  const original = minimalPdf();
  const result = mergeAnnotations(
    original,
    [{ w: 200, h: 400 }],
    ['1 0 0 1 10 20 cm\n0 0 m 10 10 l S'],
  );
  assert.equal(result.ok, true);
  const text = result.buffer.toString('latin1');
  assert.match(text, /\/Contents \[4 0 R 5 0 R\]/);
  assert.match(text, /\/Prev \d+/);
  assert.match(text, /1 0 0 1 10 20 cm/);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.endsWith('%%EOF\n'));
});

test('mergeAnnotations maps rotated page coordinates', () => {
  const original = minimalPdf({ rotate: 90 });
  const result = mergeAnnotations(
    original,
    [{ w: 200, h: 400 }],
    ['0 0 m 1 1 l S'],
  );
  assert.equal(result.ok, true);
  const text = result.buffer.toString('latin1');
  assert.match(text, /0 2 0\.5 0 0 0 cm/);
});

test('mergeAnnotations reports unsupported encrypted PDFs', () => {
  const original = Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Encrypt 9 0 R >>\nendobj\n', 'latin1'),
    minimalPdf(),
  ]);
  const result = mergeAnnotations(original, [{ w: 200, h: 400 }], ['0 0 m 1 1 l S']);
  assert.equal(result.ok, false);
  assert.match(result.error, /加密/);
});
