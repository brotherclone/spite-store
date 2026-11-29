# Proposal

## Why

Vercel's edge cache stored a range request's 206 response under a proxied stem's plain URL and served it as the whole file to every later request, so downloads of The River's first track came back truncated and under the store's hash filename. The fix (`Vercel-CDN-Cache-Control: no-store` on `/stems/`, `Content-Disposition: attachment` on FLACs) and the checks that guard it are already shipped; the site-deployment spec doesn't yet say any of it.

## What Changes

- Record that a range request to `/stems/` never changes what a later request for the same URL gets, and that the build refuses a configuration that lets the edge cache store proxied stems.
- Record that a track's audio is served without a filename in `Content-Disposition`, so the track page's download name applies.
- Record the live check (`pnpm run check:live <origin>`), run after a deploy, that probes a deployment for both under throwaway `?probe=` URLs.

Out of scope: running the live check automatically after each deploy (it would need a workflow on Vercel's deployment status), changes to the track-pages capability, and any code change: the behavior and checks already exist.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `site-deployment`: adds requirements for range-safe stem serving, track audio disposition, and the live check after a deploy.

## Impact

Spec only. The implementing code is `vercel.json`, `scripts/deploy-check.mjs`, `scripts/live-check.mjs` and their tests in `site/test/`, already on `master`.
