# Spec Delta

## ADDED Requirements

### Requirement: Themeable from the host page
`<spite-player>` SHALL read its colours and its structure-view label font from custom properties on the element: `--spite-accent`, `--spite-on-accent`, `--spite-ink`, `--spite-band`, `--spite-pending`, `--spite-skipped`, `--spite-error` and `--spite-lane-font`. It SHALL expose its controls as the documented shadow parts. When a property is unset, its default SHALL apply.

#### Scenario: Defaults unchanged
- **WHEN** a player with no custom properties set draws a clip
- **THEN** the clip fill is `#d6336c`, its label is `#fff`, and labels use `11px system-ui, sans-serif`

#### Scenario: Label colour on accent
- **WHEN** the host page sets `--spite-accent: #ff3d8b` and `--spite-on-accent: #111114`
- **THEN** clips are filled `#ff3d8b` and their labels are drawn in `#111114`

#### Scenario: Lane font
- **WHEN** the host page sets `--spite-lane-font: 12px monospace`
- **THEN** the structure view draws its section, slot and clip labels in `12px monospace`

#### Scenario: Parts styled from outside
- **WHEN** the host page styles `spite-player::part(play)` with a border
- **THEN** the play button shows that border

### Requirement: Redraw on colour scheme change
When the page's preferred colour scheme changes, `<spite-player>` SHALL redraw its structure view with the custom property values now in effect, whether or not it is playing.

#### Scenario: Scheme flips while paused
- **WHEN** a loaded, paused player's host page switches `prefers-color-scheme` from light to dark, and the page's `--spite-accent` differs between the two
- **THEN** the structure view is redrawn with the dark scheme's accent without pressing play
