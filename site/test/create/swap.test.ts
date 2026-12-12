import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { barFrame, decodeFlac, encodeFlac, quantize24, type Manifest } from '@spite-store/engine';
import { describe, expect, it } from 'vitest';
import { buildWav, noiseBytes } from '../../../packages/engine/test/helpers/wav-fixtures.js';
import { forkManifest, replaceClipHash } from '../../src/create/fork.js';
import { swapClip, type SwapDeps } from '../../src/create/swap.js';
import { webDigest } from '../../src/url.js';

const root = join(import.meta.dirname, '../../..');
const riverBytes = readFileSync(join(root, 'pieces/the-river-forgets-to-answer/manifest.json'));
const draft = forkManifest(riverBytes, { id: 'remix', title: 'Remix' }, { trace: 1, render: 1 });
const river = JSON.parse(new TextDecoder().decode(draft)) as Manifest;
const clip = 'cello-close-1'; // 4 bars, of 160,000 frames

const deps = (decode: SwapDeps['decode'] = () => Promise.reject(new Error('not audio'))) => ({
  decode,
  digest: webDigest,
});
const wavOf = (frames: number, channels = 1) =>
  new Uint8Array(buildWav({ samples: noiseBytes(frames, 3 * channels), channels }));
const swap = (file: Uint8Array<ArrayBuffer>, startBar: number, tailBars: number, d = deps()) =>
  swapClip({ file, manifest: river, clip, startBar, tailBars }, d);

describe('swapClip with a 48 kHz WAV', () => {
  it('gives the stem spite pack gives, which replaces only that clip', async () => {
    const file = wavOf(barFrame(river, 10), 2);
    const result = await swap(file, 5, 1);
    if (!result.ok) throw new Error(result.message);
    expect(result.exact).toBe(true);

    // The same WAV, start bar and length through the real `spite pack`.
    const dir = mkdtempSync(join(tmpdir(), 'spite-swap-'));
    writeFileSync(join(dir, 'take.wav'), file);
    const piece = {
      specVersion: '0.1',
      id: 'one',
      title: 'One',
      tempo: river.tempo,
      clips: { [clip]: { hash: `sha256:${'0'.repeat(64)}`, lengthBars: 4 } },
      start: 's',
      sections: [{ id: 's', lengthBars: 4, slots: [{ id: 'a', pool: [{ clip, weight: 1 }] }] }],
    };
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(piece));
    const sha256 = `sha256:${createHash('sha256').update(file).digest('hex')}`;
    writeFileSync(
      join(dir, 'pack.json'),
      JSON.stringify({
        sources: { take: { file: 'take.wav', sha256 } },
        clips: { [clip]: { source: 'take', startBar: 5, bars: 5 } },
      }),
    );
    execFileSync(process.execPath, [
      join(root, 'packages/cli/bin/spite.js'),
      'pack',
      join(dir, 'manifest.json'),
      '--source',
      dir,
      '--stems',
      join(dir, 'stems'),
      '--update',
    ]);
    const packed = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
    expect(result.hash).toBe(packed.clips[clip]!.hash);

    const after = JSON.parse(
      new TextDecoder().decode(replaceClipHash(draft, clip, result.hash)),
    ) as Manifest;
    const expected = structuredClone(river);
    expected.clips[clip]!.hash = result.hash;
    expect(after).toEqual(expected);
  }, 30_000);

  it('refuses a file that is too short, saying what it has and what is needed', async () => {
    expect(await swap(wavOf(barFrame(river, 7) - 1), 4, 1)).toEqual({
      ok: false,
      message: 'the file is too short: it has 2 whole bar(s) from bar 4, and 5 are needed',
    });
  });

  it.each([
    [-1, 1, 'start bar'],
    [0.5, 1, 'start bar'],
    [NaN, 1, 'start bar'],
    [0, 9, 'tail'],
    [0, -1, 'tail'],
  ])('refuses start bar %d with tail %d', async (startBar, tail, message) => {
    const result = await swap(wavOf(10), startBar, tail);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining(message) });
  });
});

describe('swapClip with any other file', () => {
  const other = new TextEncoder().encode('an mp3, say');
  const frames = barFrame(river, 4);
  const wave = (scale: number) =>
    Float32Array.from({ length: frames }, (_, i) => (((i * 7919) % 2001) / 1000 - 1) * scale);

  it('quantizes what the browser decoded to 24 bits', async () => {
    const channels = [wave(1), wave(0.3)];
    const result = await swap(
      other,
      0,
      0,
      deps(async () => channels),
    );
    if (!result.ok) throw new Error(result.message);
    expect(result.exact).toBe(false);
    const want = channels.map((c) => Int32Array.from(c, (x) => quantize24(x)));
    expect(Buffer.compare(result.stem, encodeFlac(want, 24))).toBe(0);
    expect(decodeFlac(result.stem).channels).toHaveLength(2);
  });

  it('refuses more than 2 channels', async () => {
    const six = Array.from({ length: 6 }, () => wave(1));
    expect(
      await swap(
        other,
        0,
        0,
        deps(async () => six),
      ),
    ).toEqual({
      ok: false,
      message: 'the file has 6 channels; a clip can have 1 or 2',
    });
  });

  it('refuses a file the browser cannot decode', async () => {
    expect(await swap(other, 0, 0)).toEqual({
      ok: false,
      message: "this browser can't decode the file as audio",
    });
  });

  it('decodes a WAV spite pack would refuse', async () => {
    const at44 = new Uint8Array(buildWav({ samples: noiseBytes(100, 3), rate: 44100 }));
    const result = await swap(
      at44,
      0,
      0,
      deps(async () => [wave(1)]),
    );
    expect(result).toMatchObject({ ok: true, exact: false });
  });
});
