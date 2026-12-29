'use strict';

const fs = require('fs');
const path = require('path');

const HEADER = 'file,status,kind,outPages,sourcePages,sizeBytes,detail\n';

function csvEscape(value) {
  const s = String(value == null ? '' : value);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function reportPath(outDir) {
  return path.join(outDir, '_report.csv');
}

function writeReport(outDir, rows) {
  const lines = rows.map((r) => [
    csvEscape(r.file),
    r.status,
    r.kind,
    r.pages,
    r.expected,
    r.size,
    csvEscape(r.detail || ''),
  ].join(','));
  const csv = '\ufeff' + HEADER + lines.join('\n') + (lines.length ? '\n' : '');
  const target = reportPath(outDir);
  fs.writeFileSync(target, csv, 'utf8');
  return target;
}

module.exports = { csvEscape, reportPath, writeReport };
