import { clipStems, writeBundle } from '@spite-store/bundle';

/** How many stems are fetched at once. */
const WIDTH = 4;

export interface ExportDeps {
  /** A stem kept in the browser, by its lowercase hex sha256. */
  stem: (hex: string) => Promise<Uint8Array | undefined>;
  fetch: (
    url: string,
  ) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;
  /** The lowercase hex sha256 of `bytes`. */
  digest: (bytes: Uint8Array<ArrayBuffer>) => Promise<string>;
  onProgress?: (done: number, total: number) => void;
}

export type Exported =
  { ok: true; bundle: Uint8Array<ArrayBuffer> } | { ok: false; problems: string[] };

/**
 * Makes a draft's bundle: its manifest, its lineage and every stem its clips use, taken from the
 * browser or fetched from the site, each checked against its hash. One bad stem means no bundle;
 * every bad one is named, by its clips and hash.
 */
export async function exportDraft(
  manifest: Uint8Array,
  lineage: Uint8Array,
  deps: ExportDeps,
): Promise<Exported> {
  const needed = [...clipStems(JSON.parse(new TextDecoder().decode(manifest)))];
  const stems = new Map<string, Uint8Array>();
  const problems = new Map<string, string>();
  let done = 0;
  deps.onProgress?.(done, needed.length);

  const collect = async (hash: string): Promise<void> => {
    const hex = hash.slice('sha256:'.length);
    const local = await deps.stem(hex);
    let bytes: Uint8Array<ArrayBuffer>;
    if (local) {
      bytes = new Uint8Array(local);
    } else {
      const response = await deps.fetch(`/stems/${hex}.flac`);
      if (!response.ok) throw new Error(`couldn't be fetched (HTTP ${response.status})`);
      bytes = new Uint8Array(await response.arrayBuffer());
    }
    if ((await deps.digest(bytes)) !== hex) throw new Error("doesn't match its hash");
    stems.set(hash, bytes);
  };

  const queue = [...needed];
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [hash, clips] = next;
      try {
        await collect(hash);
      } catch (error) {
        problems.set(hash, `${clips.join(', ')}  ${hash}  ${(error as Error).message}`);
      }
      deps.onProgress?.(++done, needed.length);
    }
  };
  await Promise.all(Array.from({ length: WIDTH }, worker));

  if (problems.size > 0) {
    // In the manifest's hash order, not the order the requests happened to fail in.
    return { ok: false, problems: needed.flatMap(([hash]) => problems.get(hash) ?? []) };
  }
  return { ok: true, bundle: writeBundle(manifest, lineage, stems) };
}
