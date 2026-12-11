import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../..');

describe('README', () => {
  it('has a stem-cutting example that runs and prints what it says', () => {
    const readme = readFileSync(join(import.meta.dirname, '../README.md'), 'utf8');
    const examples = [...readme.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]!);
    const example = examples.filter((code) => code.includes('cutStem('));
    expect(example).toHaveLength(1);
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', example[0]!], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(output.trim()).toBe('192000');
  });
});
