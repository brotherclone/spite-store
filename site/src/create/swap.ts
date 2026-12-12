import {
  SourceTooShortError,
  cutStem,
  pcmSource,
  wavSource,
  type Manifest,
  type StemSource,
} from '@spite-store/engine';

/** Swapping a clip's audio: cutting the new stem from a file. */

/** Files larger than this aren't read: decoding them would take too much memory. */
export const MAX_FILE_BYTES = 2 ** 30;
export const MAX_TAIL_BARS = 8;

export interface SwapInput {
  file: Uint8Array<ArrayBuffer>;
  manifest: Manifest;
  clip: string;
  startBar: number;
  tailBars: number;
}

export interface SwapDeps {
  /** Decodes a file to 48 kHz float channels with the browser's decoder; rejects if it can't. */
  decode: (file: Uint8Array<ArrayBuffer>) => Promise<Float32Array[]>;
  digest: (bytes: Uint8Array<ArrayBuffer>) => Promise<string>;
}

export type SwapResult =
  | {
      ok: true;
      stem: Uint8Array<ArrayBuffer>;
      hash: string;
      /** Whether the stem is the file's own samples, the same wherever it is cut. */
      exact: boolean;
    }
  | { ok: false; message: string };

const wholeNumber = (n: number, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= 0 && n <= max;

/**
 * The file as a source of samples: a WAV that `spite pack` accepts as it is, anything else
 * through the browser's decoder. Throws an Error that says why when it can't be one.
 */
async function open(
  file: Uint8Array<ArrayBuffer>,
  deps: SwapDeps,
): Promise<{ source: StemSource; exact: boolean }> {
  try {
    return { source: wavSource(file), exact: true };
  } catch {
    // Not a 48 kHz 16- or 24-bit WAV.
  }
  let channels: Float32Array[];
  try {
    channels = await deps.decode(file);
  } catch {
    throw new Error("this browser can't decode the file as audio");
  }
  if (channels.length !== 1 && channels.length !== 2) {
    throw new Error(`the file has ${channels.length} channels; a clip can have 1 or 2`);
  }
  return { source: pcmSource(channels), exact: false };
}

/**
 * Cuts a clip's new stem from a file: from the start of `startBar`, the clip's `lengthBars` and
 * `tailBars` more, with bars placed by the manifest's tempo map.
 */
export async function swapClip(input: SwapInput, deps: SwapDeps): Promise<SwapResult> {
  const { manifest, clip, startBar, tailBars } = input;
  if (!wholeNumber(startBar)) {
    return { ok: false, message: 'the start bar must be a whole number, 0 or more' };
  }
  if (!wholeNumber(tailBars, MAX_TAIL_BARS)) {
    return { ok: false, message: `the tail must be a whole number of bars, 0 to ${MAX_TAIL_BARS}` };
  }
  try {
    const { source, exact } = await open(input.file, deps);
    const bars = manifest.clips[clip]!.lengthBars + tailBars;
    const stem = new Uint8Array(cutStem(source, manifest, startBar, bars));
    return { ok: true, stem, exact, hash: `sha256:${await deps.digest(stem)}` };
  } catch (error) {
    if (error instanceof SourceTooShortError) {
      return {
        ok: false,
        message: `the file is too short: it has ${error.availableBars} whole bar(s) from bar ${error.startBar}, and ${error.neededBars} are needed`,
      };
    }
    return { ok: false, message: (error as Error).message };
  }
}
