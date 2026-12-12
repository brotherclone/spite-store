import { describe, expect, it } from 'vitest';
import { formatLineage, parseLineage } from '../src/index.js';

const version = `sha256:${'a'.repeat(64)}`;
const parse = (data: unknown) => parseLineage(JSON.stringify(data));

describe('lineage', () => {
  it.each([
    ['with a label', { forkedFrom: { piece: 'river', version, label: 'v1' } }],
    ['without one', { forkedFrom: { piece: 'river', version } }],
  ])('round-trips a valid lineage %s', (_, lineage) => {
    expect(parseLineage(formatLineage(lineage))).toEqual({ lineage });
    expect(formatLineage(lineage)).toBe(JSON.stringify(lineage, null, 2) + '\n');
  });

  it.each([
    ['an unknown field', { forkedFrom: { piece: 'river', version }, author: 'x' }, '"author"'],
    ['an unknown inner field', { forkedFrom: { piece: 'a', version, when: 1 } }, 'forkedFrom.when'],
    ['a bad id', { forkedFrom: { piece: 'The River', version } }, 'forkedFrom.piece "The River"'],
    ['a bad hash', { forkedFrom: { piece: 'river', version: 'v1' } }, 'forkedFrom.version "v1"'],
    ['a missing hash', { forkedFrom: { piece: 'river' } }, 'forkedFrom.version nothing'],
    ['a bad label', { forkedFrom: { piece: 'river', version, label: 'V 1' } }, '"V 1"'],
    ['a reserved label', { forkedFrom: { piece: 'a', version, label: 'working' } }, '"working"'],
    ['no forkedFrom', {}, '"forkedFrom" must be'],
    ['a list', [], 'must be an object'],
  ])('rejects %s', (_, data, message) => {
    const result = parse(data);
    expect('problems' in result && result.problems.join('\n')).toContain(message);
  });

  it('reports every problem, and JSON that does not parse', () => {
    const result = parse({ author: 'x', forkedFrom: { piece: '', version: '', label: '' } });
    expect('problems' in result && result.problems).toHaveLength(4);
    expect(parseLineage('{')).toEqual({ problems: [expect.stringContaining('not valid JSON')] });
  });
});
