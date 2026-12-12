/**
 * The one kind of zip archive a bundle is: entries stored uncompressed, dated 1980-01-01 00:00,
 * with UTF-8 names and no extra fields, comments or data descriptors. The same entries always
 * give the same bytes. The reader accepts nothing else.
 */

export interface ZipEntry {
  name: string;
  bytes: Uint8Array;
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const LOCAL_SIZE = 30;
const CENTRAL_SIZE = 46;
const END_SIZE = 22;
const VERSION = 20;
const FLAG_UTF8 = 0x0800;
const FLAG_DESCRIPTOR = 0x0008;
const STORED = 0;
const TIME = 0;
/** 1980-01-01, the earliest date a zip can hold. */
const DATE = 0x0021;
const MAX_SIZE = 0xffffffff;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Writes the entries, in the order given, as an archive. */
export function writeZip(entries: readonly ZipEntry[]): Uint8Array<ArrayBuffer> {
  const items = entries.map(({ name, bytes }) => ({
    name: new TextEncoder().encode(name),
    bytes,
    crc: crc32(bytes),
  }));
  let size = END_SIZE;
  for (const { name, bytes } of items) {
    size += LOCAL_SIZE + CENTRAL_SIZE + 2 * name.length + bytes.length;
  }
  if (size > MAX_SIZE || items.length > 0xffff) {
    throw new Error('a bundle can hold at most 4 GiB and 65,535 entries');
  }
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let p = 0;
  const u16 = (v: number) => {
    view.setUint16(p, v, true);
    p += 2;
  };
  const u32 = (v: number) => {
    view.setUint32(p, v, true);
    p += 4;
  };
  const put = (bytes: Uint8Array) => {
    out.set(bytes, p);
    p += bytes.length;
  };
  type Item = (typeof items)[number];
  /** The fields a local header and a central directory record share. */
  const common = ({ name, bytes, crc }: Item) => {
    u16(VERSION);
    u16(FLAG_UTF8);
    u16(STORED);
    u16(TIME);
    u16(DATE);
    u32(crc);
    u32(bytes.length);
    u32(bytes.length);
    u16(name.length);
    u16(0); // extra field length
  };
  const offsets = items.map((item) => {
    const offset = p;
    u32(LOCAL);
    common(item);
    put(item.name);
    put(item.bytes);
    return offset;
  });
  const directory = p;
  items.forEach((item, i) => {
    u32(CENTRAL);
    u16(VERSION); // made by
    common(item);
    u16(0); // comment length
    u16(0); // disk
    u16(0); // internal attributes
    u32(0); // external attributes
    u32(offsets[i]!);
    put(item.name);
  });
  const directorySize = p - directory;
  u32(END);
  u16(0); // this disk
  u16(0); // directory's disk
  u16(items.length);
  u16(items.length);
  u32(directorySize);
  u32(directory);
  u16(0); // comment length
  return out;
}

/** Thrown for bytes that aren't a whole zip archive at all. */
export class UnreadableZipError extends Error {}

/**
 * Reads an archive. Returns the entries it could read, and one line for each way the archive
 * differs from the only shape a bundle may have, naming the entry. Throws `UnreadableZipError`
 * when the bytes aren't a whole zip archive.
 */
export function readZip(bytes: Uint8Array): { entries: ZipEntry[]; problems: string[] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - END_SIZE;
  const lowest = Math.max(0, end - 0xffff);
  while (end >= lowest && view.getUint32(end, true) !== END) end--;
  if (end < lowest) throw new UnreadableZipError('not a zip archive');
  const problems: string[] = [];
  if (end !== bytes.length - END_SIZE) problems.push('the archive has a comment or trailing data');

  const truncated = () => new UnreadableZipError('the zip archive is damaged or cut short');
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  for (let i = 0; i < count; i++) {
    if (p + CENTRAL_SIZE > end || view.getUint32(p, true) !== CENTRAL) throw truncated();
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const time = view.getUint16(p + 12, true);
    const date = view.getUint16(p + 14, true);
    const crc = view.getUint32(p + 16, true);
    const packed = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    const offset = view.getUint32(p + 42, true);
    const nameEnd = p + CENTRAL_SIZE + nameLength;
    if (nameEnd > end) throw truncated();
    const name = new TextDecoder().decode(bytes.subarray(p + CENTRAL_SIZE, nameEnd));
    p = nameEnd + extraLength + commentLength;

    if (offset + LOCAL_SIZE > end || view.getUint32(offset, true) !== LOCAL) throw truncated();
    const localNameLength = view.getUint16(offset + 26, true);
    const localExtraLength = view.getUint16(offset + 28, true);
    const data = offset + LOCAL_SIZE + localNameLength + localExtraLength;
    if (data + packed > end) throw truncated();

    const found: string[] = [];
    if (method !== STORED) found.push('is compressed; bundle entries must be stored uncompressed');
    if ((flags | view.getUint16(offset + 6, true)) & FLAG_DESCRIPTOR) {
      found.push('has a data descriptor; bundle entries must not');
    }
    if (extraLength > 0 || localExtraLength > 0) {
      found.push('has extra fields; bundle entries must not');
    }
    if (commentLength > 0) found.push('has a comment; bundle entries must not');
    if (time !== TIME || date !== DATE) found.push('is not dated 1980-01-01 00:00:00');
    if (names.has(name)) found.push('appears more than once');
    names.add(name);
    if (method === STORED) {
      const content = bytes.slice(data, data + packed);
      if (size !== packed || crc32(content) !== crc) found.push('is damaged (wrong checksum)');
      entries.push({ name, bytes: content });
    }
    problems.push(...found.map((why) => `${name}  ${why}`));
  }

  // Anything left that the checks above don't name: gaps, odd flags, mismatched headers.
  if (problems.length === 0) {
    const canonical = writeZip(entries);
    if (canonical.length !== bytes.length || !canonical.every((byte, i) => byte === bytes[i])) {
      problems.push('the archive is not laid out as a bundle');
    }
  }
  return { entries, problems };
}
