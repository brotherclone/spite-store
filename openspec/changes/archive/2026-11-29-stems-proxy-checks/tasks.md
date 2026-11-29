# Tasks

## 1. Behavior (already shipped)

- [x] 1.1 Serve track FLACs under `/stems/` with `Content-Disposition: attachment` (`vercel.json`)
- [x] 1.2 Keep Vercel's edge cache from storing `/stems/` responses with `Vercel-CDN-Cache-Control: no-store` (`vercel.json`), and clear the poisoned production cache
- [x] 1.3 Verify in production: plain after range returns the whole file, range after plain returns the right bytes, and Chromium, Firefox and WebKit save `<piece>--<track>.flac` with the recorded hash

## 2. Checks (already shipped)

- [x] 2.1 Fail the hosted build when `vercel.json` lets the edge cache store `/stems/` responses (`scripts/deploy-check.mjs`), with a test
- [x] 2.2 Add `scripts/live-check.mjs` and `pnpm run check:live`, with tests for a healthy proxy, a poisoned cache, a track served with a filename, a missing file and a missing origin
- [x] 2.3 Document the live check in `pieces/README.md`, and run it against production

## Workflow follow-up

- Archive the change and sync `site-deployment`.
