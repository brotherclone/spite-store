# audio-rendering Specification

## Purpose

Turns a realized event trace into audio: a stereo sample stream built from content-addressed stems. Output is sample-identical for the same manifest, seed and stems on every runtime, so a shared seed means the same sound, not just the same trace.

## Requirements

### Requirement: Stem audio format
A stem SHALL be a FLAC file as accepted by the stem codec: 48,000 Hz, 1 or 2 channels, 16-bit or 24-bit integer samples. It SHALL be decoded by the engine's FLAC decoder. A mono stem SHALL be played identically on both output channels. A stem with any other sample rate, channel count or depth, or any file that is not FLAC, SHALL be rejected with an error naming the stem's hash and the unsupported property.

#### Scenario: Supported encodings decode
- **WHEN** the same waveform is supplied as 16-bit and 24-bit stereo FLAC files at 48 kHz
- **THEN** each decodes and renders without error

#### Scenario: Mono is upmixed
- **WHEN** a clip's stem is a mono FLAC file
- **THEN** the rendered left and right channels are identical for that clip's contribution

#### Scenario: Wrong sample rate rejected
- **WHEN** a stem is a 44,100 Hz FLAC file
- **THEN** rendering fails with an error naming that stem's hash and its sample rate

#### Scenario: WAV stem rejected
- **WHEN** the file supplied for a stem is a RIFF/WAVE file
- **THEN** rendering fails with an error naming that stem's hash and saying it is not FLAC

#### Scenario: Same render as WAV stems
- **WHEN** the placeholder piece is rendered for seeds `0`, `42` and `"spite-store"` from its FLAC stems
- **THEN** each render hashes to the value already recorded in its golden audio snapshot, unchanged by this change

### Requirement: Stem identity
Stems are identified by the sha256 of the file's bytes, and a stem whose bytes do not hash to the requested value SHALL be rejected.

#### Scenario: Hash mismatch rejected
- **WHEN** the file supplied for hash `H` does not hash to `H`
- **THEN** rendering fails with an error naming `H`

### Requirement: Bar timing
Output SHALL be 48,000 Hz stereo. A bar governed by tempo entry `{ bar: s, bpm, meter: [beats, unit] }` (the last entry at or before that bar) lasts `beats × (4 / unit) × 60 / bpm` seconds, which is `N / bpm` frames with `N = beats × (4 / unit) × 60 × 48000`. Each event SHALL start at the start frame of its bar.

#### Scenario: Constant tempo
- **WHEN** a manifest has a single tempo entry of 120 bpm in 4/4
- **THEN** bar `b` starts at frame `96000 × b`

### Requirement: Bar start frames
The start frame of bar `b` SHALL be `F(s) + round((b − s) × N / bpm)`, where `F(s)` is the start frame of bar `s` computed the same way from the previous entry, `F(0) = 0`, and rounding sends exact halves up. Rounding happens once per bar relative to the start of its tempo entry, so errors never accumulate across bars.

#### Scenario: Meter and tempo changes
- **WHEN** a manifest has `{ bar: 0, bpm: 90, meter: [4, 4] }` and `{ bar: 2, bpm: 120, meter: [6, 8] }`
- **THEN** bar 2 starts at frame 256000 and bar 3 starts at frame 328000

#### Scenario: No drift over long pieces
- **WHEN** a manifest at 97 bpm in 4/4 is rendered for 1,000 bars
- **THEN** each bar's start frame equals `round(b × 11520000 / 97)` exactly, with no accumulated rounding error

### Requirement: Mixing
Each event SHALL contribute its stem's samples, starting at its start frame, multiplied by the event's `gain`. Overlapping contributions SHALL be summed. Silence SHALL be rendered wherever no clip sounds.

#### Scenario: Gain applied
- **WHEN** a single event with gain 0.5 plays a stem whose samples are all 0.5
- **THEN** the rendered samples for that event's body are 0.25

#### Scenario: Silence between events
- **WHEN** a trace has events only at bars 0 and 4, and each clip has no tail and lasts one bar
- **THEN** every sample in bars 1 to 3 is 0

