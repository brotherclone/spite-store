# Proposal

## Why

Spite Store now has a design system: the "Spite Store" design-system artifact, with its riso/glitch tokens, its corruption ladder of Adobe Fonts faces, and its `ss-` CSS components. The site doesn't use any of it yet. The player page and the track pages each carry their own inline system-ui styles, and `<spite-player>` uses its plain defaults. Applying the system now, while the site has only two page types, is cheap. Editorial pages are next, and they should be built on the system rather than retrofitted onto it.

## What Changes

**Shared stylesheet**
- The site gains one stylesheet, served at a stable `/styles/spite.css`. It is a committed snapshot of the design system's tokens and `ss-` components.
- Its tokens follow `prefers-color-scheme`: Photocopy (light) and Dead channel (dark).
- Both the player page and every track page load it, along with the Adobe Fonts web kit `rvi4wpc`. That kit is allowed on spite-store.vercel.app and localhost only.

**Player page** (`site/index.html`)
- The header becomes the Marquee, and the piece title becomes a Placard.
- Error messages become a blood StageDirection.
- `<spite-player>` is themed from the page:
  - its `--spite-*` custom properties map to the system's tokens;
  - `::part()` rules make its buttons Tickets and its seed, bars and time read as Apparatus;
  - the lanes canvas is drawn pixel-crisp.

**Track pages** (`site/src/track-page.ts`)
- Each page is rebuilt from the system's components: Marquee, a rotting Placard, the Apparatus list for version, seed and length, a framed native `<audio>`, a lit Ticket for the download, a Placard for "Hear it play live", and credits.
- Pages stay static, with no `script` element.

**`<spite-player>` stays neutral**
- Its default look is unchanged.
- It gains two styling custom properties:
  - `--spite-on-accent`: the colour of clip labels drawn on accent fills. It replaces a hard-coded `#fff` and defaults to `#fff`.
  - `--spite-lane-font`: the lanes' label font. It defaults to `11px system-ui, sans-serif`.
- It redraws the lanes when the page's colour scheme changes.
- It documents its whole styling API.

**Out of scope**
- Editorial pages, listings and the Bill on a real index page.
- Any new page types.
- Changing the design system itself.
- Adding `*.vercel.app` to the font kit, so previews show the fallback faces.
- Replacing the native audio element.
- Restyling the CLI's audition page.
- Animation of any kind.

## Capabilities

### New Capabilities
- `site-style`: every site page loads the shared Spite Store stylesheet and the Adobe Fonts kit, renders in both colour schemes from the same tokens, meets the contrast floor, and themes `<spite-player>` only through its public styling API.

### Modified Capabilities
- `web-player`: adds a requirement that `<spite-player>` can be themed from the host page. It does this through documented custom properties, including the new `--spite-on-accent` and `--spite-lane-font`, and through shadow parts, and it redraws when the colour scheme changes. Its defaults don't change.

## Impact

**Code**
- `site/index.html` and `site/src/main.ts`: new markup and classes.
- `site/src/track-page.ts`: new markup. All the content its spec requires stays.
- `site/public/styles/spite.css`: new file.
- `packages/player/src/lanes.ts` and `element.ts`: the two new properties and the colour-scheme redraw.
- `packages/player/README.md`: documents the styling API.

**Tests**
- Site tests that match exact markup (`<h1>First Light</h1>` in `build.test.ts` and `dev-serve.test.ts`) need updating.
- New tests: every page links the stylesheet and the kit, track pages still have no script, and the player's new properties apply while its defaults stay unchanged.

**Config**
- `vercel.json` gets a cache rule for `/styles/` and a Content-Type check.

**Dependencies**
- Adobe Fonts kit `rvi4wpc`, an external stylesheet at `use.typekit.net`. Without it, pages fall back to system faces and still work.
