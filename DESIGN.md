---
name: Microsoft Decision Lab
description: A calm Fluent 2 workbench where every answer is a measured probability on one shared rail.
colors:
  brand-blue: '#0f6cbd'
  brand-blue-hover: '#115ea3'
  brand-blue-pressed: '#0c3b5e'
  on-brand: '#ffffff'
  ground: '#fafafa'
  surface: '#ffffff'
  well: '#f5f5f5'
  track: '#ebebeb'
  hairline: '#e0e0e0'
  stroke: '#d1d1d1'
  ink: '#242424'
  ink-secondary: '#424242'
  ink-tertiary: '#616161'
  ink-quiet: '#707070'
  focus-ring: '#000000'
  positive-fill: '#9fd89f'
  positive-edge: '#107c10'
  positive-icon: '#0e700e'
  caution-fill: '#f9e2ae'
  caution-edge: '#eaa300'
  caution-icon: '#d39300'
  danger-fill: '#f1bbbc'
  danger-edge: '#d13438'
  danger-icon: '#bc2f32'
typography:
  headline:
    fontFamily: "'Segoe UI', 'Segoe UI Web (West European)', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
  section:
    fontFamily: "'Segoe UI', 'Segoe UI Web (West European)', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
  title:
    fontFamily: "'Segoe UI', 'Segoe UI Web (West European)', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
  measure:
    fontFamily: "'Segoe UI', 'Segoe UI Web (West European)', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    fontFeature: '"tnum"'
  body:
    fontFamily: "'Segoe UI', 'Segoe UI Web (West European)', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
  body-strong:
    fontFamily: "'Segoe UI', 'Segoe UI Web (West European)', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
  label:
    fontFamily: "'Segoe UI', 'Segoe UI Web (West European)', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
  code:
    fontFamily: "Consolas, 'Courier New', Courier, monospace"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
rounded:
  sm: 2px
  md: 4px
  circular: 10000px
spacing:
  xxs: 2px
  xs: 4px
  s: 8px
  m: 12px
  l: 16px
  xl: 20px
  xxl: 24px
components:
  app-bar:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink}'
    height: 48px
    padding: 4px 16px
  nav-pane:
    backgroundColor: '{colors.ground}'
    textColor: '{colors.ink}'
    typography: '{typography.body}'
    width: 232px
  nav-item-hover:
    backgroundColor: '{colors.well}'
  nav-item-selected:
    backgroundColor: '{colors.track}'
  page:
    width: 1160px
    padding: 24px
  button-primary:
    backgroundColor: '{colors.brand-blue}'
    textColor: '{colors.on-brand}'
    typography: '{typography.body-strong}'
    rounded: '{rounded.md}'
    padding: 5px 12px
  button-primary-hover:
    backgroundColor: '{colors.brand-blue-hover}'
  button-primary-pressed:
    backgroundColor: '{colors.brand-blue-pressed}'
  button-subtle:
    textColor: '{colors.ink-secondary}'
    typography: '{typography.body-strong}'
    rounded: '{rounded.md}'
    padding: 5px 12px
  button-subtle-hover:
    backgroundColor: '{colors.well}'
  segmented-group:
    backgroundColor: '{colors.well}'
    rounded: '{rounded.md}'
    padding: 2px
  segmented-option:
    textColor: '{colors.ink-secondary}'
    typography: '{typography.body}'
    rounded: '{rounded.sm}'
    height: 28px
    padding: 0 12px
  segmented-option-selected:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink}'
    typography: '{typography.body-strong}'
  rail-track:
    backgroundColor: '{colors.track}'
    rounded: '{rounded.circular}'
    height: 12px
  rail-fill:
    backgroundColor: '{colors.brand-blue}'
  rail-threshold:
    backgroundColor: '{colors.ink}'
    width: 2px
  choice-bar-track:
    backgroundColor: '{colors.track}'
    rounded: '{rounded.sm}'
    height: 12px
  choice-bar-pick:
    backgroundColor: '{colors.brand-blue}'
  choice-bar-other:
    backgroundColor: '{colors.ink-quiet}'
---

# Design System: Microsoft Decision Lab

## Overview

