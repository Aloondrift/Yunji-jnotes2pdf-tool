'use strict';

// Record streams in .Jzip are big-endian.
const u16 = (b, o) => (b[o] << 8) | b[o + 1];
const u32 = (b, o) =>
  ((b[o] << 24) >>> 0) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);

// ZIP containers are little-endian.
const le16 = (b, o) => b[o] | (b[o + 1] << 8);
const le32 = (b, o) =>
  (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

function matchBracket(b, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < b.length; i++) {
    const c = b[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === 0x5c) escaped = true;
      else if (c === 0x22) inString = false;
      continue;
    }
    if (c === 0x22) inString = true;
    else if (c === 0x7b || c === 0x5b) depth++;
    else if (c === 0x7d || c === 0x5d) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

module.exports = { u16, u32, le16, le32, matchBracket };
