import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(import.meta.dirname, '../public/styles/spite.css'), 'utf8');

/** The custom properties declared directly in a `{ … }` block's body. */
function properties(block: string): Map<string, string> {
  const props = new Map<string, string>();
  for (const m of block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) props.set(m[1]!, m[2]!.trim());
  return props;
}

/** The light tokens: the first `:root` block. The dark ones: `:root` inside the dark media query. */
const light = properties(/:root\s*\{([^}]*)\}/.exec(css)![1]!);
const dark = properties(
  /@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/.exec(css)![1]!,
);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe('/styles/spite.css', () => {
  it('defines the same colour tokens for both schemes, each with its color-scheme', () => {
    const colours = [...light.keys()].filter((k) => /^#[0-9a-f]{6}$/.test(light.get(k)!));
    expect(colours).toEqual(
      expect.arrayContaining(['--stage', '--ink', '--signal', '--on-signal', '--phase', '--blood']),
    );
    for (const name of colours) expect(dark.has(name), name).toBe(true);
    expect(/:root\s*\{[^}]*color-scheme:\s*light;/.test(css)).toBe(true);
    expect(
      /prefers-color-scheme: dark\)\s*\{\s*:root\s*\{[^}]*color-scheme:\s*dark;/.test(css),
    ).toBe(true);
  });

  it.each([
    ['--ink', '--stage'],
    ['--ink', '--stage-raised'],
    ['--ink-muted', '--stage'],
    ['--ink-muted', '--stage-raised'],
    ['--phase', '--stage'],
    ['--phase', '--stage-raised'],
    ['--blood', '--stage'],
    ['--on-signal', '--signal'],
  ])('keeps %s on %s at 4.5:1 or better in both schemes', (fg, bg) => {
    for (const [scheme, tokens] of [
      ['light', light],
      ['dark', dark],
    ] as const) {
      const ratio = contrast(tokens.get(fg)!, tokens.get(bg)!);
      expect(ratio, `${scheme}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  it('ends every font stack in a generic family', () => {
    const stacks = [...light].filter(([name]) => name.startsWith('--font-'));
    expect(stacks.length).toBeGreaterThanOrEqual(7);
    for (const [name, stack] of stacks) {
      expect(stack, name).toMatch(/,\s*(serif|sans-serif|monospace|cursive|system-ui)$/);
    }
  });

  it('never animates', () => {
    expect(css).not.toMatch(/@keyframes/);
    expect(css).not.toMatch(/(^|[;{\s])animation(-[a-z]+)?\s*:/m);
  });

  it('loads no fonts or styles from anywhere but the page', () => {
    expect(css).not.toMatch(/@import/);
    expect(css).not.toMatch(/url\((?!["']?data:)/);
  });
});
