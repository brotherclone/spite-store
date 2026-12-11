import { describe, expect, it } from 'vitest';
import { decodeFlac } from '../../src/audio/flac.js';
import { barFrame } from '../../src/audio/timing.js';
import {
  SourceTooShortError,
  cutStem,
  pcmSource,
  readFrames,
  readWavLayout,
  sliceStem,
  wavSource,
} from '../../src/audio/wavslice.js';
import type { Manifest } from '../../src/manifest.js';
import { buildWav, noiseBytes } from '../helpers/wav-fixtures.js';

const meta = (n: number): Uint8Array => new Uint8Array(n).fill(0x42);

/** Little-endian signed integers from raw sample bytes. */
function ints(bytes: Uint8Array, bps: number): number[] {
  const out: number[] = [];
  for (let p = 0; p < bytes.length; p += bps) {
    let v = 0;
    for (let i = bps - 1; i >= 0; i--) v = v * 256 + bytes[p + i]!;
    out.push(v >= 2 ** (8 * bps - 1) ? v - 2 ** (8 * bps) : v);
  }
  return out;
}

describe('readWavLayout and sliceStem', () => {
  it('keeps the source samples for the range exactly (24-bit mono)', () => {
    const samples = noiseBytes(1000, 3);
    const src = buildWav({ samples });
    const out = sliceStem(src, readWavLayout(src), 100, 351);
    expect(String.fromCharCode(...out.subarray(0, 4))).toBe('fLaC');
    const stem = decodeFlac(out);
    expect(stem.frames).toBe(251);
    expect(stem.channels.length).toBe(1);
    const want = ints(samples.subarray(300, 1053), 3);
    expect(Array.from(stem.channels[0]!, (v) => v * 8388608)).toEqual(want);
  });

  it('reads 16-bit stereo frames', () => {
    const samples = noiseBytes(64, 4, 5);
    const src = buildWav({ samples, bits: 16, channels: 2 });
    const [l, r] = readFrames(src, readWavLayout(src), 0, 64);
    const all = ints(samples, 2);
    expect(Array.from(l!)).toEqual(all.filter((_, i) => i % 2 === 0));
    expect(Array.from(r!)).toEqual(all.filter((_, i) => i % 2 === 1));
  });

  it('ignores metadata chunks and the extensible header', () => {
    const samples = noiseBytes(500, 6, 7);
    const plain = buildWav({ samples, channels: 2 });
    const tagged = buildWav({
      samples,
      channels: 2,
      extensible: true,
      before: [
        ['JUNK', meta(92)],
        ['bext', meta(603)],
      ],
      after: [['LGWV', meta(18)]],
    });
    const a = sliceStem(plain, readWavLayout(plain), 10, 400);
    const b = sliceStem(tagged, readWavLayout(tagged), 10, 400);
    expect(b).toEqual(a);
    expect(decodeFlac(b).channels.length).toBe(2);
  });

  it.each([16, 24])('keeps %i-bit depth', (bits) => {
    const src = buildWav({ samples: noiseBytes(64, bits / 8), bits });
    const layout = readWavLayout(src);
    expect(layout).toMatchObject({ bits, format: 1, channels: 1, frames: 64 });
    expect(decodeFlac(sliceStem(src, layout, 0, 64)).frames).toBe(64);
  });

  it.each([
    [{ rate: 44100 }, /sample rate 44100/],
    [{ bits: 8 }, /unsupported encoding \(format 1, 8-bit\)/],
    [{ channels: 3, bits: 16 }, /channel count 3/],
    [
      { bits: 32, format: 3 },
      /32-bit float is not supported: export float sources as 16- or 24-bit integer/,
    ],
  ])('refuses %o', (spec, message) => {
    const src = buildWav({ samples: new Uint8Array(48), ...spec });
    expect(() => readWavLayout(src)).toThrow(message);
  });

  it('refuses a range past the end', () => {
    const src = buildWav({ samples: noiseBytes(10, 3) });
    expect(() => sliceStem(src, readWavLayout(src), 5, 11)).toThrow(/past the source's 10 frames/);
  });
});

describe('cutStem', () => {
  const withTempo = (tempo: Manifest['tempo']): Manifest => ({ tempo }) as unknown as Manifest;
  const river = withTempo([{ bar: 0, bpm: 63, meter: [7, 8] }]);
  const changing = withTempo([
    { bar: 0, bpm: 90, meter: [4, 4] },
    { bar: 2, bpm: 120, meter: [6, 8] },
  ]);
  const mono = (frames: number) => buildWav({ samples: noiseBytes(frames, 3) });

  it.each([
    ['7/8 at 63 bpm', river, 1, 2],
    ['a tempo change inside the range', changing, 1, 2],
  ])('cuts the frames barFrame gives: %s', (_, manifest, startBar, bars) => {
    const [start, end] = [barFrame(manifest, startBar), barFrame(manifest, startBar + bars)];
    const wav = mono(end);
    expect(cutStem(wavSource(wav), manifest, startBar, bars)).toEqual(
      sliceStem(wav, readWavLayout(wav), start, end),
    );
  });

  it('places bars by the tempo map', () => {
    // 7/8 at 63 bpm: 160,000 frames a bar.
    expect(decodeFlac(cutStem(wavSource(mono(320000)), river, 1, 1)).frames).toBe(160000);
    // Bar 1 is 4/4 at 90 (128,000), bar 2 is 6/8 at 120 (72,000).
    expect(decodeFlac(cutStem(wavSource(mono(328000)), changing, 1, 2)).frames).toBe(200000);
  });

  it('refuses a source one frame too short, saying how many whole bars it has', () => {
    const source = wavSource(mono(barFrame(river, 3) - 1));
    let error: unknown;
    try {
      cutStem(source, river, 1, 2);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(SourceTooShortError);
    expect(error).toMatchObject({ startBar: 1, availableBars: 1, neededBars: 2 });
    expect((error as Error).message).toContain('1 whole bar(s) from bar 1, but 2 are needed');
  });

  it('says a source that ends before the start bar has none', () => {
    expect(() => cutStem(wavSource(mono(100)), river, 2, 1)).toThrow('0 whole bar(s) from bar 2');
  });

  it('quantizes float sources to 24 bits', () => {
    const m = withTempo([{ bar: 0, bpm: 240, meter: [1, 32] }]);
    const n = barFrame(m, 1);
    const x = Float32Array.from({ length: n }, (_, i) => ((i % 5) - 2) / 2);
    const stem = decodeFlac(cutStem(pcmSource([x]), m, 0, 1));
    expect(Array.from(stem.channels[0]!.slice(0, 5), (v) => v * 8388608)).toEqual([
      -8388607, -4194303, 0, 4194304, 8388607,
    ]);
    expect(() => pcmSource([x, x, x])).toThrow(/channel count 3/);
  });
});
