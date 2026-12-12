import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  UnreadableZipError,
  parseLineage,
  readBundle,
  stemEntry,
  type ReadBundle,
} from '@spite-store/bundle';
import { checkPin, decodeFlac, describePinMismatch, type Manifest } from '@spite-store/engine';
import { parse } from '../args.js';
import { EXIT_INVALID, EXIT_OK, EXIT_USAGE, UsageError, sha256 } from '../common.js';
import { DEFAULT_STEMS_DIR } from '../stems.js';
import { validateManifest } from '../validate.js';

const DEFAULT_PIECES_DIR = 'pieces';

const stemName = (hash: string) => `${hash.slice('sha256:'.length)}.flac`;

/** The bundle's manifest when it is valid; otherwise adds every problem with it. */
function checkManifestEntry(bytes: Uint8Array, problems: string[]): Manifest | null {
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null; // readBundle has reported it
  }
  const errors = validateManifest(data);
  problems.push(...errors.map((e) => `manifest.json  ${e.pointer || '(root)'}  ${e.message}`));
  if (errors.length > 0) return null;
  const manifest = data as Manifest;
  if (manifest.engine === undefined) {
    problems.push('manifest.json  /engine  not pinned; a bundle must be pinned to this engine');
  }
  for (const m of checkPin(manifest)) {
    problems.push(`manifest.json  /engine/${m.format}  ${describePinMismatch(m)}`);
  }
  return manifest;
}

/** Checks everything a bundle holds and where it would go, adding every problem. */
function check(
  bundle: ReadBundle,
  piecesDir: string,
  stemsDir: string,
): { manifest: Manifest | null; present: Set<string>; problems: string[] } {
  const problems = [...bundle.problems];
  const manifest = bundle.manifest ? checkManifestEntry(bundle.manifest, problems) : null;

  if (bundle.lineage) {
    const parsed = parseLineage(new TextDecoder().decode(bundle.lineage));
    if ('problems' in parsed) {
      problems.push(...parsed.problems.map((p) => `lineage.json  ${p}`));
    } else if (manifest && parsed.lineage.forkedFrom.piece === manifest.id) {
      problems.push(`lineage.json  says "${manifest.id}" is forked from itself`);
    }
  }

  const present = new Set<string>();
  for (const [hash, bytes] of bundle.stems) {
    const entry = stemEntry(hash);
    const actual = sha256(bytes);
    if (actual !== hash) {
      problems.push(`${entry}  doesn't hash to its name: its hash is ${actual}`);
    } else {
      try {
        decodeFlac(bytes, entry);
      } catch (error) {
        problems.push(`${entry}  is not a stem: ${(error as Error).message}`);
      }
    }
    const file = join(stemsDir, stemName(hash));
    if (existsSync(file)) {
      if (sha256(readFileSync(file)) === hash) present.add(hash);
      else problems.push(`${file}  doesn't hash to its name; remove it and import again`);
    }
  }

  if (manifest && existsSync(join(piecesDir, manifest.id))) {
    problems.push(
      `${join(piecesDir, manifest.id)}  already exists; import never overwrites a piece`,
    );
  }
  return { manifest, present, problems };
}

export function importCommand(argv: string[]): number {
  const { values, positionals } = parse(argv, {
    pieces: { type: 'string' },
    stems: { type: 'string' },
  });
  if (positionals.length !== 1) throw new UsageError('import takes exactly one bundle');
  const file = positionals[0]!;
  const piecesDir = values.pieces ?? DEFAULT_PIECES_DIR;
  const stemsDir = values.stems ?? DEFAULT_STEMS_DIR;

  let bundle: ReadBundle;
  try {
    bundle = readBundle(new Uint8Array(readFileSync(file)));
  } catch (error) {
    const reason =
      error instanceof UnreadableZipError
        ? error.message
        : (error as NodeJS.ErrnoException).code === 'ENOENT'
          ? 'no such file'
          : String(error);
    console.error(`${file}  error: ${reason}`);
    return EXIT_USAGE;
  }

  const { manifest, present, problems } = check(bundle, piecesDir, stemsDir);
  if (problems.length > 0 || !manifest) {
    for (const p of problems) console.error(`${file}  ${p}`);
    console.error(`${problems.length} problem(s) with the bundle; nothing imported`);
    return EXIT_INVALID;
  }

  // Stems first, each under a temporary name until it is whole, and the piece last: an import
  // that is interrupted leaves at most extra stems, which are named by content and harmless.
  mkdirSync(stemsDir, { recursive: true });
  let written = 0;
  for (const [hash, bytes] of bundle.stems) {
    if (present.has(hash)) continue;
    const path = join(stemsDir, stemName(hash));
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, bytes);
    renameSync(temporary, path);
    written++;
  }
  const pieceDir = join(piecesDir, manifest.id);
  mkdirSync(piecesDir, { recursive: true });
  try {
    mkdirSync(pieceDir); // fails if it has appeared since the check
  } catch (error) {
    console.error(`${pieceDir}  can't be created: ${(error as Error).message}`);
    return EXIT_INVALID;
  }
  writeFileSync(join(pieceDir, 'manifest.json'), bundle.manifest!);
  writeFileSync(join(pieceDir, 'lineage.json'), bundle.lineage!);

  console.log(`${manifest.id}  imported to ${pieceDir}`);
  console.log(
    `${written} stem(s) written to ${stemsDir}, ${present.size} already there and skipped`,
  );
  console.log(`next: spite freeze ${join(pieceDir, 'manifest.json')}`);
  return EXIT_OK;
}
