# Tasks

## 1. Shared page shell

- [x] 1.1 Add `site/src/page-shell.ts` (head links, Marquee with navigation, `aria-current`) and move `renderTrackPage` onto it. Verify that the track-page, build and dev-serve tests pass with the navigation as the only markup change.
- [x] 1.2 Add the `transformIndexHtml` hook that fills a `<!-- nav -->` marker in `site/index.html` with the same navigation, and fails when the marker is missing. Verify with a build test that `dist/index.html` has the nav links, and a test that a missing marker fails.

## 2. Editorial checker and renderer (`site/editorial.ts`)

- [x] 2.1 Parse and check front matter (`title` required, `summary` optional, no other keys) and file names (note dates and slugs, page slugs, reserved slugs, duplicate slugs). Every problem names its file. Verify with unit tests for each failure in the `editorial` spec's scenarios.
- [x] 2.2 Render Markdown with markdown-it (`html: false`, links only for http, https, mailto and scheme-less URLs), with headings and prose mapped to the design-system classes. Verify with tests that raw `<script>` comes out as text and `javascript:` links are dropped.
- [x] 2.3 Render note pages, the notes index (newest first, empty state), static pages and essays (with the piece's tracks and a live link) through the page shell. Use fixed English date formatting. Verify with tests for URLs, ordering, titles ending `· Spite Store`, description meta and no `script`.
- [x] 2.4 Render `/notes/feed.xml` as Atom 1.0 (absolute links, URL ids, `updated` times, summaries), and refuse to build without an origin when there are notes. Verify that a test parses the feed as XML and checks every entry field, and that a no-origin test fails with the expected message.
- [x] 2.5 Add the prose styles (lists, blockquotes, inline code, links) to `site/public/styles/spite.css`. Verify the stylesheet tests (contrast, no motion, fallbacks) still pass.

## 3. Build and dev server

- [x] 3.1 Emit every editorial file from the `pieceFiles` plugin, failing the build with every problem listed. Update `build.test.ts`'s "emits nothing else from pieces/" for essays. Verify with a build test over temporary notes, pages and an essay.
- [x] 3.2 Serve editorial paths from `serveDev`. A problem answers 500 with the build's message, and the feed uses the request's origin. Verify with dev-serve tests for edit-shows-on-reload and for dev and build page bodies being identical.

## 4. Track page essay link

- [x] 4.1 Link a track page to its piece's essay by the essay's title when `essay.md` exists, and leave the link out otherwise. Verify with track-page and build tests for both scenarios.

## 5. First content

- [x] 5.1 Draft `notes/2026-12-01-the-river-is-out.md`, `pages/about.md` and `pieces/the-river-forgets-to-answer/essay.md` from facts in the repo. Verify that the user has approved each text before it's committed.

## 6. Integration

- [x] 6.1 Run the workspace's checks (`pnpm test`, `pnpm -r typecheck`, `pnpm lint`, `pnpm format:check`, `openspec validate editorial-pages --strict`). Verify they all pass.
- [x] 6.2 On the dev server, screenshot a note, the notes index, the essay, the About page and a track page, in light and dark and at 400px. Check the navigation on each, and check the feed in a feed validator, or by parsing it as Atom. Verify with the screenshots for review.

## Workflow follow-up

- Merge to `develop`, check the preview (feed Content-Type, pages render), then merge to `master` with the user's go-ahead.
- Archive the change and sync `editorial`, `site-style` and `track-page` into the main specs.