**Creative North Star: "The Calibrated Bench"**

Microsoft Decision Lab is a workbench, not a showcase. It inherits Fluent 2 whole and sets it on a calm neutral ground (#fafafa) with one deep blue (#0f6cbd) as its only accent. The interface behaves like bench instruments that are read rather than admired, and it is a decision lab, not a chat demo: an answer is a measured probability read off a rail.

The recurring graphic is the rail: a 0-100% scale with ticks, a slim pill track, a blue fill, a capped needle and a labelled threshold line. A single answer is a measured probability drawn on that rail, and thresholds and costs are argued with numbers set in tabular figures. Bars, matrices, timelines and charts are hand-built in the same flat grammar: hairline grids, neutral text, one accent, and status tones only as fills, edges and icons.

Density is Operate: 14px body, 12px support text, one 1160px reading column, and a full-window two-pane workbench for the Playground. Light is the default; dark and system follow the same roles. Presenter mode scales all type by 1.25 so the room can read it.

**Key Characteristics:**

- Fluent 2 inherited, not restyled: every colour, space step, radius and type size is a Fluent token used through Griffel styles.
- A flat tonal ground (#fafafa shell, #ffffff bar) separated by 1px hairlines (#e0e0e0); shadows only where a part is lifted or floats.
- One deep-blue accent for the primary action, the rail fill and the selected answer.
- Tabular figures on every measurement; monospace only for machine text (JSON, code, commands, ids and verbatim text).
- The rail is the recurring graphic, and bars, matrices, timelines and charts share its grammar.
- Status is tone plus an icon or label plus a shape; hatching marks abstains and skipped steps without colour.
- One page width, one disclosure idiom, one primary button per surface.
- Legible at distance and without colour or motion: Presenter scale, visible focus, forced-colors and reduced-motion handling.

## Colors

A neutral Fluent ground, one deep blue, and three quiet status tones carried by fills, edges and icons.

### Primary

- **Decision Blue** (#0f6cbd): the only accent (Fluent brand step 80). It fills the Run button (hover #115ea3, pressed #0c3b5e, label #ffffff), the rail's fill, the selected choice and score bars, the logo, brand-toned edges and icons. In dark the fill steps to #115ea3, and brand foreground and edges move to the lighter steps (#62abf5 and #479ef5).

### Neutral

- **Bench Ground** (#fafafa): the shell, the navigation drawer and the sticky command bar.
- **Raised Surface** (#ffffff): the app bar, the selected Segmented option, chart label halos and dot rings, and the timeline's duration chip.
- **Sunken Well** (#f5f5f5): the Segmented group, inline code and code wells, and the hover plate on navigation and list rows.
- **Track Grey** (#ebebeb): the rail and bar tracks, and the selected plate on navigation and scenario rows.
- **Hairline** (#e0e0e0): 1px separators, such as the bar's bottom edge, the drawer's right edge, section dividers, gridlines, table rows and the pane divider; also the pressed plate.
- **Stroke** (#d1d1d1): firmer lines, such as axes, ticks, bar borders, hatching and table header rules.
- **Ink** (#242424): primary text and labels, the threshold line and the neutral needle.
- **Ink Secondary** (#424242): descriptions, notes and default control text.
- **Ink Tertiary** (#616161): units, tick and axis labels, terms and the footer.
- **Ink Quiet** (#707070): the bars that are not the selected answer.
- **Focus Ring** (#000000): the focus ring (a 2px outline on hand-built parts).

### Status tones

Used by the rail, bars, confusion matrix, timeline and notices. Each tone is a fill, an edge and an icon colour.

- **Positive**: fill #9fd89f, edge #107c10, icon #0e700e. Correct cells and successful steps.
- **Caution**: fill #f9e2ae, edge #eaa300, icon #d39300. Mistakes in the confusion matrix, and warnings such as rate limits.
- **Danger**: fill #f1bbbc, edge #d13438, icon #bc2f32. Failures and errors.
- **Neutral tone**: Track Grey fill, Stroke edge, Ink Tertiary icon. Skipped or inert marks.
- **Brand tone**: Decision Blue for fill, edge and icon. The default for a result.

### Dark theme

Dark keeps every role and resolves it to Fluent 2's dark values: ground #1f1f1f, surface #292929, well #141414, track #000000, hairline #525252, stroke #666666, ink #ffffff, ink secondary #d6d6d6, ink tertiary #adadad, ink quiet #999999, focus ring #ffffff. Tones switch to Fluent's dark palette steps.

### Named Rules

**The One Accent Rule.** Decision Blue is the only accent hue. It marks the primary action, the rail's fill and the selected answer. Green, amber and red are state tones, never a second brand colour.

**The Tone Beside Shape Rule.** Status never travels as colour alone: a tone always sits with a label or icon and a shape (a check-mark circle, a warning triangle, an error circle; hatching for abstains and skipped steps). Prose, labels and values stay in neutral ink; a status hue belongs to an icon, a fill or an edge, and reaches text only as a one-line message set beside its own icon (a field's error message, a warning line). Where a duration must sit inside a toned bar it goes in a neutral chip, and matrix cells use a light tint (an 8% to 48% mix of the tone fill) so the ink stays legible.

## Typography

**Font:** Fluent's base stack, Segoe UI first (with 'Segoe UI Web (West European)', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif).
**Mono font:** Fluent's mono stack (Consolas, 'Courier New', Courier, monospace).

**Character:** One humanist sans on a short ramp with two weights. Hierarchy comes from size and a single step up to semibold, so a page reads as labelled instruments rather than as editorial type. Presenter mode multiplies every size and line height by 1.25.

### Hierarchy

- **Headline** (600, 24px, 32px line): the page title in every page header, one per tab.
- **Section** (600, 20px, 28px line): level-two section headings on long pages such as Policy and Evaluate.
- **Title** (600, 16px, 22px line): sub-heads, scenario group heads and empty-state titles.
- **Measure** (600, 16px, 22px line, tabular figures): the headline number of an answer, followed by its 12px unit.
- **Body** (400, 14px, 20px line): the workhorse for prose, fields, rows and controls. Semibold (600) is the single emphasis, for names, captions, summaries, disclosure labels and the picked option. Prose is held to about 68-72ch.
- **Label** (400, 12px, 16px line): units, tick and axis labels, notes under a graphic, table cells, the model pill and the footer.
- **Code** (400, 12px, 16px line, mono): JSON, code, commands, file names, ids, and wording or templates shown exactly as they are sent.

### Named Rules

**The Tabular Figure Rule.** Every measured value is set with tabular figures (`font-variant-numeric: tabular-nums`), at any size: percentages, ticks, counts, costs, durations, readouts and table cells. Columns and live readouts must not jitter.

**The Two Weights Rule.** Regular (400) and semibold (600) are the only weights. There is no italic, no capitals and no letter-spacing; size and the one step to semibold carry the hierarchy.

**The Mono Is Data Rule.** Monospace marks machine text only: JSON, code, commands, file names, ids, and wording or templates shown exactly as they are sent. It is not used for headings, labels or measured values.

## Layout

The shell is a 48px app bar over a body of a 232px navigation drawer and a scrolling main area. The drawer groups the lab by verb: Start, Try, Measure, Compose, Ship. At 900px and wider the drawer is inline; below it becomes an overlay opened from a hamburger button. Main has 24px padding at 900px and wider and 16px below.

Every tab except the Playground sits in one 1160px column. A page opens with a header (the headline, a description held to 68ch, actions aligned right) with 20px beneath it. Long pages are stacks of sections: a hairline above, 24px of space, a 20px semibold heading, then the content on a 12px rhythm. Wide tables, matrices and charts scroll inside their own focusable wrapper, so the page never scrolls sideways.

The Playground is the full-window workbench. At 1280px and wider it is two panes, `minmax(0, 1.1fr)` for the question and `minmax(0, 1fr)` for the result, with the result pane behind a 1px hairline and 20px of padding. Narrower, it is one column and the command bar (Run, a status sentence, the example tools) sticks to the top of the scroll area on the ground colour with a hairline beneath. Measurement facts lay out as `repeat(auto-fit, minmax(190px, 1fr))` with a 20px column gap; form fields lay out as `repeat(auto-fill, minmax(min(100%, 240px), 1fr))` with a 16px column gap and a 12px row gap, held to 560-720px.

Spacing is Fluent's scale and each step has a job: 2px inside tight stacks, 4px inside controls and list rows, 8px between related items, 12px between a heading and its content, 16px for field columns and phone gutters, 20px between sections of a pane, 24px between panes, above each section's hairline and for the desktop gutter.

The app bar is compact below 720px: only the logo remains, the model pill and button labels hide, icon buttons become 40x40 and Segmented options become 36px tall with 8px side padding. The bar tightens its padding below 400px, stays on one row from 360px, and wraps to two rows at 320px and 280px rather than overflowing.

### Named Rules

**The One Column Rule.** There is one page width, 1160px, shared by every tab; the Playground workbench is the single exception. A new tab adopts the column and does not invent a width.

**The Bigger Targets Rule.** A phone gets larger targets and icon-only labels, not a separate design: Segmented options grow to 36px tall and the app bar's icon buttons to 40x40, and the same components reflow.

## Elevation & Depth

Flat and tonal. Depth is a stack of grounds (Bench Ground, then Raised Surface, then Sunken Well, then Track Grey) and 1px hairlines; resting surfaces carry no shadow. Shadows are small, reserved for parts that sit above the plane, and come from Fluent's tokens.

### Shadow Vocabulary

- **Selected thumb** (`shadow4`: 0 0 2px ambient, 0 2px 4px key): the selected Segmented option and the ring marker on the score axis.
- **Floating** (`shadow8`: 0 0 2px ambient, 0 4px 8px key): the focused skip link, and Fluent's own menus, popovers and dialogs.

### Named Rules

**The Flat Ground Rule.** Separate with a hairline and a tonal step, not a shadow. A shadow belongs to a small part that moves or floats.

## Shapes

Small, square-leaning geometry with one pill. Fluent's 2px (small) corners mark small parts (Segmented options, bars, inline code, fills) and its 4px (medium) corners mark containers (the Segmented group, buttons, fields, scenario rows, scrolling tables, matrix cells, the skip link and dashed empty states). The pill (circular) is reserved for the rail track, the model pill and the ring marker.

Borders are 1px hairlines. A dashed 1px hairline marks an empty state or a skipped step. Hatching, 2px lines every 6px at 135 degrees in Stroke, marks an abstention or a skipped step without using colour. Tracks are slim: the rail is 12px, choice bars 12px, score bars 10px, and a timeline track 28px with its bars inset 4px.

The recurring silhouettes are the capped needle (an 8px funnel cap on a 3px stem, cut with a clip-path), the 16px chevron, and the ring marker (18px, with a 3px edge). Focus on hand-built parts is a 2px solid outline in the Focus Ring colour; Fluent controls keep Fluent's own ring in that colour.

### Named Rules

**The Two Corners Rule.** Small parts use 2px, containers use 4px, and only tracks and pills are round. A new shape picks one of the three and does not introduce a fourth radius.

## Components

Instruments first: each component is flat, labelled, and reads without colour.

### Buttons

- **Shape:** Fluent's medium button, gently squared corners (4px), 5px 12px padding, 96px minimum width, a 14px semibold label.
- **Primary:** Decision Blue fill with a white label (#ffffff); hover #115ea3, pressed #0c3b5e. Run (a play icon, Ctrl+Enter) is the Playground's one primary and sits first in the command bar; while a run is in flight it gives way to Cancel (a stop icon, a default button rather than a primary). When Run cannot act it is disabled but stays focusable.
- **Subtle:** a transparent plate with an Ink Secondary label; hover fills Sunken Well (#f5f5f5) and pressed fills Hairline (#e0e0e0). It serves the app bar controls, copy buttons and "Show all N options".
- **Transitions:** background, border and colour change over 100ms on an ease curve (`cubic-bezier(0.33, 0, 0.67, 1)`).
- **Copy:** the icon becomes a check mark and the label reads "Copied" for 2 seconds, announced politely to screen readers.

### Segmented control

A radiogroup of buttons, used for the Live / Recorded answer source. The group is a Sunken Well (#f5f5f5) with a 1px hairline border, 4px corners, and a 2px gap and padding. Options are 28px tall (36px on a phone) with 12px side padding (8px on a phone), a 14px Ink Secondary label (Ink on hover), and 2px corners. The selected option rises to Raised Surface with `shadow4` and a semibold label; a hidden semibold copy of the label reserves its width so selecting never shifts its neighbours. Arrow keys, Home and End move selection; focus is a 2px outline offset 1px. Changes ease over 100ms.

### Navigation

- **App bar:** 48px high on Raised Surface with a 1px hairline beneath. It holds the logo (a 24px rail glyph: a 3px round-capped track, a Decision Blue stretch and a ring marker), the wordmark in 14px semibold, a model pill (12px text in a 1px hairline pill), then the Live / Recorded control, a connection button, the Presenter toggle and the theme menu. The connection state is an icon plus a label (Connected, Not connected, Connection failed, Configured, Offline), never colour alone.
- **Drawer:** 232px on Bench Ground with a 1px hairline on its right edge. Items are transparent plates that fill Sunken Well on hover, Hairline when pressed and Track Grey when selected, with Fluent's blue selection marker. The footer reads "Synthetic data only" with the version, in 12px Ink Tertiary.
- **Scenario list:** rows are links; a 14px regular title (semibold when selected) over a 12px Ink Tertiary summary, under group heads in 16px semibold. Hover fills Sunken Well and selected fills Track Grey; in forced-colors the selected row gets a Highlight border.

### Notices

Fluent message bars carry every system message. Info states a situation (a connection is needed, Recorded mode); warning states a recoverable problem (rate limited, not configured, no recording to replay); error states a failure. A notice has a title, a message and a hint, actions such as Open connection, Switch to Live and Try again, and a "Technical details" disclosure listing the code, HTTP status, attempts and request id, then the raw detail as preformatted text. Banners stack above the page with 8px between them and 16px below.

### Inputs / Fields

Fluent fields with the label above, a 12px Ink Tertiary hint beneath (replaced by the message while there is a problem) and Fluent's error state on the control. An error message is written in words and set beside an error icon, in the danger icon colour. Fields flow in the auto-fill grid described in Layout. Sliders sit in a row of the track and a right-aligned tabular readout (at least 9ch wide), up to 520px wide.

### Disclosure

One idiom for every expandable section. The summary is a row with an 8px gap and 4px of vertical padding: a 16px chevron followed by a semibold 14px Ink label. Opening turns the chevron 90 degrees over 150ms on the ease curve. The chart data-table toggle matches it, with the same label and a 16px chevron. In forced-colors the chevron takes the system text colour.

### Tables

Hairline row rules, a semibold header over a firmer Stroke rule, 12px or 14px text, and numbers right-aligned in tabular figures. A table that can overflow scrolls inside a focusable wrapper with a 2px outline.

### The Rail (signature)

The rail is the answer surface: a 0-100% scale with ticks at 0, 25, 50, 75 and 100 (a 4px mark in Stroke and a 12px Ink Tertiary tabular label). The track is a 12px pill in Track Grey with a 1px hairline border; the fill runs from zero to the value in Decision Blue. The answer is a slim capped needle: an 8px funnel cap above the track on a 3px stem that crosses it and ends just below, coloured with the tone's edge colour (Ink when neutral). A threshold is a 2px Ink line that extends 5px above and below the track, with a 12px Ink Secondary "Threshold NN%" label in the lane above the track, centred on the line (or running inward from it within 12 points of either end of the rail); when the answer lies within 8 points of the threshold the label moves, where there is room, to the side of the line away from the needle, so the needle is not drawn over it. The drawing is an image with a text summary. Wrapped in the answer frame (the name in 14px semibold at left; the value in Measure with its 12px unit at right; a 12px note beneath), it can carry a small threshold slider (up to 240px) and a tabular readout.

### Choice bars, score distribution, matrix, timeline, chart

- **Choice bars:** ranked options in a 12px track with 2px corners. The pick carries a 16px check-mark circle, a semibold name and a Decision Blue bar; the others use Ink Quiet bars. Abstentions are hatched with a 1px Stroke border and tagged "(abstains)". More than 10 options collapse behind "Show all N options".
- **Score distribution:** a vertical axis (a 2px hairline) with an 18px ring marker at the weighted score and 10px level bars; the nearest level is Decision Blue.
- **Confusion matrix:** a real table. Correct cells tint Positive and mistakes tint Caution, 8% plus up to 40% by share; each cell has a caption ("True positive"), a count in 16px semibold and a share line. Above 8 classes it goes compact.
- **Timeline:** a 28px track per step (20px bars inset 4px) with the label in a column beside it (stacked above the track on a narrow screen), bars in a tone's fill with a 1px edge, hairline gridlines, durations placed right, left or inside (inside is a neutral chip), skipped steps hatched with a dashed outline, a total line in 14px semibold, and an axis on round-number ticks.
- **Chart:** hand-built SVG with a caption in 14px semibold, 1px hairline gridlines, Stroke axes with 4px ticks, 2px series lines that differ by dash as well as tone (solid, dashed, dotted; at most four series), dots of 3.5px radius with a 1.5px Raised Surface ring, markers with a 3px Raised Surface halo behind their labels, and a dashed 1px reference line. Arrow keys, Home, End and Escape drive a tabular readout, and an expandable data table is the accessible equivalent.

### Motion

Measurements move together on one curve: the rail fill, needle, choice bars, score bars and ring marker ease over 420ms on `cubic-bezier(0.16, 1, 0.3, 1)`. A busy result dims to 70% only after a 250ms delay, so quick runs do not flicker. Under reduced motion every animation and transition collapses to 0.01ms.

### Named Rules

**The One Primary Rule.** A surface has one primary button, its main action, first in its command bar: Run on the Playground, and the matching run or commit action in each section, dialog or panel. Cancel and everything else is a default or subtle button.

**The One Disclosure Rule.** Every expandable section uses the single disclosure idiom; a tab does not restyle it.

**The Rail Is the Answer Surface Rule.** A single probability is drawn on the rail, with its threshold as a labelled line and the needle in the tone's edge colour. Other graphics borrow its tracks, ticks, tones and motion.

## Do's and Don'ts

### Do:

- **Do** give each surface one primary button for its main action; on the Playground that is Run.
- **Do** draw a single answer on the rail: a 0-100% scale with ticks at 0, 25, 50, 75 and 100, a Decision Blue fill, the capped needle, and the threshold as a 2px labelled line.
- **Do** set every measurement in tabular figures and give each unit its own 12px Ink Tertiary label.
- **Do** pair every status tone with an icon or label and a shape, and hatch abstentions and skipped steps.
- **Do** use the single disclosure idiom for every expandable section, including the chart data table.
- **Do** open each page section with a hairline, 24px of space and a 20px semibold heading.
- **Do** give every graphic a text equivalent: a summary on the rail, an expandable data table and arrow-key readout on charts, and real tables for matrices.
- **Do** show a visible focus ring in the Focus Ring colour on every interactive element (a 2px solid outline on hand-built parts, Fluent's own ring on Fluent controls), and keep forced-colors working with system colours.
- **Do** take colours, spacing, radii and type from Fluent tokens inside Griffel styles.
- **Do** ease data on the shared 420ms curve and let reduced motion collapse it.

### Don't:

- **Don't** add a second accent hue; green, amber and red are state tones only.
- **Don't** signal status by colour alone, and don't set prose, labels or values in a status hue; a tone reaches text only as a short message beside its own icon.
- **Don't** use monospace for headings, labels, prose or measured values; it marks machine text.
- **Don't** add a second page width or a per-tab disclosure idiom.
- **Don't** put a shadow on a resting surface, section or bar; shadows belong to the selected Segmented option, the score ring, the skip link and floating Fluent overlays.
- **Don't** use italics, capitals, letter-spacing or a third weight for emphasis.
- **Don't** hard-code a hex colour in a component; colours come from Fluent tokens (the brand ramp in the theme is the one place hex values live), with system colours only in forced-colors mode.
- **Don't** let the page scroll sideways; wide tables, matrices and charts scroll in their own focusable wrapper.
- **Don't** put a second primary button beside a surface's main action, or restyle Run per tab.