### Requirement: Tails and choke
A clip's body SHALL be the first `lengthBars` bars of its stem, measured from its start frame. Audio in the stem beyond the body is the clip's tail. A clip SHALL keep sounding, tail included, until either its stem ends or the same slot id starts its next event. In that case it SHALL be faded out linearly to silence over the 480 frames (10 ms) starting at the new event's start frame.

#### Scenario: Tail rings until the slot's next clip
- **WHEN** slot `drums` plays a 1-bar clip whose stem lasts 3 bars at bar 0, and its next event is at bar 2
- **THEN** the first clip is heard at full gain through the end of bar 1 and is silent from 480 frames after bar 2's start frame

### Requirement: Choke scope
Choke SHALL apply by slot id across section boundaries, and SHALL NOT apply between different slot ids. Exclusions SHALL constrain only clip bodies, so the tail of a clip may overlap a clip it excludes.

#### Scenario: Different slots do not choke each other
- **WHEN** slot `a` plays a clip with a long tail and slot `b` starts a clip while that tail is still ringing
- **THEN** slot `a`'s tail continues unchanged

#### Scenario: Tails cross section boundaries
- **WHEN** a clip's tail extends past the end of its section visit and the next section has no event in that slot id
- **THEN** the tail rings into the next section until its stem ends

### Requirement: Piece ending
A render SHALL cover every bar the realization produced, so its length is at least the start frame of the bar after the last realized bar. It SHALL then continue until every sounding clip's stem has ended, and SHALL stop there. Silence SHALL NOT be trimmed or added beyond those bounds.

#### Scenario: Tails ring out after the end
- **WHEN** a piece ends after bar 7 and the last clip's tail extends 1.5 bars past the start of bar 8
- **THEN** the render's length is the start frame of bar 8 plus 1.5 bars of frames, and the tail is not faded

#### Scenario: Silent ending kept
- **WHEN** a piece's last bars have no sounding clips
- **THEN** the render still lasts until the start frame of the bar after the last realized bar

### Requirement: Output encoding
Rendered audio SHALL be encodable as a 16-bit stereo 48 kHz PCM WAV file. Each sample SHALL be clipped to [-1, 1], multiplied by 32767, and rounded to the nearest integer with exact halves going up. No dither SHALL be applied.

#### Scenario: Clipping
- **WHEN** overlapping clips sum to sample values of 1.7 and -2.0
- **THEN** the encoded samples are 32767 and -32767

#### Scenario: Valid WAV
- **WHEN** a render is encoded and the file is decoded by an independent WAV reader
- **THEN** it reads as 2 channels, 48,000 Hz, 16-bit, with the expected frame count

### Requirement: Sample-identical rendering
Rendering the same manifest, seed, duration and stems SHALL produce identical samples every time, on every supported runtime, with no ambient randomness, time or locale. Rendering in blocks of any size, including with the render state passed through a JSON round trip between blocks, SHALL produce exactly the same samples as rendering in one pass.

#### Scenario: Repeated renders
- **WHEN** the placeholder piece is rendered 10 times with seed `"spite"` for 16 bars
- **THEN** all 10 encoded WAV files have the same sha256

#### Scenario: Block size is irrelevant
- **WHEN** the placeholder piece is rendered with seed `42` for 16 bars in blocks of 128 frames, in blocks of 1,000 frames with a JSON round trip of the state between blocks, and in one pass
- **THEN** all three produce identical samples

#### Scenario: Runs without a DOM
- **WHEN** the built engine renders the placeholder piece in a JavaScript context that provides only standard ECMAScript globals
- **THEN** the samples hash to the same value as in Node

### Requirement: Golden audio snapshots
The repository SHALL hold golden audio hashes in `fixtures/golden/` for the placeholder piece rendered for 16 bars with seeds `0`, `42` and `"spite-store"`. Each snapshot SHALL record the seed, duration, frame count, the sha256 of the encoded WAV, and the sha256 of each bar's encoded samples. A changed render SHALL fail the test suite until the snapshot is regenerated on purpose, and the failure SHALL name the seed and the first bar whose samples differ.

#### Scenario: Snapshots match
- **WHEN** the test suite runs with freshly generated placeholder stems
- **THEN** each of the three renders hashes to the value recorded in its golden snapshot

