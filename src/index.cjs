'use strict';

const { convertFile } = require('./convert.cjs');
const { readContainer, readInnerStream } = require('./jnotes/archive.cjs');
const { scanRecords, TYPE_NAMES } = require('./jnotes/records.cjs');
const { checkResult } = require('./validate.cjs');
const { writeReport } = require('./report.cjs');
const { mergeAnnotations } = require('./pdf/merge-annotations.cjs');
const { paperTextureKind, textureOps } = require('./render/paper.cjs');
const { strokeCommands } = require('./render/strokes.cjs');
const { DEFAULT_OPTIONS, resolveOptions } = require('./options.cjs');
const { version } = require('../package.json');

module.exports = {
  version,
  convertFile,
  readContainer,
  readInnerStream,
  scanRecords,
  TYPE_NAMES,
  checkResult,
  writeReport,
  mergeAnnotations,
  paperTextureKind,
  textureOps,
  strokeCommands,
  DEFAULT_OPTIONS,
  resolveOptions,
};
