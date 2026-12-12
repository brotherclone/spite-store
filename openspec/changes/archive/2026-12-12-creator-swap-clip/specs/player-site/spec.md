# Spec Delta

## ADDED Requirements

### Requirement: Fork link
Once the player page has resolved the piece and version it plays, it SHALL show a "Fork this piece" link to `/create/?fork=<piece>&version=<version>`, naming the version as the page URL names it: its label, its hash, or `working`. For an unfrozen piece, the link SHALL have no `version`. When the page shows an error, it SHALL show no fork link.

#### Scenario: Fork link names the version played
- **WHEN** the page is opened with `?piece=the-river-forgets-to-answer` and `v2` is the River's latest version
- **THEN** the page links "Fork this piece" to `/create/?fork=the-river-forgets-to-answer&version=v2`

#### Scenario: Unfrozen piece
- **WHEN** the page plays the placeholder in development, which has no `versions.json`
- **THEN** the fork link is `/create/?fork=placeholder`

#### Scenario: No link on error
- **WHEN** the page is opened with `version=v9` for a piece that has no `v9`
- **THEN** the page shows the error and no fork link
