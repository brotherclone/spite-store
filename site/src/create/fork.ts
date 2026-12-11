import type { EngineFormats } from '@spite-store/engine';
import { formatLineage } from '@spite-store/bundle';

/** Forking a piece: its manifest under a new id and title, and the record of where it came from. */

export interface ForkNames {
  id: string;
  title: string;
}

const PIECE_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** Why a piece can't be forked under these names; nothing when it can. */
export function forkProblems({ id, title }: ForkNames, parentId: string): string[] {
  const problems: string[] = [];
  if (!PIECE_ID.test(id)) {
    problems.push(
      `"${id}" can't be an id: use 1 to 64 lowercase letters, digits, "-" or "_", starting with a letter or digit`,
    );
  } else if (id === parentId) {
    problems.push(`the fork needs an id of its own, not its parent's "${parentId}"`);
  }
  if (title.trim() === '') problems.push('the fork needs a title');
  return problems;
}

type Json = Record<string, unknown>;

const parse = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) as Json;
/** A draft's one form: two-space JSON with a trailing newline. */
const format = (data: Json) => new TextEncoder().encode(JSON.stringify(data, null, 2) + '\n');

/**
 * The fork's manifest: the parent's with a new id and title, no `fallback` (a recording of the
 * parent), and pinned to `engine`. Every other field, and the order of the keys, is kept.
 */
export function forkManifest(
  parent: Uint8Array,
  { id, title }: ForkNames,
  engine: Readonly<EngineFormats>,
): Uint8Array<ArrayBuffer> {
  const fork: Json = {};
  const data = parse(parent);
  const pin = { trace: engine.trace, render: engine.render };
  for (const [key, value] of Object.entries(data)) {
    if (key === 'fallback') continue;
    if (key === 'id') fork.id = id;
    else if (key === 'title') fork.title = title;
    else if (key === 'engine') fork.engine = pin;
    else fork[key] = value;
    if (key === 'specVersion' && !('engine' in data)) fork.engine = pin;
  }
  return format(fork);
}

/** The draft with one clip's hash replaced. Every other clip, even one with the same hash, is kept. */
export function replaceClipHash(
  manifest: Uint8Array,
  clip: string,
  hash: string,
): Uint8Array<ArrayBuffer> {
  const data = parse(manifest);
  (data.clips as Record<string, { hash: string }>)[clip]!.hash = hash;
  return format(data);
}

/** The fork's `lineage.json`: its parent, the hash of the bytes forked, and their label if any. */
export async function forkLineage(
  parent: { piece: string; bytes: Uint8Array<ArrayBuffer>; label: string | null },
  digest: (bytes: Uint8Array<ArrayBuffer>) => Promise<string>,
): Promise<Uint8Array<ArrayBuffer>> {
  const version = `sha256:${await digest(parent.bytes)}`;
  const label = parent.label ?? undefined;
  return new TextEncoder().encode(
    formatLineage({ forkedFrom: { piece: parent.piece, version, label } }),
  );
}
