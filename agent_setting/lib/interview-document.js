/**
 * 面试附件：从 PDF / Word 缓冲中提取纯文本，供聊天入库与模型阅读。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const mammoth = require('mammoth');
const WordExtractor = require('word-extractor');

const MAX_CHARS = 14000;

const ALLOWED_EXT = /\.(pdf|docx|doc)$/i;

function extFromName(name) {
  const n = String(name || '').toLowerCase();
  if (n.endsWith('.pdf')) return 'pdf';
  if (n.endsWith('.docx')) return 'docx';
  if (n.endsWith('.doc')) return 'doc';
  return '';
}

/**
 * pdf-parse v2：使用 PDFParse 类与 getText()
 * @param {Buffer} buffer
 */
async function extractPdfText(buffer) {
  const mod = require('pdf-parse');
  const PDFParse = mod.PDFParse;
  if (typeof PDFParse !== 'function') {
    throw new Error('pdf-parse 未导出 PDFParse，请使用已安装的 pdf-parse 2.x');
  }
  const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const parser = new PDFParse({ data });
  try {
    const tr = await parser.getText();
    const text = String(tr?.text || '').replace(/\0/g, '').trim();
    return text;
  } finally {
    try {
      await parser.destroy();
    } catch (_) {
      /* ignore */
    }
  }
}

/**
 * @param {Buffer} buffer
 * @param {string} mime
 * @param {string} originalname
 * @returns {Promise<{ text: string, fileName: string }>}
 */
async function extractDocumentText(buffer, mime, originalname) {
  if (!buffer || buffer.length === 0) {
    throw new Error('文件为空');
  }
  const fileName = path.basename(String(originalname || 'document').replace(/[/\\]/g, '_')) || 'document';
  if (!ALLOWED_EXT.test(fileName)) {
    throw new Error('仅支持 .pdf、.doc、.docx 文件');
  }
  const ext = extFromName(fileName);
  const m = String(mime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  let text = '';

  if (ext === 'pdf' || m === 'application/pdf') {
    text = await extractPdfText(buffer);
  } else if (ext === 'docx' || m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const r = await mammoth.extractRawText({ buffer });
    text = String(r.value || '');
  } else if (ext === 'doc' || m === 'application/msword') {
    const tmp = path.join(
      os.tmpdir(),
      `interview-doc-${Date.now()}-${Math.random().toString(16).slice(2)}.doc`,
    );
    try {
      fs.writeFileSync(tmp, buffer);
      const extractor = new WordExtractor();
      const doc = await extractor.extract(tmp);
      text = doc.getBody() || '';
    } finally {
      try {
        fs.unlinkSync(tmp);
      } catch (_) {
        /* ignore */
      }
    }
  } else {
    throw new Error('不支持的文件类型，请上传 PDF 或 Word');
  }

  text = String(text || '')
    .replace(/\0/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!text) {
    throw new Error('未能从文档中提取到文本；若为扫描版 PDF 或加密文件，请先导出可复制文本后再上传');
  }

  let truncated = false;
  if (text.length > MAX_CHARS) {
    text = `${text.slice(0, MAX_CHARS)}\n…（正文过长，已截断）`;
    truncated = true;
  }

  return { text, fileName, truncated };
}

module.exports = {
  extractDocumentText,
  MAX_CHARS,
};
