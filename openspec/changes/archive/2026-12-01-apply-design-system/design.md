# Design

## Context

The site has two page types, both styled inline.

- **Player page (`site/index.html`).** A Vite entry with a `<style>` block, an `h1` that `main.ts` retitles, a tagline, a `#error` alert, and `<spite-player>`.
- **Track pages.** These are rendered to static HTML by `renderTrackPage` (`site/src/track-page.ts`). That one function serves both the build (emitted by the `pieceFiles` plugin) and the dev server (`dev-serve.ts`). The `track-page` spec requires one native `<audio controls>` and no `script` element.

`<spite-player>` renders into a shadow root with its own `<style>`.
- It already exposes shadow parts and the custom properties `--spite-accent`, `--spite-ink`, `--spite-band`, `--spite-pending`, `--spite-skipped` and `--spite-error`.
- Its structure view is a canvas (`lanes.ts`) that reads those properties with `getComputedStyle` on every draw. The label font (`11px system-ui`) and the label colour on accent fills (`#fff`) are hard-coded.

The design system lives in the "Spite Store" design-system artifact. It provides tokens with `light`/`dark` themes switched by `[data-theme]`, `ss-` components in plain CSS, and a seeded pixel-decay pattern as an SVG data URI. Its fonts come from the Adobe Fonts kit `rvi4wpc`. See proposal.md for why this change is happening.

## Goals / Non-Goals

**Goals:**
- One stylesheet, one font kit and one set of tokens for every page, switching scheme with the operating system.
- Restyle the pages without moving any information the `track-page` and `player-site` specs require. The content stays, and only markup and classes change.
- Theme the player entirely from outside it. The package gains only what can't be reached from outside.

**Non-Goals:**
- A theme toggle on the site (the operating-system preference only).
- Syncing the stylesheet automatically from the artifact.
- Snapping the lanes canvas to a 2px drawing grid inside the player.

## Decisions

**1. The stylesheet is a static file at a stable path: `site/public/styles/spite.css`.**
- Vite copies `public/` verbatim, so the build emits it at `/styles/spite.css`, and the Vite dev server serves it at the same path. That covers the dev track pages too, which `dev-serve.ts` renders inside the same server.
- Track pages are plain strings emitted by a plugin, so they can't use a Vite-hashed asset URL without threading the bundle's file names into `generateBundle`. A stable path keeps `renderTrackPage` a pure function.
- *Rejected: inlining the CSS into every track page.* It's simpler to render, but every page would grow by about 25 KB and nothing could be cached across pages.
- *Rejected: importing the CSS through Vite only on the player page.* That leaves two copies of the rules to drift apart.

**2. Caching for `/styles/`: `public, max-age=300, must-revalidate`.** This is the same rule `/pieces/` uses. The path is stable, so it must not be cached as immutable. Five minutes of staleness after a deploy is acceptable. The deploy check gains a test that the rule exists.

**3. Tokens switch on `prefers-color-scheme`, not `[data-theme]`.**
- The snapshot rewrites the design system's theme block into a bare `:root` (Photocopy) plus `@media (prefers-color-scheme: dark) { :root { … } }` (Dead channel), each setting `color-scheme`.
- Component rules are copied unchanged, since they only reference tokens.
- The snapshot's header comment names the design-system artifact and the version it was taken from. Re-syncing means taking a new snapshot by hand.

**4. The font kit is linked with `<link rel="stylesheet">` and never its JavaScript embed.** The track-page spec forbids scripts, and one kind of embed everywhere is simpler. Each family stack lists the kit's CSS name, then the face's name, then a generic fallback. Previews aren't on the kit's domain list, so they show the fallbacks. That's accepted (see proposal, out of scope).

**5. The player gains exactly two properties and one listener.**
- `--spite-on-accent` (default `#fff`) replaces the hard-coded label colour.
- `--spite-lane-font` (default `11px system-ui, sans-serif`) replaces the hard-coded font.
- A `matchMedia('(prefers-color-scheme: dark)')` change listener calls the existing `draw()`, so a paused player picks up the new colours. It's added when the element connects and removed when it disconnects.
- *Rejected: a `theme` attribute, or a stylesheet the player ships.* Either one makes the package carry Spite's look.

**6. The pixel look of the lanes comes from the site, through the existing API.**
- The site sets `--spite-lane-font` to the mono face and maps the colours to the signal, on-signal, rig and ink tokens.
- It sets `image-rendering: pixelated` on `::part(lanes)`.
- Real 2px grid snapping would need drawing changes inside the player that no other embedder wants, so it's deferred (Non-Goals).

**7. Player controls are styled through `::part()` only.**
- `play`, `reroll` and `copy` become Tickets. `play` is the page's one lit Ticket.
- `seed`, `bars` and `time` read as Apparatus readouts.
- `scrub` gets `accent-color: var(--signal)`.
- `status` uses the direction style, and its `.error` state uses blood.
- `::part()` can't reach inside a part, so each rule restates the component's declarations rather than reusing its `ss-` class. The duplication is limited to these selectors.

**8. Track page markup maps one-to-one onto components.**
- The page order is: Marquee, then a rotting Placard (track title as the scene's title, piece title as the lede), then Apparatus (`dl` of version, seed and length), then the framed `<audio>`, then a lit Ticket download with a `FLAC 24/48` stub and the "24-bit, 48 kHz FLAC" text kept, then a Placard "Hear it play live" with its link, then credits as a Bill-style list.
- Every value still goes through `escapeHtml`.
- Tests that match exact `<h1>…</h1>` strings change to match the title text inside the placard's `h1`.

**9. Determinism.** Nothing here touches the engine, the realisation path, seeds or the event trace.
- The canvas changes affect only drawing colours and fonts.
- The decay ornament's pattern is fixed data generated once from the string `spite-store`. It isn't computed at runtime and uses no seeded code path.
- The player's golden and determinism tests must pass unchanged.

## Risks / Trade-offs

- **The kit's CSS blocks rendering, or `use.typekit.net` is down.** Mitigation: every stack ends in a generic family. The link sits in `head`, and its blocking cost is one small stylesheet.
- **Contrast regresses when the snapshot is edited.** Mitigation: a site test parses the token values from `spite.css` and asserts the pairs that the `site-style` contrast requirement names, in both schemes.
- **`::part()` rules drift from the design system's `ss-` rules.** Mitigation: both live in the same file, next to each other, with a comment naming the component each one mirrors.
- **Native `<audio>` styling differs between browsers.** Mitigation: the design only frames it and sets `color-scheme`. Its internals aren't styled.
- **Track pages change shape for anything scraping them.** That's accepted: the URLs, share metadata and download link are unchanged.

## Migration Plan

This ships as one change on a feature branch. Check it on a preview (with fallback faces), then merge to production. Rolling back is reverting the merge. There's no data or URL change, so nothing to migrate.
