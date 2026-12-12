## MODIFIED Requirements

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
