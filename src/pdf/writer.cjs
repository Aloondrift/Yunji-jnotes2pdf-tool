'use strict';

class Pdf {
  constructor() {
    this.objs = [];
  }

  add(body) {
    this.objs.push(body);
    return this.objs.length;
  }

  build() {
    const chunks = [];
    let offset = 0;
    const push = (s) => {
      const b = Buffer.isBuffer(s) ? s : Buffer.from(s, 'latin1');
      chunks.push(b);
      offset += b.length;
    };
    push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    const offsets = [];
    for (let i = 0; i < this.objs.length; i++) {
      offsets[i] = offset;
      const o = this.objs[i];
      if (o && o.stream) {
        push(Buffer.from(`${i + 1} 0 obj\n<< ${o.dict} /Length ${o.stream.length} >>\nstream\n`, 'latin1'));
        push(o.stream);
        push('\nendstream\nendobj\n');
      } else {
        push(`${i + 1} 0 obj\n${o}\nendobj\n`);
      }
    }
    const xrefAt = offset;
    let xref = `xref\n0 ${this.objs.length + 1}\n0000000000 65535 f \n`;
    for (let i = 0; i < this.objs.length; i++) {
      xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    push(xref);
    push(`trailer\n<< /Size ${this.objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);
    return Buffer.concat(chunks);
  }
}

module.exports = { Pdf };
