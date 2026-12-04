# site-style Specification

## Purpose
Gives every page of the Spite Store site one visual system, the Spite Store design system, from one shared stylesheet and font kit, legible in both colour schemes.

## Requirements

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

### Requirement: Font kit with fallbacks
Every site page SHALL link the Adobe Fonts kit stylesheet `https://use.typekit.net/rvi4wpc.css`. Every font family the stylesheet uses SHALL end in a generic family, so a page whose kit fails to load still renders all its text.

#### Scenario: Kit linked
- **WHEN** the player page or a track page is loaded
- **THEN** its `head` links `https://use.typekit.net/rvi4wpc.css`

#### Scenario: Kit unavailable
- **WHEN** a track page is loaded with requests to `use.typekit.net` blocked
- **THEN** every element that has text is still visible, set in a fallback face

### Requirement: Both colour schemes
The stylesheet SHALL define every colour as a custom property, with a light set (Photocopy) by default and a dark set (Dead channel) under `prefers-color-scheme: dark`. The page background SHALL come from that set, and `color-scheme` SHALL follow it, so native controls (the audio element, inputs) match.

#### Scenario: Dark scheme
- **WHEN** a track page is rendered with `prefers-color-scheme: dark`
- **THEN** its computed background is the dark stage colour and its root `color-scheme` is `dark`

#### Scenario: Light scheme
- **WHEN** the same page is rendered with `prefers-color-scheme: light`
- **THEN** its computed background is the light stage colour and its root `color-scheme` is `light`

### Requirement: Contrast floor
In both colour schemes, every text colour the stylesheet pairs with a background SHALL have a contrast ratio of at least 4.5:1 against it. Text at 24px or more SHALL have at least 3:1, as SHALL rules, borders and focus rings that carry meaning.

#### Scenario: Body text in both schemes
- **WHEN** the body text and stage colours are read from the stylesheet for each scheme
- **THEN** each pair's contrast ratio is at least 4.5:1

#### Scenario: Lit ticket
- **WHEN** the lit download ticket's text and fill colours are read for each scheme
- **THEN** each pair's contrast ratio is at least 4.5:1

### Requirement: Reading text is never corrupted
Running text, captions, apparatus values and error messages SHALL be set in the clean (uncorrupted) faces and SHALL carry no glitch ornament (misregistration, slicing, decay). Ornament SHALL be limited to display text and structural elements.

#### Scenario: Track details stay clean
- **WHEN** a track page is rendered
- **THEN** the version, seed and length values and the credits have no `text-shadow`, `clip-path` or mask applied

### Requirement: No motion
The site's styling SHALL NOT animate: no CSS animations, and no transitions longer than a single state change.

#### Scenario: No animations
- **WHEN** `/styles/spite.css` is searched
- **THEN** it contains no `@keyframes` and no `animation` property

### Requirement: Player themed through its public API
The site SHALL style `<spite-player>` only through the player's documented custom properties and shadow parts, and SHALL NOT depend on the player's internal markup.

#### Scenario: Player takes the site's colours
- **WHEN** the player page is rendered in either colour scheme with a piece loaded
- **THEN** the player's clips are drawn in the signal colour, their labels in the on-signal colour, and the play button is styled as a ticket through `::part(play)`