#### Scenario: Drift detected
- **WHEN** a renderer change alters any sample for one of the golden seeds
- **THEN** the golden audio test fails and names the seed and the first bar whose samples differ

### Requirement: Float32 rendering
A float32 rendering of a performance SHALL be the renderer's stereo samples with each sample rounded to the nearest float32 (as when written into a `Float32Array`).

#### Scenario: Float32 rounding is applied per sample
- **WHEN** a renderer sample is `0.1` (not representable in float32)
- **THEN** the float32 rendering holds `Math.fround(0.1)` at that position

### Requirement: Float32 output snapshots
The repository SHALL hold float32 golden snapshots in `fixtures/golden/placeholder.float32.<seed>.json` for the placeholder piece rendered for 16 bars with seeds `0`, `42` and `"spite-store"`. Each snapshot SHALL record the seed, duration, frame count and the sha256 of the samples interleaved left/right as little-endian float32. The test suite SHALL recompute these in Node and fail on any difference until the snapshots are regenerated on purpose.

#### Scenario: Node matches the float32 snapshots
- **WHEN** the test suite runs
- **THEN** each of the three float32 renderings computed in Node hashes to the value in its snapshot

### Requirement: Planning with missing stems
The engine SHALL make a render plan from a trace when only some of its stems are present. A voice whose stem is missing SHALL be marked pending. The plan SHALL report its exact horizon: the start frame of the first pending voice, or the full length when none is pending. Every frame before the horizon SHALL render identically to the full plan. With every stem present, the plan SHALL equal the full plan exactly.

#### Scenario: Complete stems give the full plan
- **WHEN** the placeholder piece is planned for seed `42` and 16 bars with every stem present, through the partial planner and through the full planner
- **THEN** both plans are deep-equal, and their renders hash to `fixtures/golden/placeholder.audio.42.json`

#### Scenario: Frames before the horizon are exact
- **WHEN** the placeholder piece is planned for seed `42` and 16 bars with only the stems first used at bar 0 present, and rendered from frame 0 up to the reported horizon
- **THEN** the horizon is the start frame of the first event whose stem is not present, and every rendered frame equals the same frame of the render made with every stem present

#### Scenario: Nothing present
- **WHEN** a trace whose first event is at bar 0 is planned with no stems present
- **THEN** every voice is pending and the horizon is frame 0

#### Scenario: Length while stems are missing
- **WHEN** a plan has pending voices
- **THEN** its length is at least the start frame of the bar after the last realized bar, and it reports that the length is not final

### Requirement: Pan law
An event with `pan` p SHALL scale its left channel by `1 − p` when p > 0 and by 1 otherwise, and its right channel by `1 + p` when p < 0 and by 1 otherwise, on top of its `gain`. A mono stem feeds both channels. A stereo stem's left and right channels are scaled separately. An event with no `pan` or with `pan` 0 SHALL render exactly as before this change, so `RENDER_FORMAT` is unchanged.

#### Scenario: Mono stem panned left
- **WHEN** a single event with gain 1 and `pan` −0.5 plays a mono stem whose samples are all 0.5
- **THEN** the rendered left samples for that event's body are 0.5 and the right samples are 0.25

#### Scenario: Stereo stem panned hard right
- **WHEN** a single event with gain 0.5 and `pan` 1 plays a stereo stem whose left samples are all 0.4 and right samples all 0.8
- **THEN** the rendered left samples for that event's body are 0 and the right samples are 0.4

#### Scenario: Centre and absent pan render the same samples
- **WHEN** the placeholder piece is rendered for 16 bars with seed `42` as committed, and again with `"pan": 0` added to every slot
- **THEN** both WAVs have the sha256 in the placeholder's golden audio snapshot for seed `42`, and both float32 renderings match its float32 snapshot

#### Scenario: Golden audio unchanged
- **WHEN** the test suite runs after this change
- **THEN** every golden audio and float32 snapshot passes without being regenerated

#### Scenario: Panned render is the same everywhere
- **WHEN** a version of the placeholder piece with fixed and drawn pans on its slots is rendered for 16 bars with seed `42` in Node, in a context with only standard ECMAScript globals, and in Chromium, Firefox and WebKit
- **THEN** the sha256 of the float32 samples is the same in all five
