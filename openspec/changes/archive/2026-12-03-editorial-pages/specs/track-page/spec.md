# Spec Delta

## ADDED Requirements

### Requirement: Link to the piece essay
When the track's piece has an essay (`pieces/<id>/essay.md`), the track page SHALL link to `/pieces/<piece-id>/` with the essay's title as the link text. A track page whose piece has no essay SHALL have no such link.

#### Scenario: Piece with an essay
- **WHEN** the River has an essay titled `How the river was built` and its track page is loaded
- **THEN** the page links `/pieces/the-river-forgets-to-answer/` with the text `How the river was built`

#### Scenario: Piece without an essay
- **WHEN** a piece has no `essay.md` and one of its track pages is loaded
- **THEN** the page has no link to `/pieces/<piece-id>/`
