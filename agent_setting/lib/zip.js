/**
 * Minimal ZIP builder (no dependencies).
 *
 * Supports creating a ZIP containing one file using the STORE method (no compression).
 * This is enough for the Java RAG upload-batch endpoint, which expects a .zip.
 */
'use strict';

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(d) {
  const dt = d instanceof Date ? d : new Date();
  const year = Math.max(1980, dt.getFullYear());
  const month = dt.getMonth() + 1;
  const day = dt.getDate();
  const hours = dt.getHours();
  const minutes = dt.getMinutes();
  const seconds = Math.floor(dt.getSeconds() / 2);

  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

function u16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n & 0xffff, 0);
  return b;
}

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0, 0);
  return b;
}

function normalizeZipPath(p) {
  const s = String(p || '').replace(/\\/g, '/').replace(/^\/+/, '');
  // forbid traversal
  const parts = s.split('/').filter((x) => x && x !== '.' && x !== '..');
  return parts.join('/');
}

/**
 * @param {{ pathInZip: string, data: Buffer, mtime?: Date }} opts
 */
function buildZipSingleFile(opts) {
  const pathInZip = normalizeZipPath(opts.pathInZip);
  if (!pathInZip) throw new Error('pathInZip is required');
  const data = Buffer.isBuffer(opts.data) ? opts.data : Buffer.from(String(opts.data ?? ''), 'utf8');
  const nameBuf = Buffer.from(pathInZip, 'utf8');
  const { dosTime, dosDate } = dosDateTime(opts.mtime ?? new Date());

  const crc = crc32(data);
  const localHeaderSig = u32(0x04034b50);
  const centralHeaderSig = u32(0x02014b50);
  const endSig = u32(0x06054b50);

  const versionNeeded = u16(20);
  const versionMadeBy = u16(20);
  const flags = u16(0);
  const methodStore = u16(0);
  const modTime = u16(dosTime);
  const modDate = u16(dosDate);
  const crcBuf = u32(crc);
  const size = u32(data.length);
  const nameLen = u16(nameBuf.length);
  const extraLen = u16(0);
  const commentLen = u16(0);
  const diskStart = u16(0);
  const intAttr = u16(0);
  const extAttr = u32(0);

  const localHeader = Buffer.concat([
    localHeaderSig,
    versionNeeded,
    flags,
    methodStore,
    modTime,
    modDate,
    crcBuf,
    size,
    size,
    nameLen,
    extraLen,
    nameBuf,
  ]);

  const localOffset = 0;
  const centralHeader = Buffer.concat([
    centralHeaderSig,
    versionMadeBy,
    versionNeeded,
    flags,
    methodStore,
    modTime,
    modDate,
    crcBuf,
    size,
    size,
    nameLen,
    extraLen,
    commentLen,
    diskStart,
    intAttr,
    extAttr,
    u32(localOffset),
    nameBuf,
  ]);

  const centralDirOffset = localHeader.length + data.length;
  const centralDirSize = centralHeader.length;

  const end = Buffer.concat([
    endSig,
    u16(0), // disk number
    u16(0), // disk with central dir
    u16(1), // entries on this disk
    u16(1), // total entries
    u32(centralDirSize),
    u32(centralDirOffset),
    u16(0), // comment length
  ]);

  return Buffer.concat([localHeader, data, centralHeader, end]);
}

module.exports = {
  buildZipSingleFile,
};

