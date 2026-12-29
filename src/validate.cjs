'use strict';

const fs = require('fs');

function checkResult(name, result) {
  let size = 0;
  let headOk = false;
  let tailOk = false;
  let fd;
  try {
    size = fs.statSync(result.outFile).size;
    fd = fs.openSync(result.outFile, 'r');
    const head = Buffer.alloc(8);
    fs.readSync(fd, head, 0, 8, 0);
    headOk = head.toString('latin1').startsWith('%PDF');
    const tailBuf = Buffer.alloc(2048);
    const readLen = fs.readSync(fd, tailBuf, 0, 2048, Math.max(0, size - 2048));
    tailOk = tailBuf.subarray(0, readLen).toString('latin1').indexOf('%%EOF') >= 0;
  } catch (e) {
    return {
      file: name,
      status: 'broken',
      kind: result.kind || '',
      pages: result.pages || '',
      expected: result.expectedPages || '',
      size: 0,
      detail: '无法读取输出: ' + e.message,
    };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }

  const pages = result.pages || 0;
  const expected = result.expectedPages || 0;
  let status = 'ok';
  let detail = result.note || '';

  if (!size || !headOk || !tailOk) {
    status = 'broken';
    detail = 'PDF 文件头/尾校验失败';
  } else if (result.kind === 'vector' && !result.strokes) {
    status = 'blank';
    detail = '矢量输出但没有任何笔迹（可能只有图片或整本空白）';
  } else if (result.kind === 'pdf+ink') {
    status = 'ok';
    detail = result.note || '已把批注合并进内嵌 PDF';
  } else if (result.kind === 'pdf' && result.droppedAnnotations) {
    status = 'annotations-dropped';
    detail = result.note || ('已直出内嵌 PDF；' + result.droppedAnnotations + ' 笔批注未合并');
  } else if (result.kind === 'pdf' && expected && pages && Math.abs(pages - expected) > 2) {
    status = 'page-mismatch';
    detail = '内嵌 PDF 页数 ' + pages + ' 与笔记本页数 ' + expected + ' 不一致';
  }

  return {
    file: name,
    status,
    kind: result.kind,
    pages,
    expected,
    size,
    detail,
  };
}

module.exports = { checkResult };
