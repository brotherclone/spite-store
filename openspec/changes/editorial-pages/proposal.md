# Proposal

## Why

Spite Store can play and sell pieces, but it has nowhere to say anything about them. There's no place to announce a release, explain how a piece works, or say what the store is. A store run out of spite needs a voice. Followers also need a way to hear about new releases without accounts, and a feed does that. The site now has a design system, so editorial pages can be built from its components from the start.

## What Changes

**Notes**
- Dated posts written in Markdown in the repo.
- Each is built to a static page at `/notes/<slug>/`, and an index at `/notes/` lists them newest first.

**Atom feed**
- `/notes/feed.xml` lists the notes with absolute links, so people can follow releases in a feed reader.

**Piece essays**
- An optional `pieces/<id>/essay.md` beside each piece, built to `/pieces/<id>/`.
- A piece's track pages link to its essay when it has one.

**Static pages**
- Undated pages, such as About, written in Markdown and built to `/<slug>/`.
- A slug that clashes with a path the site already uses (`notes`, `pieces`, `stems`, `styles`, `assets`) fails the build.

**Header navigation**
- Every page's header gains links to Notes and to the static pages, so the editorial pages can be found.

**One renderer for all editorial pages**
- The build and the dev server use the same code, as they already do for track pages.
- Pages are static, with no script, and use the shared stylesheet and font kit.
- Markdown can't inject raw HTML.
- Front matter is checked: a missing title, a bad date, an unknown key or a duplicate slug fails the build with the file and the reason.

**Out of scope**
- Images and other media in posts.
- Drafts, tags, categories, pagination, search and comments.
- A front page at `/`, which stays the player.
- Accounts, and a feed for anything but notes.
- Changing the design system.
- Editing content through a UI: content is files in the repo.

## Capabilities

### New Capabilities
- `editorial`: notes, the notes index, the Atom feed, piece essays and static pages. This covers how they are authored (Markdown with checked front matter), their URLs, how they are rendered and escaped, the site navigation that links them, and how they are served in development and built for production.

### Modified Capabilities
- `site-style`: the shared-stylesheet requirement names the player page and track pages explicitly. It changes to cover every editorial page as well.
- `track-page`: adds a link from a track page to its piece's essay when the piece has one.

## Impact

**Code**
- `site/vite.config.ts`: the build plugin emits editorial pages and the feed.
- `site/dev-serve.ts`: serves editorial pages in development.
- `site/src/`: a new editorial renderer, plus a shared page shell with the header and navigation, used by track pages and the player page.
- `site/src/track-page.ts`: adds the essay link.
- `site/index.html`: adds the navigation.

**Content**
- New `notes/` and `pages/` directories at the repo root, and optional `pieces/<id>/essay.md`.
- The first note and an About page are written as part of the change, so it ships with real content. The text is the user's to approve.

**Dependencies**
- One build-time Markdown library in `site` devDependencies. Nothing is shipped to the browser.

**Tests**
- New tests for rendering, escaping, front matter errors, URLs, the feed's validity and the dev/build parity.
- `build.test.ts`'s "emits nothing else from pieces/" gains essays.

**Deploy**
- `vercel.json` may need a Content-Type for `feed.xml` if Vercel doesn't infer `application/atom+xml`. That gets checked on a preview.
