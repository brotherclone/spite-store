import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { UnreadableZipError, crc32, readZip, writeZip } from '../src/index.js';

const text = (s: string) => new TextEncoder().encode(s);
const three = [
  { name: 'manifest.json', bytes: text('{}\n') },
  { name: 'lineage.json', bytes: text('[]\n') },
  { name: 'stems/é.flac', bytes: Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) & 255) },
];

const hasUnzip = (() => {
  try {
    execFileSync('unzip', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

/** A one-entry zip built by hand, with the features a bundle must not use. */
function oddZip(o: {
  deflate?: boolean;
  extra?: Uint8Array;
  flags?: number;
  comment?: string;
  date?: number;
}): Uint8Array {
  const name = text('manifest.json');
  const content = text('{ "hello": "hello hello hello" }');
  const data = o.deflate ? new Uint8Array(deflateRawSync(content)) : content;
  const extra = o.extra ?? new Uint8Array(0);
  const comment = text(o.comment ?? '');
  const common = Buffer.alloc(26);
  common.writeUInt16LE(20, 0);
  common.writeUInt16LE(0x0800 | (o.flags ?? 0), 2);
  common.writeUInt16LE(o.deflate ? 8 : 0, 4);
  common.writeUInt16LE(o.date ?? 0x21, 8);
  common.writeUInt32LE(crc32(content), 10);
  common.writeUInt32LE(data.length, 14);
  common.writeUInt32LE(content.length, 18);
  common.writeUInt16LE(name.length, 22);
  common.writeUInt16LE(extra.length, 24);
  const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, name, extra, data]);
  const tail = Buffer.alloc(14);
  tail.writeUInt16LE(comment.length, 0);
  const central = Buffer.concat([
    Buffer.from('PK\x01\x02\x14\x00', 'latin1'),
    common,
    tail,
    name,
    extra,
    comment,
  ]);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(local.length, 16);
  return new Uint8Array(Buffer.concat([local, central, end]));
}

describe('zip', () => {
  it('computes CRC-32', () => {
    expect(crc32(text('123456789'))).toBe(0xcbf43926);
  });

  it('round-trips entries', () => {
    expect(readZip(writeZip(three))).toEqual({ entries: three, problems: [] });
    expect(readZip(writeZip([]))).toEqual({ entries: [], problems: [] });
  });

  it('always writes the same bytes', () => {
    const hash = createHash('sha256').update(writeZip(three)).digest('hex');
    expect(hash).toBe('50eecd31ebc713e67a799cda729e7061c4f29a4ef26d00fb37479d326c360fa0');
  });

  it.runIf(hasUnzip)('writes archives unzip accepts', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'spite-zip-')), 'a.zip');
    writeFileSync(file, writeZip(three));
    expect(execFileSync('unzip', ['-t', file], { encoding: 'utf8' })).toContain('No errors');
  });

  it('reads a hand-built archive in the one accepted shape', () => {
    expect(readZip(oddZip({})).problems).toEqual([]);
  });

  it.each([
    ['a deflated entry', { deflate: true }, 'must be stored uncompressed'],
    ['extra fields', { extra: new Uint8Array(4) }, 'has extra fields'],
    ['a data descriptor', { flags: 8 }, 'has a data descriptor'],
    ['an entry comment', { comment: 'hi' }, 'has a comment'],
    ['another date', { date: 0x5c21 }, 'is not dated 1980-01-01'],
  ])('rejects %s, naming the entry', (_, odd, message) => {
    const { problems } = readZip(oddZip(odd));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^manifest\.json {2}/);
    expect(problems[0]).toContain(message);
  });

  it('rejects flags and layouts no other check names', () => {
    expect(readZip(oddZip({ flags: 2 })).problems).toEqual([
      'the archive is not laid out as a bundle',
    ]);
  });

  it('rejects damaged content, repeated names and trailing data', () => {
    const damaged = writeZip(three);
    damaged[30 + 'manifest.json'.length]! ^= 1;
    expect(readZip(damaged).problems).toEqual(['manifest.json  is damaged (wrong checksum)']);
    expect(readZip(writeZip([three[0]!, three[0]!])).problems).toEqual([
      'manifest.json  appears more than once',
    ]);
    const longer = new Uint8Array([...writeZip(three), 0]);
    expect(readZip(longer).problems).toEqual(['the archive has a comment or trailing data']);
  });

  it('throws for bytes that are not a whole archive', () => {
    for (const bytes of [new Uint8Array(0), text('hello'), writeZip(three).subarray(0, 400)]) {
      expect(() => readZip(bytes)).toThrow(UnreadableZipError);
    }
    // Cut at the front: the directory no longer points at entries.
    expect(() => readZip(writeZip(three).subarray(40))).toThrow(UnreadableZipError);
  });
});
