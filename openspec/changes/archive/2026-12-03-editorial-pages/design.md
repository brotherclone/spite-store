# Design

## Context

Track pages are the precedent for this change.
- `site/release.ts` reads repo files, checks them, and renders HTML with `renderTrackPage`.
- The `pieceFiles` Vite plugin emits the results with `generateBundle`, and `serveDev` (`site/dev-serve.ts`) renders the same pages on each request in development. The build and the dev server share one code path.
- Track pages are static HTML with no script. They link `/styles/spite.css` and the font kit, and their header (Marquee) is written inline in `track-page.ts`.
- The player page is the Vite entry `site/index.html`, with its own copy of that header.

`VITE_SITE_ORIGIN` (`site/.env.production`) gives the production origin, which track pages already use for share metadata. See proposal.md for why this change is happening.

## Goals / Non-Goals

**Goals:**
- Editorial pages follow the track-page pattern exactly: files in the repo, one checker and renderer, emitted by the build and rendered live by the dev server.
- One shared page shell (head links plus Marquee with navigation) for every page, so navigation is defined once.
- Authoring stays plain: Markdown files, three front matter keys, and the date in the file name.

**Non-Goals:**
- A general static-site generator: no layouts, partials or theming per page.
- Rendering Markdown in the browser.
- Content outside the repo.

## Decisions

**1. Content lives beside `pieces/`.**
- Notes are `notes/<YYYY-MM-DD>-<slug>.md`, static pages are `pages/<slug>.md`, and essays are `pieces/<id>/essay.md`.
- `SPITE_NOTES_DIR` and `SPITE_PAGES_DIR` override the first two for tests, as `SPITE_PIECES_DIR` already does.
- The date goes in the file name, not the front matter. Files then sort by date in any listing, and there's one place to get it wrong instead of two.

**2. Markdown with markdown-it, `html: false`, and a custom `validateLink`.**
- markdown-it escapes raw HTML when `html` is off, so the "raw HTML is text" requirement comes from configuration, not a sanitizer.
- `validateLink` is replaced to allow only `http:`, `https:`, `mailto:` and scheme-less (site-relative or fragment) URLs. A rejected link renders as plain text.
- It's a devDependency of `site` and runs only at build and dev time.
- *Rejected: `marked`.* It passes raw HTML through by default, so a sanitizer would be needed as well.
- *Rejected: hand-rolled Markdown.* It's too easy to get escaping wrong.

**3. Front matter is a small strict format, not YAML.**
- A file must start with `---`, then `key: value` lines, then `---`.
- Values are single-line strings, with surrounding matching quotes stripped.
- Keys are `title` (required) and `summary` (optional), and anything else is an error.
- *Rejected: gray-matter or js-yaml.* Full YAML accepts types, anchors and multi-line forms that this format doesn't need, and each of those is a way to produce a confusing error.

**4. One checker and renderer: `site/editorial.ts`.**
- It's a Node-side module like `release.ts`. `editorialSite(dirs, origin)` reads notes, pages and essays and checks everything.
- It returns either `{ files: Map<path, string> }` (every page plus `notes/feed.xml`) or `{ problems: { file, message }[] }`.
- The `pieceFiles` plugin and `serveDev` both call it.
- The plugin fails the build with every problem.
- `serveDev` answers 500 with the same text for a path whose source has a problem, and still serves the other paths.
- Rendering the whole set per dev request is fine at this size. A note page needs the static pages' titles for its navigation anyway.

**5. A shared page shell: `site/src/page-shell.ts`.**
- `renderShell({ title, description, current, nav, body, headExtra })` writes the head (charset, viewport, title, description, the kit link, the stylesheet link, any extra links) and the Marquee with navigation.
- Track pages are refactored onto it, so their markup only changes in the header.
- The player page is a Vite HTML entry, so it gets the same navigation through a `transformIndexHtml` hook in the plugin. The hook replaces a `<!-- nav -->` marker in `index.html` with the rendered nav, in dev and in the build alike.
- Navigation order: Play (`/`), Notes (`/notes/`), then static pages by slug. `aria-current="page"` marks the current section.

**6. Dates are formatted without locale APIs.**
- A note's date shows as `1 December 2026` from a fixed English month table.
- The feed uses `YYYY-MM-DDT00:00:00Z`.
- `Intl` and `toLocaleDateString` are avoided, so output is identical on every machine. That keeps the build reproducible, though it isn't an engine determinism concern.

**7. The feed is Atom 1.0.**
- Each entry's `id` is the note's absolute URL. The origin is fixed in `.env.production`, so the ids are stable.
- The feed's `updated` is the newest note's date.
- In development, the feed uses the dev server's own origin, from the request's `Host`.
- A production build with notes and no origin fails, as the spec requires.
- Note pages and the index advertise the feed with `<link rel="alternate" type="application/atom+xml">`.

**8. Page layouts come from existing components.**
- **Note:** a rotting Placard (scene line is the date, title, summary as the lede), then the body in `ss-prose`, then a StageDirection linking back to `/notes/`.
- **Notes index:** a Placard and a Bill of notes (title, date in the meta line, summary as the tout-free second line).
- **Essay:** a Placard (essay title, piece title as the lede), the body, then a Bill of the piece's tracks from `release.json` and a lit Ticket "Hear it live" linking `/?piece=<id>`.
- **Static page:** a Placard and the body.
- Markdown headings map to `ss-section-title`. The only new CSS is for prose elements (lists, blockquotes, code) and lives in the shared stylesheet.

**9. Track pages link the essay.** `trackPages` reads the piece's `essay.md` front matter through the same checker. A broken essay fails the build there too. The link sits after the "Hear it play live" section.

**10. Determinism.** Nothing here touches the engine, seeds or traces.

## Risks / Trade-offs

- **The ordering of the shared shell refactor.** It touches track pages, whose tests just changed. Mitigation: refactor first, as its own task, with the track-page tests passing unchanged before any editorial work starts.
- **The `transformIndexHtml` marker could be lost** from `index.html` in an edit. Mitigation: the hook fails the build when the marker is missing.
- **Vercel's Content-Type for `.xml`** may be `application/xml` rather than `application/atom+xml`. Feed readers accept either. Check it on a preview, and add a header rule only if a reader objects.
- **Wording.** The first note and the About page are written in the user's voice. Mitigation: their text is drafted for approval and not merged until approved.

## Migration Plan

This ships on a feature branch: preview, then the user's go-ahead, then production. There are no URL changes to existing pages, so nothing needs redirecting. Rolling back is reverting the merge.
