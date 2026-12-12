# piece-creator Specification

## Purpose

Lets anyone make a piece in the browser, without a server or a sign-in, by forking an existing piece, swapping its clips' audio for their own, hearing the result and exporting it as a bundle the CLI can publish.

## Requirements

### Requirement: Creator page
The site SHALL have a creator page at `/create/`, in development and in the production build, in the site's shared page frame and stylesheet. It SHALL work from static files alone: it SHALL make no request other than fetching the site's own pieces, versions and stems, and SHALL NOT ask anyone to sign in.

#### Scenario: Page served
- **WHEN** the site is built
- **THEN** `site/dist/create/index.html` exists and links `/styles/spite.css`

#### Scenario: No other requests
- **WHEN** a piece is forked, a clip swapped, the draft previewed and exported, while network requests are recorded
- **THEN** every request is for a path under `/pieces/` or `/stems/` on the site's own origin, or for the site's own scripts, styles and fonts

### Requirement: Forking a piece
Opening `/create/?fork=<piece>&version=<reference>` SHALL resolve the version as the player page does and load that manifest, checking a frozen version's sha256 and id as the player page does. The creator SHALL then ask for the fork's id and title. The id SHALL match the manifest id format and differ from the parent's. The title SHALL NOT be empty.

#### Scenario: Fork a frozen version
- **WHEN** `/create/?fork=the-river-forgets-to-answer&version=v1` is opened and the id `river-remix` and title `River Remix` are given
- **THEN** a draft named `river-remix` is created from the bytes of version `v1`

#### Scenario: Unknown version
- **WHEN** `/create/?fork=the-river-forgets-to-answer&version=v9` is opened and the piece has no `v9`
- **THEN** the page shows an error naming the piece and `v9`, and creates no draft

#### Scenario: Bad id refused
- **WHEN** the id given is `River Remix`, or the parent's own id
- **THEN** the creator refuses it, saying what an id may contain or that it must differ from the parent's, and creates no draft

### Requirement: Fork contents
A fork's manifest SHALL be its parent's with `id` and `title` replaced by the fork's, `fallback` removed, and `engine` set to the running engine's trace and render formats. Every other field SHALL be unchanged.

#### Scenario: Fallback dropped and pin set
- **WHEN** a piece whose manifest declares a `fallback` is forked
- **THEN** the draft has no `fallback`, its `engine` equals the running engine's formats, and its `tempo`, `clips`, `sections` and `start` equal the parent's

### Requirement: Fork lineage
Each draft SHALL record what it was forked from: the parent's id, the sha256 of the exact parent manifest bytes that were forked, and the parent version's label when it has one.

#### Scenario: Lineage of a labelled version
- **WHEN** version `v1` of the River is forked
- **THEN** the draft's lineage names `the-river-forgets-to-answer`, the hash of `v1`'s manifest bytes, and the label `v1`

#### Scenario: Lineage of a working manifest
- **WHEN** an unfrozen piece is forked
- **THEN** the lineage names the piece and the sha256 of the manifest bytes that were loaded, with no label

### Requirement: Swapping a clip's audio
For any clip in a draft, the creator SHALL accept an audio file, a start bar (an integer, at least 0, default 0) and a tail (an integer number of bars, 0 to 8, default 1). The new stem SHALL be the file's frames from the start frame of the start bar for the clip's `lengthBars` plus the tail, with bar frames computed from the draft's tempo map as `spite pack` computes them.

#### Scenario: Clip hash replaced
- **WHEN** a clip's audio is swapped
- **THEN** only that clip's `hash` changes in the draft, to the sha256 of the new stem, and its `lengthBars`, `gain` and `excludes` are unchanged

#### Scenario: File too short
- **WHEN** the file ends before the end of the requested range
- **THEN** the creator refuses it, saying how many whole bars the file has from the start bar and how many are needed, and the draft is unchanged

### Requirement: Exact stems from 48 kHz WAV
A WAV file that `spite pack` accepts (48,000 Hz, 1 or 2 channels, 16- or 24-bit integer PCM) SHALL be cut and encoded without resampling or requantizing. Its stem SHALL be byte-identical to the stem `spite pack` writes for a pack entry with the same source, start bar and bar count.

#### Scenario: Same bytes as spite pack
- **WHEN** a 48 kHz 24-bit stereo WAV is swapped into the River's clip `cello-close-1` with start bar 5 and tail 1, and the same WAV is packed with `{ "startBar": 5, "bars": 5 }` for that clip
- **THEN** the two stems have the same sha256

### Requirement: Other audio files
Any other file the browser can decode SHALL be decoded at 48,000 Hz and quantized to 24-bit integer samples, keeping 1 or 2 channels. The creator SHALL warn that such a stem may differ between browsers. A file it cannot decode, or one with more than 2 channels, SHALL be refused, naming the problem.

#### Scenario: MP3 accepted with a warning
- **WHEN** an MP3 file is swapped into a clip
- **THEN** the clip gets a 48 kHz 24-bit stem and the creator shows the warning that the stem may differ between browsers

#### Scenario: Undecodable file refused
- **WHEN** a text file is given as audio
- **THEN** the creator says it can't decode the file and the draft is unchanged

### Requirement: Swapped stems change no decision
Swapping clips' audio SHALL change no decision the engine makes. For every seed and length, a draft's trace SHALL equal its parent's trace with each swapped clip's hash replaced by its new hash.

#### Scenario: Same choices, new sound
- **WHEN** a fork of the River has `cello-close-1` swapped, and both are realized with seed `ox-bow` for 64 bars
- **THEN** the two traces have the same events in the same order, differing only in `clipHash` where the parent has `cello-close-1`'s hash

### Requirement: Previewing a draft
The creator SHALL play the draft in `<spite-player>`, with a seed and bar count that can be changed and rerolled as on the player page. Swapped stems SHALL be played from the browser and the parent's stems fetched from the site.

#### Scenario: Preview plays the swapped stem
- **WHEN** a clip is swapped and the draft is previewed with a seed whose trace uses that clip
- **THEN** the player loads, enables play, and fetches no stem for the swapped clip's new hash from the network

### Requirement: Keeping drafts
The creator SHALL save each draft and its swapped stems in the browser whenever they change. Opening `/create/` without `fork` SHALL list the saved drafts to continue or delete. Without browser storage it SHALL still work for the visit and say that drafts won't be kept.

#### Scenario: Draft survives a reload
- **WHEN** a clip is swapped and the page is reloaded and `/create/` opened
- **THEN** the draft is listed, and continuing it shows the swapped clip and previews it without the file being given again

#### Scenario: Storage unavailable
- **WHEN** browser storage throws on every access
- **THEN** forking, swapping, previewing and exporting still work, and the page says drafts won't be kept

### Requirement: Exporting a bundle
The creator SHALL download the draft as `<id>.zip`, a bundle as defined by piece bundles. It SHALL fetch each stem the bundle needs that the browser doesn't hold and check its sha256. If any stem can't be fetched or fails its hash, it SHALL name each one by clip id and hash and download nothing.

#### Scenario: Bundle holds every stem
- **WHEN** a fork of the River with one clip swapped is exported
- **THEN** `river-remix.zip` holds the draft's manifest, its lineage and a stem for every clip, inherited and swapped

#### Scenario: Missing stem
- **WHEN** an inherited stem answers 404 during export
- **THEN** the creator names that clip and hash and downloads nothing

#### Scenario: Reproducible export
- **WHEN** the same draft is exported twice
- **THEN** the two bundles are byte-identical
