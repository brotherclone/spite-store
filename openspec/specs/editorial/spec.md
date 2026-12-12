# editorial Specification

## Purpose
Gives Spite Store a voice: dated notes with a feed, an essay per piece and a few static pages, written as Markdown in the repo and served as static pages in the site's design.

## Requirements

### Requirement: Notes from Markdown files
Each file `notes/<YYYY-MM-DD>-<slug>.md` SHALL become a note page at `/notes/<slug>/`, dated by its file name. A slug SHALL match `[a-z0-9][a-z0-9-]{0,63}`. Two notes with the same slug SHALL fail the build, naming both files.

#### Scenario: Note page
- **WHEN** `notes/2026-12-01-the-river-is-out.md` exists with title `The River is out`
- **THEN** the site serves `/notes/the-river-is-out/`, showing that title and the date 1 December 2026

#### Scenario: Duplicate slug
- **WHEN** `notes/2026-12-01-hello.md` and `notes/2026-12-05-hello.md` both exist
- **THEN** the build fails, and its message names both files and the slug `hello`

### Requirement: Front matter checked
Every editorial Markdown file SHALL start with a front matter block holding `title` (required, non-empty) and, optionally, `summary`. No other key SHALL be allowed. A file that breaks these rules SHALL fail the build, naming the file and the problem.

#### Scenario: Missing title
- **WHEN** a note's front matter has no `title`
- **THEN** the build fails, naming the file and saying `title` is required

#### Scenario: Unknown key
- **WHEN** a page's front matter has `author: someone`
- **THEN** the build fails, naming the file and the key `author`

#### Scenario: Bad date in a file name
- **WHEN** `notes/2026-13-40-oops.md` exists
- **THEN** the build fails, naming the file and saying its date is invalid

### Requirement: Markdown rendered safely
Editorial Markdown SHALL be rendered to HTML with raw HTML in the source shown as text, never as markup. Links SHALL be kept only for `http:`, `https:`, `mailto:` and site-relative URLs. All front matter values SHALL be HTML-escaped.

#### Scenario: Raw HTML is text
- **WHEN** a note's body contains `<script>alert(1)</script>`
- **THEN** its page shows that literal text and contains no `script` element

#### Scenario: Unsafe link dropped
- **WHEN** a note links `[x](javascript:alert(1))`
- **THEN** its page has no link whose `href` starts with `javascript:`

### Requirement: Notes index
`/notes/` SHALL list every note newest first, by date and then by slug. Each entry SHALL show its title, its date and its summary when it has one, and SHALL link to the note's page.

#### Scenario: Order
- **WHEN** notes dated 2026-11-30 and 2026-12-01 exist
- **THEN** `/notes/` lists the 2026-12-01 note first

#### Scenario: No notes
- **WHEN** `notes/` has no Markdown files
- **THEN** `/notes/` says there are no notes yet

### Requirement: Atom feed of notes
`/notes/feed.xml` SHALL be a valid Atom 1.0 feed of every note, newest first. Each entry SHALL have the note's title, its absolute URL from the site's origin, a stable id, an `updated` time from its date, and its summary when present. A production build without a site origin SHALL fail rather than emit relative feed links.

#### Scenario: Feed entries
- **WHEN** the site is built with origin `https://example.test` and one note `the-river-is-out` dated 2026-12-01
- **THEN** `/notes/feed.xml` parses as Atom, and its one entry links `https://example.test/notes/the-river-is-out/` with `updated` `2026-12-01T00:00:00Z`

#### Scenario: No origin
- **WHEN** the site is built for production with no site origin and at least one note
- **THEN** the build fails, saying the feed needs the site origin

### Requirement: Piece essays
A piece with `pieces/<id>/essay.md` SHALL have an essay page at `/pieces/<id>/`, titled from its front matter and naming the piece's title from its working manifest. A piece without one SHALL have no page there.

#### Scenario: Essay page
- **WHEN** `pieces/the-river-forgets-to-answer/essay.md` exists with title `How the river was built`
- **THEN** `/pieces/the-river-forgets-to-answer/` shows `How the river was built` and `The River Forgets to Answer`

#### Scenario: No essay
- **WHEN** a piece has no `essay.md`
- **THEN** the build emits nothing at `pieces/<id>/index.html`

### Requirement: Static pages
Each file `pages/<slug>.md` SHALL become a page at `/<slug>/`. A slug that is `notes`, `pieces`, `stems`, `styles`, `assets` or `create`, or that doesn't match `[a-z0-9][a-z0-9-]{0,63}`, SHALL fail the build, naming the file.

#### Scenario: About page
- **WHEN** `pages/about.md` exists with title `About`
- **THEN** the site serves `/about/` showing `About`

#### Scenario: Reserved slug
- **WHEN** `pages/stems.md` exists
- **THEN** the build fails, naming the file and saying `stems` is reserved

#### Scenario: Creator's slug
- **WHEN** `pages/create.md` exists
- **THEN** the build fails, naming the file and saying `create` is reserved

### Requirement: Site navigation
Every page the site serves SHALL have a header linking the player page `/`, the notes index `/notes/` and every static page by its title, in slug order. The link for the current section SHALL carry `aria-current="page"`.

#### Scenario: Links everywhere
- **WHEN** `pages/about.md` exists and the player page, a track page and a note page are loaded
- **THEN** each one's header links `/`, `/notes/` and `/about/`

#### Scenario: Current section
- **WHEN** a note page is loaded
- **THEN** its header's `/notes/` link has `aria-current="page"`

### Requirement: Editorial pages are static
Every editorial page SHALL work without scripts and contain no `script` element. Each SHALL have a `<title>` ending `· Spite Store`, and a `description` meta from its summary when it has one.

#### Scenario: No script
- **WHEN** any note, essay, static page or the notes index is loaded
- **THEN** it contains no `script` element and its title ends with `· Spite Store`

### Requirement: Editorial pages in development
In development, the dev server SHALL serve every editorial page and the feed at their production URLs. It SHALL build them from the current files on each request, with the same code as the build, so an edit shows on the next reload. A file with an error SHALL answer 500 with the same message the build gives.

#### Scenario: Edit shows on reload
- **WHEN** the dev server is running and a note's title is edited
- **THEN** the next request for that note's page shows the new title

#### Scenario: Same page in both
- **WHEN** a note page is fetched from the dev server and read from a production build of the same files
- **THEN** the two bodies are identical
