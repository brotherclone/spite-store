# Spec Delta

## MODIFIED Requirements

### Requirement: Shared stylesheet on every page
Every HTML page the site serves (the player page, every track page and every editorial page: notes, the notes index, piece essays and static pages) SHALL link the shared stylesheet at `/styles/spite.css`, and SHALL carry no other page-specific stylesheet that sets colours or font families. The build SHALL emit `/styles/spite.css`, and the development server SHALL serve it.

#### Scenario: Player page links the stylesheet
- **WHEN** the built player page `/` is loaded
- **THEN** its `head` has a `link rel="stylesheet"` to `/styles/spite.css`, and `/styles/spite.css` answers 200 with `text/css`

#### Scenario: Track page links the stylesheet
- **WHEN** a built track page is loaded
- **THEN** its `head` has a `link rel="stylesheet"` to `/styles/spite.css`

#### Scenario: Editorial page links the stylesheet
- **WHEN** a built note page, the notes index, a piece essay or a static page is loaded
- **THEN** its `head` has a `link rel="stylesheet"` to `/styles/spite.css` and links the font kit

#### Scenario: Served in development
- **WHEN** the dev server is running and `/styles/spite.css` is requested
- **THEN** it answers 200 with `text/css`
