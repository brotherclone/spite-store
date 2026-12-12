/** What a piece was forked from: a bundle's `lineage.json`. */
export interface Lineage {
  forkedFrom: {
    /** The parent's manifest id. */
    piece: string;
    /** The sha256 of the exact parent manifest bytes that were forked. */
    version: string;
    /** The parent version's label, when it has one. */
    label?: string;
  };
}

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const HASH = /^sha256:[0-9a-f]{64}$/;
const LABEL = /^[a-z0-9][a-z0-9._-]{0,31}$/;
const HEX64 = /^[0-9a-f]{64}$/;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const show = (v: unknown) => (v === undefined ? 'nothing' : JSON.stringify(v));

/** Parses and checks a `lineage.json`, returning it or every problem found. */
export function parseLineage(text: string): { lineage: Lineage } | { problems: string[] } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { problems: [`not valid JSON (${(error as Error).message})`] };
  }
  if (!isRecord(data)) return { problems: ['must be an object with "forkedFrom"'] };
  const problems: string[] = [];
  for (const key of Object.keys(data)) {
    if (key !== 'forkedFrom') problems.push(`unknown field "${key}"`);
  }
  const from = data.forkedFrom;
  if (!isRecord(from)) {
    problems.push('"forkedFrom" must be an object with "piece" and "version"');
    return { problems };
  }
  for (const key of Object.keys(from)) {
    if (!['piece', 'version', 'label'].includes(key)) {
      problems.push(`unknown field "forkedFrom.${key}"`);
    }
  }
  const { piece, version, label } = from;
  if (typeof piece !== 'string' || !ID.test(piece)) {
    problems.push(`forkedFrom.piece ${show(piece)} is not a valid piece id`);
  }
  if (typeof version !== 'string' || !HASH.test(version)) {
    problems.push(`forkedFrom.version ${show(version)} is not a sha256:<64 hex> hash`);
  }
  if (
    'label' in from &&
    (typeof label !== 'string' || !LABEL.test(label) || label === 'working' || HEX64.test(label))
  ) {
    problems.push(`forkedFrom.label ${show(label)} is not a valid version label`);
  }
  return problems.length > 0 ? { problems } : { lineage: data as unknown as Lineage };
}

/** The file's text: fixed key order, two-space indentation and a trailing newline. */
export function formatLineage({ forkedFrom: { piece, version, label } }: Lineage): string {
  const forkedFrom = { piece, version, ...(label === undefined ? {} : { label }) };
  return JSON.stringify({ forkedFrom }, null, 2) + '\n';
}
