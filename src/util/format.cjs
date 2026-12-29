'use strict';

function num(v) {
  const s = Number(v.toFixed(3));
  return Number.isInteger(s) ? String(s) : String(s);
}

function n2(v) {
  const s = Number(v.toFixed(2));
  return Number.isInteger(s) ? String(s) : String(s);
}

function rgbOf(c) {
  const u = c >>> 0;
  return {
    a: (u >>> 24) & 0xff,
    r: (u >>> 16) & 0xff,
    g: (u >>> 8) & 0xff,
    b: u & 0xff,
  };
}

module.exports = { num, n2, rgbOf };
