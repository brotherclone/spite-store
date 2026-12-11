import { readZip, writeZip } from './zip.js';

export const MANIFEST_ENTRY = 'manifest.json';
export const LINEAGE_ENTRY = 'lineage.json';

const HASH = /^sha256:[0-9a-f]{64}$/;

/** The entry name of a stem, from its `sha256:<hex>` hash. */
export const stemEntry = (hash: string): string => `stems/${hash.slice('sha256:'.length)}.flac`;

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The distinct clip hashes in a parsed manifest, ascending, each with the ids of its clips. Reads
 * only what is well formed: checking the manifest itself is the importer's job.
 */
export function clipStems(manifest: unknown): Map<string, string[]> {
  const clips = (manifest as { clips?: unknown } | null | undefined)?.clips;
  const byHash = new Map<string, string[]>();
  if (typeof clips === 'object' && clips !== null) {
    for (const id of Object.keys(clips).sort(compare)) {
      const hash = (clips as Record<string, { hash?: unknown } | null>)[id]?.hash;
      if (typeof hash !== 'string' || !HASH.test(hash)) continue;
      byHash.set(hash, [...(byHash.get(hash) ?? []), id]);
    }
  }
  return new Map([...byHash].sort(([a], [b]) => compare(a, b)));
}

const describeStem = (hash: string, clips: readonly string[]) =>
  `the stem of ${clips.join(', ')}  ${hash}`;
const isObject = (v: unknown): v is object => typeof v === 'object' && v !== null;

/**
 * Writes a bundle: the manifest, the lineage, then the manifest's stems by ascending hash. The
 * same inputs always give the same bytes. `stems` holds exactly the manifest's stems by
 * `sha256:<hex>` hash. Throws an Error listing every problem otherwise.
 */
export function writeBundle(
  manifest: Uint8Array,
  lineage: Uint8Array,
  stems: ReadonlyMap<string, Uint8Array>,
): Uint8Array<ArrayBuffer> {
  const data: unknown = JSON.parse(new TextDecoder().decode(manifest));
  const needed = clipStems(data);
  const problems: string[] = [];
  if (isObject(data) && 'fallback' in data) problems.push('the manifest has a fallback');
  for (const [hash, clips] of needed) {
    if (!stems.has(hash)) problems.push(`${describeStem(hash, clips)} is missing`);
  }
  for (const hash of stems.keys()) {
    if (!needed.has(hash)) problems.push(`no clip uses the stem ${hash}`);
  }
  if (problems.length > 0) throw new Error(problems.join('\n'));
  return writeZip([
    { name: MANIFEST_ENTRY, bytes: manifest },
    { name: LINEAGE_ENTRY, bytes: lineage },
    ...[...needed.keys()].map((hash) => ({ name: stemEntry(hash), bytes: stems.get(hash)! })),
  ]);
}

export interface ReadBundle {
  /** The exact bytes of `manifest.json` and `lineage.json`, when the archive has them. */
  manifest?: Uint8Array;
  lineage?: Uint8Array;
  /** The manifest's stems the archive holds, by `sha256:<hex>` hash. Their content isn't checked. */
  stems: Map<string, Uint8Array>;
  /** Every way the archive isn't a bundle, each naming its entry or clip. */
  problems: string[];
}

/**
 * Reads a bundle's archive and checks its shape: its encoding, and that it holds exactly the
 * manifest, the lineage and the manifest's stems. Checking what the files say, and that stems
 * hash to their names, is left to the importer. Throws `UnreadableZipError` when the bytes
 * aren't a zip archive.
 */
export function readBundle(bytes: Uint8Array): ReadBundle {
  const { entries, problems } = readZip(bytes);
  const files = new Map(entries.map((e) => [e.name, e.bytes]));
  // A compressed entry is reported once, as compressed, not as missing too.
  const reported = (name: string) => problems.some((p) => p.startsWith(`${name}  `));
  const manifest = files.get(MANIFEST_ENTRY);
  const lineage = files.get(LINEAGE_ENTRY);
  for (const name of [MANIFEST_ENTRY, LINEAGE_ENTRY]) {
    if (!files.has(name) && !reported(name)) problems.push(`${name}  missing`);
  }
  const stems = new Map<string, Uint8Array>();
  let data: unknown;
  let parsed = false;
  if (manifest) {
    try {
      data = JSON.parse(new TextDecoder().decode(manifest));
      parsed = true;
    } catch (error) {
      problems.push(`${MANIFEST_ENTRY}  not valid JSON (${(error as Error).message})`);
    }
  }
  const expected = new Set([MANIFEST_ENTRY, LINEAGE_ENTRY]);
  if (isObject(data) && 'fallback' in data) {
    problems.push(`${MANIFEST_ENTRY}  has a fallback, which a bundle can't carry`);
  }
  for (const [hash, clips] of clipStems(data)) {
    const name = stemEntry(hash);
    expected.add(name);
    const stem = files.get(name);
    if (stem) stems.set(hash, stem);
    else if (!reported(name)) problems.push(`${describeStem(hash, clips)} is missing`);
  }
  for (const name of files.keys()) {
    const stem = /^stems\/[0-9a-f]{64}\.flac$/.test(name);
    // Without a manifest there's no telling which stems belong.
    if (!expected.has(name) && (parsed || !stem)) {
      problems.push(`${name}  not part of a bundle`);
    }
  }
  if (problems.length === 0 && [...files.keys()].join() !== [...expected].join()) {
    problems.push(
      `its entries are not in the order ${MANIFEST_ENTRY}, ${LINEAGE_ENTRY}, then stems by hash`,
    );
  }
  return { manifest, lineage, stems, problems };
}
