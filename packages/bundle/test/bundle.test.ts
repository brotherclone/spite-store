import { describe, expect, it } from 'vitest';
import { readBundle, readZip, stemEntry, writeBundle, writeZip } from '../src/index.js';

const text = (s: string) => new TextEncoder().encode(s);
const A = `sha256:${'a'.repeat(64)}`;
const B = `sha256:${'b'.repeat(64)}`;
const C = `sha256:${'c'.repeat(64)}`;
const manifestOf = (clips: Record<string, string>, extra: object = {}) =>
  text(
    JSON.stringify({
      id: 'x',
      clips: Object.fromEntries(Object.entries(clips).map(([id, hash]) => [id, { hash }])),
      ...extra,
    }),
  );
const manifest = manifestOf({ one: B, two: A, three: B });
const lineage = text('{}');
const stems = new Map([
  [B, text('stem b')],
  [A, text('stem a')],
]);
const entries = () => readZip(writeBundle(manifest, lineage, stems)).entries;

describe('writeBundle', () => {
  it('holds one stem per distinct hash, in order', () => {
    expect(entries().map((e) => e.name)).toEqual([
      'manifest.json',
      'lineage.json',
      stemEntry(A),
      stemEntry(B),
    ]);
  });

  it('always gives the same bytes, whatever order the stems came in', () => {
    const again = new Map([...stems].reverse());
    expect(writeBundle(manifest, lineage, again)).toEqual(writeBundle(manifest, lineage, stems));
  });

  it('refuses a fallback, a missing stem and an unused one, all at once', () => {
    const bad = manifestOf({ one: A, two: B }, { fallback: {} });
    const given = new Map([
      [A, text('a')],
      [C, text('c')],
    ]);
    let message = '';
    try {
      writeBundle(bad, lineage, given);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message.split('\n')).toEqual([
      'the manifest has a fallback',
      `the stem of two  ${B} is missing`,
      `no clip uses the stem ${C}`,
    ]);
  });
});

describe('readBundle', () => {
  it('reads back what was written', () => {
    const read = readBundle(writeBundle(manifest, lineage, stems));
    expect(read.problems).toEqual([]);
    expect(read.manifest).toEqual(manifest);
    expect(read.lineage).toEqual(lineage);
    expect([...read.stems]).toEqual([...stems].sort(([a], [b]) => (a < b ? -1 : 1)));
  });

  it('names a missing stem by its clips and hash', () => {
    const { problems } = readBundle(writeZip(entries().filter((e) => e.name !== stemEntry(B))));
    expect(problems).toEqual([`the stem of one, three  ${B} is missing`]);
  });

  it('reports missing, extra and misnamed entries together', () => {
    const odd = writeZip([
      { name: 'manifest.json', bytes: manifest },
      { name: 'README.md', bytes: text('hi') },
      { name: stemEntry(A), bytes: text('a') },
      { name: stemEntry(B).replace('.flac', '.wav'), bytes: text('b') },
      { name: stemEntry(C), bytes: text('c') },
    ]);
    expect(readBundle(odd).problems).toEqual([
      'lineage.json  missing',
      `the stem of one, three  ${B} is missing`,
      'README.md  not part of a bundle',
      `${stemEntry(B).replace('.flac', '.wav')}  not part of a bundle`,
      `${stemEntry(C)}  not part of a bundle`,
    ]);
  });

  it('refuses entries out of order', () => {
    const [m, l, a, b] = entries();
    for (const order of [
      [l!, m!, a!, b!],
      [m!, l!, b!, a!],
    ]) {
      expect(readBundle(writeZip(order)).problems).toEqual([
        'its entries are not in the order manifest.json, lineage.json, then stems by hash',
      ]);
    }
  });

  it('refuses a fallback and a manifest that is not JSON', () => {
    const withFallback = writeZip([
      { name: 'manifest.json', bytes: manifestOf({}, { fallback: {} }) },
      { name: 'lineage.json', bytes: lineage },
    ]);
    expect(readBundle(withFallback).problems).toEqual([
      "manifest.json  has a fallback, which a bundle can't carry",
    ]);
    const broken = writeZip([
      { name: 'manifest.json', bytes: text('{') },
      { name: 'lineage.json', bytes: lineage },
      { name: stemEntry(A), bytes: text('a') },
    ]);
    expect(readBundle(broken).problems).toEqual([
      expect.stringMatching(/^manifest\.json {2}not valid JSON/),
    ]);
  });
});
