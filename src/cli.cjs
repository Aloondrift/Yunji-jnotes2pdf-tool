'use strict';

const fs = require('fs');
const path = require('path');
const { convertFile } = require('./convert.cjs');
const { checkResult } = require('./validate.cjs');
const { writeReport } = require('./report.cjs');
const { DEFAULT_OPTIONS, resolveOptions } = require('./options.cjs');
const { version } = require('../package.json');

const HELP = `jnotes2pdf ${version}

Usage:
  jnotes2pdf <file-or-dir> [outDir] [options]
  node bin/jnotes2pdf.cjs <file-or-dir> [outDir] [options]

Options:
  --grid=<n>       Grid step in canvas units (default: 62)
  --no-texture     Do not synthesize paper texture
  --no-pressure    Draw every stroke at a constant width
  -h, --help       Show this help
  -v, --version    Show version

Outputs a PDF per .Jnotes file and writes _report.csv to outDir.
`;

function parseArgs(argv) {
  const options = { ...DEFAULT_OPTIONS };
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') return { help: true };
    if (a === '-v' || a === '--version') return { version: true };
    if (a === '--no-texture') {
      options.texture = false;
      continue;
    }
    if (a === '--no-pressure') {
      options.pressure = false;
      continue;
    }
    if (a === '--grid' || a.startsWith('--grid=')) {
      const value = a === '--grid' ? argv[++i] : a.slice('--grid='.length);
      if (value === undefined || value === '') throw new Error('--grid requires a number');
      const number = Number(value);
      if (!Number.isFinite(number) || number <= 0) {
        throw new Error('--grid must be a positive number');
      }
      options.gridStep = number;
      continue;
    }
    if (a.startsWith('-')) throw new Error('unknown option: ' + a);
    positionals.push(a);
  }
  if (positionals.length === 0) throw new Error('missing input file or directory');
  if (positionals.length > 2) throw new Error('too many positional arguments');
  return {
    input: positionals[0],
    outDir: positionals[1],
    options: resolveOptions(options),
  };
}

function main(argv = process.argv.slice(2), io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (e) {
    stderr.write('error: ' + e.message + '\n\n' + HELP);
    return 1;
  }
  if (parsed.version) {
    stdout.write(version + '\n');
    return 0;
  }
  if (parsed.help) {
    stdout.write(HELP);
    return 0;
  }

  let files;
  let outDir;
  try {
    const stat = fs.statSync(parsed.input);
    outDir = parsed.outDir || path.join(path.dirname(parsed.input), 'pdf');
    fs.mkdirSync(outDir, { recursive: true });
    if (stat.isDirectory()) {
      files = fs
        .readdirSync(parsed.input)
        .filter((f) => /\.jnotes$/i.test(f))
        .sort()
        .map((f) => path.join(parsed.input, f));
    } else {
      files = [parsed.input];
    }
  } catch (e) {
    stderr.write('error: ' + e.message + '\n');
    return 1;
  }

  const rows = [];
  let converted = 0;
  const started = Date.now();
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const name = path.basename(file);
    try {
      const result = convertFile(file, outDir, parsed.options);
      const row = checkResult(name, result);
      converted++;
      rows.push(row);
      stdout.write(
        '[' + (i + 1) + '/' + files.length + '] ' + name + ' -> ' + row.status +
        ' (' + row.kind + ', ' + row.pages + ' 页, ' + (row.size / 1048576).toFixed(1) + ' MB)\n',
      );
    } catch (e) {
      stdout.write('[' + (i + 1) + '/' + files.length + '] ' + name + ' -> error: ' + e.message + '\n');
      rows.push({
        file: name,
        status: 'error',
        kind: '',
        pages: '',
        expected: '',
        size: 0,
        detail: e.message.slice(0, 300),
      });
    }
  }

  const report = writeReport(outDir, rows);
  const byStatus = new Map();
  for (const r of rows) byStatus.set(r.status, (byStatus.get(r.status) || 0) + 1);
  const byKind = new Map();
  for (const r of rows) byKind.set(r.kind || 'error', (byKind.get(r.kind || 'error') || 0) + 1);

  stdout.write('\n================ 转换汇总 ================\n');
  stdout.write('文件总数: ' + files.length + '，耗时 ' + ((Date.now() - started) / 1000).toFixed(0) + ' 秒\n');
  stdout.write('输出类型: ' + [...byKind.entries()].map(([k, v]) => k + '=' + v).join(' ') + '\n');
  stdout.write('判定结果: ' + [...byStatus.entries()].map(([k, v]) => k + '=' + v).join(' ') + '\n');
  stdout.write('报告文件: ' + report + '\n');
  const bad = rows.filter((r) => r.status !== 'ok');
  if (bad.length) {
    stdout.write('---- 需要人工复核的文件 ----\n');
    for (const r of bad.slice(0, 30)) {
      stdout.write('  [' + r.status + '] ' + r.file + '  ' + (r.detail || '') + '\n');
    }
    if (bad.length > 30) stdout.write('  ... 其余 ' + (bad.length - 30) + ' 个见 CSV\n');
  }
  return converted > 0 ? 0 : 1;
}

module.exports = { HELP, main, parseArgs };
