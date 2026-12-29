'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseArgs, main } = require('../src/cli.cjs');
const { convertFile } = require('../src/convert.cjs');
const { checkResult } = require('../src/validate.cjs');
const { jsonRecord, buildJnotes } = require('./helpers.cjs');

test('parseArgs parses options and rejects bad input', () => {
  const parsed = parseArgs(['input.Jnotes', 'out', '--no-pressure', '--grid=80']);
  assert.equal(parsed.input, 'input.Jnotes');
  assert.equal(parsed.outDir, 'out');
  assert.equal(parsed.options.pressure, false);
  assert.equal(parsed.options.texture, true);
  assert.equal(parsed.options.gridStep, 80);
  assert.throws(() => parseArgs(['input.Jnotes', '--unknown']), /unknown option/);
  assert.throws(() => parseArgs([]), /missing input/);
  assert.throws(() => parseArgs(['input.Jnotes', '--grid=0']), /positive number/);
});

test('convertFile turns a hand-written notebook into a validated PDF', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jnotes2pdf-'));
  try {
    const page = {
      c: 0,
      k: 1240,
      l: 1754,
      p: JSON.stringify({ bgColor: -1, bgType: 0, paperBg: 'PageBg/Blank' }),
    };
    const stroke = [{
      c: { c: -16777216, d: 5, k: [{ x: 10, y: 20, p: 0.3 }, { x: 30, y: 40, p: 0.7 }] },
    }];
    const input = path.join(tmp, 'sample.Jnotes');
    fs.writeFileSync(input, buildJnotes([
      jsonRecord('PAGE', 'page-1', 'note-1', page),
      jsonRecord('STROKE', 'strokes', 'page-1', stroke),
    ]));
    const outDir = path.join(tmp, 'out');
    const result = convertFile(input, outDir, { texture: false, pressure: false });
    assert.equal(result.kind, 'vector');
    assert.equal(result.pages, 1);
    assert.equal(result.strokes, 1);
    assert.equal(checkResult('sample.Jnotes', result).status, 'ok');
    const pdf = fs.readFileSync(result.outFile, 'latin1');
    assert.ok(pdf.startsWith('%PDF-1.4'));
    assert.ok(pdf.includes('%%EOF'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('main writes a report and returns a non-zero code for missing input', () => {
  let out = '';
  let err = '';
  const io = {
    stdout: { write: (s) => { out += s; } },
    stderr: { write: (s) => { err += s; } },
  };
  assert.equal(main(['--version'], io), 0);
  assert.match(out, /^\d+\.\d+\.\d+/);
  out = '';
  assert.equal(main([path.join(os.tmpdir(), 'definitely-missing-input')], io), 1);
  assert.match(err, /ENOENT|no such file/);
});

test('main converts a directory and writes _report.csv', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jnotes2pdf-cli-'));
  try {
    const inputDir = path.join(tmp, 'in');
    const outDir = path.join(tmp, 'out');
    fs.mkdirSync(inputDir);
    const page = {
      c: 0,
      k: 1240,
      l: 1754,
      p: JSON.stringify({ bgColor: -1, bgType: 0, paperBg: 'PageBg/Blank' }),
    };
    const stroke = [{
      c: { c: -16777216, d: 5, k: [{ x: 1, y: 2, p: 0.5 }] },
    }];
    fs.writeFileSync(path.join(inputDir, 'one.Jnotes'), buildJnotes([
      jsonRecord('PAGE', 'page-1', 'note-1', page),
      jsonRecord('STROKE', 'strokes', 'page-1', stroke),
    ]));
    let out = '';
    let err = '';
    const io = {
      stdout: { write: (s) => { out += s; } },
      stderr: { write: (s) => { err += s; } },
    };
    assert.equal(main([inputDir, outDir], io), 0);
    assert.equal(err, '');
    assert.ok(fs.existsSync(path.join(outDir, 'one.pdf')));
    const csv = fs.readFileSync(path.join(outDir, '_report.csv'), 'utf8');
    assert.match(csv, /one\.Jnotes,ok,vector,1,1,/);
    assert.match(out, /转换汇总/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
