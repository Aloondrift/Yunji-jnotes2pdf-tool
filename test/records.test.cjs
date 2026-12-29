'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { jsonRecord } = require('./helpers.cjs');
const { scanRecords } = require('../src/jnotes/records.cjs');

test('scanRecords reads PAGE and STROKE JSON payloads', () => {
  const page = { c: 0, k: 1240, l: 1754, p: '{"bgColor":-1}' };
  const stroke = [{ c: { c: -1, d: 5, k: [{ x: 1, y: 2, p: 0.5 }] } }];
  const stream = Buffer.concat([
    jsonRecord('PAGE', 'page-1', 'note-1', page),
    jsonRecord('STROKE', 'strokes', 'page-1', stroke),
  ]);
  const recs = scanRecords(stream);
  assert.equal(recs.length, 2);
  assert.equal(recs[0].name, 'PAGE');
  assert.equal(recs[0].id, 'page-1');
  assert.deepEqual(recs[0].json, page);
  assert.equal(recs[1].name, 'STROKE');
  assert.equal(recs[1].ref, 'page-1');
  assert.deepEqual(recs[1].json, stroke);
});
