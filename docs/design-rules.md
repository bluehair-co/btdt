# BT•DT design rules

The rules David has set for how BT•DT looks and behaves, collected from the project's history. Follow them for every new feature, and when a feature breaks one, fix it in the same PR.

## Keeping the interface calm

- **Long explanations go behind an (i) button.** A card, panel, section, switch or dialog shows only its short label and controls. Any sentence that explains what something shows, how a number is worked out or what a switch does goes behind the (i) next to it. Use the helpers in `core.js`: `infoHead()` for a heading with its explanation, `infoBtn()` + `infoBox()` next to a switch or label, `infoMore()` for a short line with more behind it, and `mrAsk`'s `info` for dialogs. Insights cards use `.info-btn` + `.info-text` inside `.card-head`. The click handler in `data.js` opens the box named by the button's `aria-controls`. Status lines (how many points were left out, which packs are kept) stay in view. This rule dates from the first UI clean-up (8 Nov 2026) and was applied across the whole app on 20 Nov 2026 (PR #219). Every new feature must follow it from the start.
- **Show only the filters that matter.** Years and Months only show for *All*; Days of the week only for *All* and *Date range*. Choices that already pin the days hide the rest.
- **Less prominent by default.** Secondary features (for example the your edits summary in Filters) sit in a small section at the bottom with a count and a button, not as a big block at the top.
- **The landing page stays short:** the picture, the tagline, *Load location files*, *Try the demo*, the supported services as small tags below the separator, and the *About* (i) and *How to get your files* (?) entry points. Longer text belongs in those two modals.
- **Fixed places for fixed controls.** The Filters button (Material's filter_alt) is at the left of the top bar and the Menu button (Material's menu, three lines) at its right, the same on every tab and screen size. Playback (bottom left) and Map layers (bottom right) sit beside the dock-like tab bar on desktop and never inside it. Calendars and pickers keep the same size so buttons don't move.

## One home per job (UX clean-up, Nov 2026)

Every place in the app answers one question, and a new feature goes where its question is answered. This came out of the UX audit of 20 Nov 2026; the app before it is kept on the `v1.0` branch.

- **Filters**: what am I looking at? Only filters: the search (trips by name or place; the box above the Timeline is the same filter), *When* (Navigator, All, Date range), *More about when* (years, months, days of the week, time of day, closed unless one is in use), transport (a tree: a kind with its types under it, opened with the arrow), countries (the ones with the most trips first, the rest behind *Show all … countries*), source. **A filter starts with everything ticked** (David chose this over starting empty, Dec 2026); *All* and *None* beside its heading switch the lot. Filters in use show as chips at the top, each with ✕. Filters apply as you tap them: never a button to confirm or show the result. The number on the Filters button counts filters, never the period.
- **Menu** (the three-line button): my data and the app. *Your data* (files, import, export, Home, remove), *Your edits*, *Trip clean-up* (every switch that changes how trips are split or drawn, and the packs they need), *Preferences* (units, dates, theme, heart rate, CO₂), *About*. Each page has a back arrow to the Menu. Each Menu row has a fixed line saying what its page holds, and a short status on the right only when something isn't the default or needs you (*Off*, *Not syncing*, *83 to check*); defaults show nothing.
- **The map's ⋮ button** (a small round button right of the dock) opens one menu: *Playback*, *Map layers*, then the map tools. Left of the dock, *Zoom to all trips* slides in only while some trips are out of view (from the left on a phone, from below on a desktop); the zoom buttons don't have it.
- **Map layers** (*⋮ › Map layers*, the map sheet): how the map looks. The view, *Colour lines by* (Transport, Speed, Heart rate, No lines), the heatmap, the legend, and what sits on top. Actions on the map are not here.
- **Map tools** (the lower items of the ⋮ menu): things you do on the map, such as *Select trips on the map* and *New map snap…*. A new map action goes in this menu, not as another floating button. While one runs (selecting trips, making a map snap, ignoring GPS points), the top bar, tabs and map buttons step aside so only the map, the tool's bar and its own panel show.
- **Trip pages:** the header (icon, title, the facts that matter) with a pencil at its right. The pencil opens the trip's edit menu: *Trip info* (type, title, gear), *Split trip…*, *Ignore GPS points…* and *Hide this trip*. Anything you can change about one trip lives in that menu. Beside the pencil, ⋯ (`moreMenu`) holds the rest: *Group with similar trips…*, *Show this day on the map*, *Open in Google Timeline* and *Raw data*. A trip page has no row of buttons under its header.
- **Place pages:** the pencil at the right of the page's top names the place or edits its name (*Name this place*, *Edit this place*), ⋯ beside it holds the rest: Google Maps, the whole town, *This place moved…*, *Check walks here…*. *Show on the map* sits under the page's own map, as on a trip.
- **your edits rows** show the name and two facts; the rest of what a rule does sits behind its (i).
- **One door per thing.** A feature has one entry point and one name. Don't add a second button for something that already has one.
- **Importance sets depth.** What drives the app sits shallow; rarely changed settings can sit a level deeper.
- **A choice of one is a segmented control**, never switches that turn each other off.
- **One main action per sheet**, at most one outline button beside it, the rest grouped or in a ⋯ menu (the button version of the (i) rule).

## Patterns for every new feature

| Pattern | Rule |
|---|---|
| Components | See them all, live, on the reference page (`/btdt/design/`, built from the same code). Build a piece with its function, never by hand: `btn()`, `iconBtn()`, `pageHead()`, `facts()`, `kvList()`, `notice()`, `seg()`, `switchRow()`/`switchBox()`, `field()`/`fieldGroup()`, `input()`, `select()`, `textarea()`, `pickRange()`, `optRow()`, `typeSelect()` (`components.js`), `chipBtn()`, `badgeHtml()`, `infoBtn()`/`infoBox()`/`infoHead()`/`infoMore()`, `moreMenu()`, `promptBar()`, `spinPill()`/`working()` (`core.js`), `mrAsk()` (dialogs), `emptyCard()`. A piece that has no function yet gets one before it is used a second time. **Nothing is hard-coded:** colours and text sizes are tokens in `app.css`, and `guard()` in `build.py` stops the build on a raw colour, a raw text size, a fixed inline style or a hand-made control. |
| Fields | One look for every form control, set in the Fields block of `app.css` and nowhere else. No icon of the device or browser shows: chevrons, calendar and clock, ticks and sliders are ours. A date or time shows our field, written the way Preferences says; only the picker it opens is the device's. Set one from code with `setField(id, value)`. |
| Choosing a transport | `typeSelect()`, a drop-down with the same types in the same order everywhere. For many trips at once it starts on "Choose a transport" and the main button waits for a choice. |
| Sheets and side panels | A `.sheet` with `sheetHead()`: back arrow top left when there is a page before it, title, Close top right. From the bottom on a phone, at the side on a wide screen. |
| Dialogs | `mrAsk()`. On a phone attached to the bottom with full-width buttons, the main one on top; on a wide screen centred, the main one at the right. **Cancel** leaves a form, **Not now** declines an offer, **Close** ends something you only read. No ✕ beside those. |
| Sheet header | ‹ back when drilled in · title · (i) · at most one action · ✕ |
| Buttons | One filled button per sheet or dialog, at most one outline button, the rest in ⋯ (`moreMenu`) |
| Switch rows | Label · (i) · switch, with a status line underneath that stays in view |
| A choice of one | A segmented control, never switches that turn each other off |
| Names | One name per thing: *Zoom to all trips*, *Export trips*, *Export edits file*, *Country packs* (stations and roads) |
| Where it goes | A filter › Filters · how the map looks › map sheet · an action on the map › *Map tools* · a change to how trips are cleaned › *Menu › Trip clean-up* · an action on one trip › its pencil menu · a new Insights card › one of its groups (Scores, Overview, Places, Countries, Fitness), with a `data-span` (1, 2, 3 or `all` columns on a wide screen) and a place in `INS_CARDS` |
| Lists of trips | One tap opens the trip. Where the main map isn't in view, the sheet shows the trip's own map at the top. |

## Opening and closing (Dec 2026)

All of it lives in `nav.js`.

- **A tap opens a page over where you are.** Insights never sends you to another tab by itself: a trip, place, route, day or piece of gear opens in the sheet over it (`openTrip`, `openPlace`, `openSpot`, `tripsPage`), with *Show on the map* inside. A page opened from a page keeps the one before it (`pageGo`), and the back arrow returns there.
- **Back closes one thing.** The phone's back button, the browser's Back and Escape all close only the top layer: menu, dialog, page, sheet, tool. Anything new that opens over the app must count in `navDepth()` and close in `navCloseTop()`, and never gets an Escape handler of its own.
- **On a phone a sheet closes by dragging its header down.**
- **Leaving a tool puts you back where you started it**: the same tab, with the same page open. A tool calls `toolStart()` before it closes anything, and `toolBack()` on Cancel and after Save. *Show on the map* goes through `mapFrom()`, so Back returns to the page it came from.

## Transitions: standard UI and focused tasks

The standard UI is the top bar, the dock, the buttons by the dock (zoom to all, ⋮), the legend, the map's zoom, the playback bar and the side panels. A **focused task** has its own UI: playback, *Select trips*, making a map snap, *Ignore GPS points*, *Walks that may be stays*, *This was a stay…*.

- **Starting a focused task, the standard UI slides away, each piece toward its own edge.** The top bar goes up. The dock, the buttons, the legend and the playback bar go down. The map's zoom goes off to its side. Open panels close.
- **The task's own bars slide in from their edges:** a top bar from the top, a bottom bar from the bottom, a side panel from its side.
- **Nothing else of the standard UI shows during the task.** When the task is done or cancelled, the task's bars go and the standard UI slides back.
- **In code:** a task sets its body class (`play-mode`, `sel-mode`, `snap-mode`). The slides are in the *Focused tasks* block at the end of `app.css`, using the individual `translate` property so each element keeps its own transform. A new focused task uses one of these classes, or adds its class to that block. Its top bar comes from `promptBar({ mode: true })` and its bottom bar is a `.sel-bar`, so both slide in by themselves. The slides are a little slow and springy: a small wind-up going out, a slight overshoot coming in (`--ease-back-in`, `--ease-bounce`). When a side panel closes at the start of a task, the bars go straight up or down from where they are and only re-centre once they're out of sight: call `taskStart()` before `closeSheets()`. Reduced motion turns the slides off.

## Feedback while the app works

- **Waiting has three levels, and only these.** *Stamps* (`busy()`) when there is nothing to look at yet: the first load, opening your saved trips, the demo. *The pill* over what you were doing (`working()`, `saving()`; `spinPill()` when you can go on using the app), with a bar whenever the progress is known. *The small spinner* (`spinLine()`) when only one row or dialog waits.
- **A message after a change carries Undo** (`toastUndo()`, called after `mrChange()`); one that is about another screen carries a button that opens it (`toast(text, [label, fn])`). Never tell people which menu to go to. With a button it stays 8 seconds. No dialog to say that something is done: that is a message.

- **Every action that saves shows the "Working on it…" pill at once** (`saving(fn)` or `working(text, fn)` in `core.js`): a spinner pill and a veil over the page, fading in after 150 ms so quick changes don't flash. That covers switches (applying rules, snapping trains to tracks or cars to roads, splitting trips) and every tap that saves: *[type] is right*, *Undo*, *Not this trip*, *Hide this trip*, *Keep as one trip*, *Use Google's location*, merging places, and the *Save*, *Delete* and *Remove* buttons of every dialog (`mrAsk` does this for its primary and danger buttons). A tap must never look like nothing happened.
- **Bars over the app are prompts** (`promptBar()` in `core.js`, `.prompt` in `app.css`). Anything that floats over the map or the app with a short message and a few buttons (*Sync your edits with Google Drive*, the bar of *Select trips*, *Ignore GPS points*, *This was a stay*, *Split trip*, *New map snap*, walks that may be stays, the road-snapping pill) is a prompt, so they all look and fit the same: an icon or spinner, a bold title and a muted line of text, buttons on the right, a × when it can be put away. On a wide screen it is as wide as its content, centred; on a phone it takes the full width less 12 px each side, and the buttons move to a line of their own when they don't fit beside the text. A map tool's prompt (`mode: true`) sits at the top of the screen while the top bar steps aside; any other sits just under the top bar. Never centre a floating element with `left: 50%` and a transform without giving it a width: the browser then fits it into half the screen and the words wrap word by word. A new floating prompt uses `promptBar()`, never its own bar.
- **Trip and place pages, top to bottom:** the name printed in the sheet header (a trip's own title, else its route; the place's name), what it is and when with the pencil and ⋯ (`pageHead()`), anything that needs you (`notice()`), the two or three figures it is about (`facts()`), its map (`pageMap()`, away from the Map tab), the chart, then every detail (`kvList()`). A route, day and gear page follow the same order. The pencil changes the trip or names the place; never a second button for it.
- **Timeline on a wide screen (1200px and up)** is a list at the left with the trip or place beside it, so its map has room. Narrower, it is the usual side panel or sheet.
- **First the map, then the questions.** Nothing opens by itself after loading files. A question waits until you have looked around (`homeAsk()`), and an offer shows on the page it helps, as a `notice()`: the station or road pack on the first train or car trip you open there (`packHint()`). *Not now* is remembered.
- **Downloads show a progress bar** (station and road packs, and *Getting the map ready…* before playback, in the Working pill with `workingBar()`). Once a pack is on the device, turning its switch off and on again only shows the spinner; nothing is downloaded twice. Adding a country pack: a dialog to choose the country, then the pill for the download and the snapping, then a message (`packsGet()`).
- **Playback moves stay light.** While playback moves the map between trips, the place names fade out and come back once it has landed. The trip lines stay, except when the map zooms in far past where the move began (after a long trip): they fade out then, since the map would only stretch them, and back in once redrawn.

## Honesty about data

- **Never pass off a guess as a recording.** Guessed types are marked and can be checked (*Check*), fixed trips are flagged in their details, values from your edits are tagged *Bulk edit* or *Map snap*, and the user's own fixes are tagged *Edited*. Every change can be undone per trip and per rule.
- **Rules apply fully or not at all.** A routine sets type, line and gear together; a trip it can't fully apply to is left alone. A generic "Vehicle" counts as undefined.
- **Show what a rule would do,** even when it is switched off, instead of a bare 0.
- **Generic, not personal.** Fixes for one person's data (an office Google moved, a bike owned between two dates) become features driven by your edits, never special cases in code.

## Privacy and attribution

- Files are read on the device and never uploaded. Anything fetched from the internet is fetched only when the user asks (a country's pack, *Get the name from OpenStreetMap*, *Use the line from OpenStreetMap*), sends as little as possible, and is described in About → *How it works*.
- **Credits:** every library, data source, service or asset that needs attribution gets a line in About → *Credits & licence*, with its licence, in the same PR that adds it. The README's license section lists them too. (The landing picture is credited as made with Google Gemini.)
- The app is CC BY-NC 4.0 by BlueHair; the BlueHair name and logo are not covered.
- **The BlueHair logo follows the brand's rules, not ours** (full guide: https://bluehair.co/design/#logo; short list: `rules` in https://bluehair.co/brand/logo.json). It is the one mark that is never printed in our inks: no recolouring, tilt, stretch, flip, off-print, grain, transparency or animation, and the open face is never filled in. The blue logo goes where its blue (`#1747C9`) has at least 3:1 contrast with the background, otherwise the white one, so white in the dark theme. About ends with *BT•DT is a product by* and the logo with its name (David's words, so the app names itself here): straight on the paper, never in a box, at least 32px high, head and name always scaled together, the name never set in our own type. Anywhere else the head alone comes first; in a square or circle, use the framed files (margins built in). Keep at least 22% of the logo's height clear on every side. Set `width` and `height`, link it to https://bluehair.co, and leave `alt` empty only when the name is written beside it. The files come from `build.py`; never draw or edit them here.

## Look

- **Design tokens.** Every colour, font, text size, spacing step and corner rounding is a named token at the top of `source/src/app.css`. Use the token, never a raw value: `var(--fs-small)` not `13px`, `var(--sp-4)` not `8px`, `var(--r-control)` not `10px`, `var(--rule)` not `#0f7c8c`. Tokens are named by their job, not their size, so a change of look changes the value and never the name. In JavaScript, read colours with `cssVar('--name')` (Leaflet and canvas need the actual colour) or pass `'var(--name)'` into HTML. A colour the app needs that has no token gets a new one, with a comment saying what it is for.
  - Spacing is `--sp-N`, N steps of `--space-unit` (2px): `--sp-4` is 8px. Changing `--space-unit` makes the whole app roomier or tighter.
  - **Colours come in two layers.** *Primitives* are the inks and papers themselves (`--ink-blue`, `--ink-pink`, `--ink-yellow`, `--paper-day`, `--paper-night`, `--white`, `--black`…) and never change with the theme. *Roles* say what a colour is for (`--bg`, `--panel`, `--fg`, `--muted`, `--accent`, `--danger`, the transport colours…) and take a light and a dark value, usually from a primitive. Components use roles; a primitive is used directly only where a colour must stay the same in both themes (the landing page, About, veils and shadows). A see-through colour is written from its primitive: `rgb(from var(--black) r g b / .35)`, never `rgba(…)`.
  - **Text sizes by job:** `--fs-label` (tags, capitals headings, dock labels), `--fs-note` (notes, secondary lines), `--fs-small` (chips, segmented controls, compact rows), `--fs-body` (body text, buttons), `--fs-field` (inputs, drop-downs), `--fs-heading` (card, day and trip headings), `--fs-heading-lg` (big headings, record values) and `--fs-title` (sheet and dialog titles). Body text is 14px on a desktop and 16px on a phone: most steps grow a little below 700px wide. **12px is the floor**: nothing the user reads is smaller (the map's attribution line is the one exception). Printed titles stay on one line: `fitTitle()` in `core.js` narrows the type, then shrinks it a little, when the words don't fit.
  - **Corners by job:** `--r-paper` (4px: everything printed on paper), `--r-mark` (tags, meters), `--r-field`, `--r-control` (inputs, segmented controls, menu items, tooltips), `--r-button` (buttons, icon buttons, badges), `--r-card`, `--r-pill` (chips, switches). `--r-panel-s`, `--r-panel`, `--r-panel-l` and `--r-sheet` are left from the v1 look and mostly sit under paper; they are due to be folded into `--r-paper`.
  - Odd one-off values (1px, 3px, 5px, chart labels at 9.5px, fluid `clamp()` sizes) stay as they are. If one starts being used in several places, make it a token.
- **The dark theme is written once:** `:root[data-theme="dark"]` holds only the tokens that differ. `data-theme` is always `light` or `dark` (an inline script in `<head>` sets it before the page draws, and `applyTheme()` keeps it up to date), so there are no `prefers-color-scheme` copies. Give a component a themed colour by adding a token with a light and a dark value, not a dark-only rule.
- **No styles typed into the markup:** don't write `style="…"` in `app.html` or in HTML built in JS. Give the element a class in `app.css`, or one of the small utilities at the end of `app.css` (`u-mt-4`, `u-flex`, `u-stack`, `btn-row` and the like, named by the spacing token they use). Inline styles are only for values worked out at run time: a bar's width, a position, a colour per transport or per item.
- **v2.0: printed in three inks.** The app looks like a Risograph print of its landing picture: paper (`--bg`), the blue ink (`--fg`, `--accent` in light), the pink ink (`--pink`; the accent in dark) and the yellow ink (`--chip-on-bg`), which means **selected** and nothing else: no transport colour is yellow. Dark mode is the same print on night-blue paper.
  - **Type: Archivo for everything** (one variable Google font; its width axis does the work). Display (landing, scores): widest, heaviest. **Titles of panels, cards and dialogs** are printed: wide and heavy, each with its own width, weight and a slight tilt seeded by its words (`inkTitle()` in `core.js`), the ink a little uneven (`#riso` grain) with a faint second impression of the same ink. No pink copy on type. Big numbers: narrowest, heaviest, on the yellow highlighter. Labels: narrow capitals, spaced. Text: normal width. Data (times, distances, counts): a little narrow with tabular figures. Text, data, buttons and inputs never move.
- **Insights on a wide screen.** From 720 px of room (screens of 960 px and up) the cards are masonry (`insLayout` in `insights.js`): as many columns of 300 px or more as fit, two to six, up to 2,400 px wide. Each card is 1, 2 or 3 columns wide (`data-span`; `all` for the whole row) and drops into the highest free spot in `INS_CARDS` order. The scores are cards of their own side by side, all as tall as the tallest, instead of the carousel, and the section headings go. Cards are containers, so what's inside follows the card's width (`@container`), not the screen's. A card that is mostly a timeline gets more columns; lists and small charts stay at one.
- **Empty state.** When the filters let no trip through, the Map, Insights and Timeline all show the same printed slip (`emptyCard()` in `data.js`): the dotted route ending in a dashed empty circle, a headline, one line saying what is filtered, and buttons (*Clear filters* keeps the dates, *Show all history* when only the dates narrow it, *Change dates* opens Filters). On the map it sits over the dimmed map (`#mapEmpty`). Never write a bare "No trips match" line on a tab.
- **The rule under a panel's head** is a printed dotted line, a little out of true (seeded like the title), not a solid divider.
- **Panels are paper left blank for the print (the off-print rule).** Everything that floats over the app is a sheet of paper with ink printed on it: the bars, the dock, the playback bar, map buttons (zoom, round buttons), sheets and side panels, menus, prompts, dialogs and the landing panel. Three layers, each a little out of register:
    1. the **paper** (`--paper`, the panel colour; yellow when a round button is pressed), fed slightly crooked: a small tilt and a 1–2px shift;
    2. the **pink block** (`--offset`) behind it, 3–5.5px down and right;
    3. the **ink outline** (1.5px `--edge`), printed on top with its own small shift (up to 2px) and tilt.
    The content (text, icons, controls) is printed straight. **Every sheet gets its own random tilt and offsets each time it appears** (`paperize()` in `core.js`, with a MutationObserver that catches panels as they open); the tilt is capped so a panel's far edge moves no more than about 3px (at most 0.7°, 1.3° for the legend). Corners are `--paper-r` (4px); round buttons are round paper. Panels that sit against a screen edge (phone sheets and the About sheet on a phone) lie straight and are open along that edge. The map legend is a tilted slip of paper with no outline and no block; its transport colours are dots with their off-print (pink, blue under the yellow cycling dot). A new panel, dialog or block on paper just takes the class `paper` (it is in `PAPER_SEL` and the paper rules already); give it no border, background or box-shadow of its own, and if it scrolls, scroll an inner element so the paper's edges aren't cut off. The paper reaches 2px (`--bleed`) past the printed outline, so the misregistration is easy to see. Tooltips and the Working pill keep the solid ink edge.
    Buttons, chips and switches are outlined in ink and are not paper. **One chip**, built by `chipBtn(label, {pressed, lead, n, sub, cls, attrs})` in `core.js` (never by hand): it stays paper when selected; a toggle chip ends in a round mark (`--chip-dot`, 20px, 16px for `.sub`), an empty ring when off, a yellow dot with a check when on, a dash when only part is on, so selection is a shape and not only a colour. A leading colour dot (`chipDot(colour)`) or round flag (`flag(cc, true)`) is the same size. A chip that clears a filter (`cls: 'on-chip'`) ends in a yellow dot with an ✕. Segmented controls have no box: dotted rules between the options, and the chosen one is stamped in yellow, askew and pressed unevenly like a stamp running dry (`inkDry` filters in `app.html`).
  - **Insights cards are printed sheets:** no outline and no block, 2px corners, crop marks round every card and a colour bar (the inks and their tints) under the first card of each section. What a card shows is printed: big numbers with the yellow highlighter, bars as dot screens in their ink, records as ticket stubs, routes as transit lines, place totals as postmarks, gear as luggage tags, charts with the ink grain (`filter: url(#riso)`). Score cards may later get a treatment of their own (torn from a pad, or taped in).
  - The map's Esri tiles are tinted into paper and blue ink by two blend layers (`tintMap` in `map.js`), with a paper grain.
- The landing picture is artwork, not UI, and lives on the landing page only (Insights and Timeline have plain paper); the landing page looks the same in light and dark. The name is a passport stamp (SVG in `app.html`) dated today in the user's date format.
- Icons: [Phosphor](https://phosphoricons.com) (MIT), duotone for transport and places (a line drawing and a soft shape, like two inks) and bold for the interface, written into `core.js` by `source/icons/phosphor.py`. Transport and place badges are round, ringed in ink, with a small pink offset. The Halfbike, Strida and cargo bike gear icons are custom drawings in the same duotone style (`source/icons/gear/`, written into `PH` by the same script); the other gear icons (e-bike, handcycle) and the score and loader art are still the older Material-style ones. Hidden places show the crossed-out eye; Family has its own icon.
- **One badge.** Every transport and place badge is built by `badgeHtml(bg, icon, small)` in `core.js` (`badge()` for a trip's type): round, ringed in ink, with the icon in `--badge-ink`. Build a badge with it, never by hand.
- Country flags are printed in the inks: one sprite, `flags.png`, made by `source/icons/flags.py` from flag-icons (MIT). `flag(cc)` returns HTML, so never put it inside `esc()`.
- Each transport kind has its own colour token (`--m-road`, `--m-transit`, `--m-bike`, `--m-foot`, `--m-air`, `--m-water`) used everywhere: lines, icons, legends, filters. Cycling is aqua (`#1797BA`, `#5ED3F3` at night), picked to stay apart from the other transport colours, also for colour-blind eyes.
- Light and dark themes (*Menu › Preferences*, or the system's). Check both.
- **Tap targets of 44 × 44 px on touch screens.** Small controls keep their look: on a coarse pointer an invisible `::after` grows the area that takes the tap (the *Tap targets* block at the end of `app.css`). A new small control joins that list; check new controls with the touch audit in the tests.
- **Playback is a mode of its own.** Opening playback on the Map hides everything else (top bar, dock, round buttons, legend, zoom); only the map, the playback bar at the bottom, the date on a bare slip of paper top left (like the legend) and a round Close button top right stay. Close (or Escape) brings the rest back. Playback is not remembered between visits.
- **The loading screen is stamps, not a spinner.** Stamps land one after another (`busy()` in `core.js`), each with its own shape (round, oval, hexagon, framed, postage stamp, date stamp), ink and icon, close together at new random places every round; then the page clears and a new round starts. The text under them says what is being read, with the percentage. Dates and times on the stamps follow *Preferences*.
- **One spinner for the whole app: the spin pill.** A slip of paper in the middle of the screen with a yellow block under it, holding the spinner (a faint ink ring with a yellow arc and its blue off-print), the text and, when there is one, a progress bar. The Working pill (`working()`, `saving()`, `workingBar()`) is one, with its veil that takes taps; `spinPill(id, text, frac)` in `core.js` puts up others that leave the page usable (the road snapping pill). Never make another spinner: use these.
- **The heatmap is printed in the three inks:** yellow, then pink, then blue (pink over blue in between); on night paper it runs blue, pink, yellow, paper.
- Phone first, desktop too: sheets slide up from the bottom on a phone and open as side panels on desktop. Every touch interaction (lasso, one-finger zoom, sliders) must work with a finger.
- **Local settings everywhere.** Units, dates and times follow the device's region by default and can be changed in *Menu › Preferences*. Every label follows them: distances, speeds and per-distance figures (km or miles), short distances (m or ft), date order and 12/24-hour time, in results and also in form fields, their labels, info texts and examples. Nothing is hard-coded to km or to one date format. Check new UI in both kilometres and miles.

- **Insights card titles in two inks.** A solid ink with the blue screened over it in fine dots, multiplied like riso inks: green (yellow + blue) for travel and places, purple (pink + blue) for time, records and scores (`INK_PURPLE` in `core.js`). On night paper the dots sit on top of the ink. Panel and dialog titles stay blue.

## Copy (6 Dec 2026)

Every word the user sees follows these rules: labels, buttons, menus, messages, (i) texts, empty states and errors. They came out of a review of all the app's text (`open-topics/copy-review.md` in the project). Check new or changed text against them and the glossary below before every PR. When a feature needs a new term, add it to the glossary in the same PR.

### Voice
- **The app speaks to *you*.** Sentences use *you* and *your*. Labels drop the pronoun when it adds nothing.
- **Never *I*, *me* or *my*** in a label, option or button (no *My Edits*, no *Where I travelled*). The only exceptions are other apps' own button names that we quote (Dawarich's *Export my data*), and the maker's signed note in About › *Who made this*.
- ***Your* in a name** is only for things that belong to the user: *Your data*, *Your edits*, *Your gear*.
- **The app never refers to itself.** Don't write *BT•DT*, *the app* or *we* in UI text. Name what happened, or use the passive: *Guessed: cycling*, *Shown as Home in lists*, *This trip was made from GPS points*. The only exception is the About page, where the app is the subject.
- **Tone:** plain, calm and honest.
  - Short words and short sentences.
  - Say so when something is a guess.
  - Describe the result, not the machinery (*Your edits fill in what your files leave out*, not how the rules engine works).
  - A little humour is welcome in empty states, the loading stamps and the scores, never in errors or dialogs.
- **No jargon in labels.** Keep technical words (cell tower, OpenStreetMap, JSON) for the (i) texts, where they explain.
- **Plain verbs for actions:** *Trip info*, *Edit this place*, *Group with similar trips…*, *Not for these trips*, *Keep as one trip*.

### Spelling and punctuation
- **British English:** colour, travelled, kilometres, metres, centre, neighbours, recognised, grey, *licence* (the noun; *licensed* as the verb), *clean-up* (the noun; *clean up* the verb).
- **Sentence case** for every label, button, title and heading. Proper names keep their capitals (Google Timeline, Strava, OpenStreetMap).
- **Curly apostrophes and quotes:** ’ “ ”. In JavaScript strings write ’, not `\'`.
- **Ellipsis:** always the single … character, never three dots.
  - A button or menu item ends with … when it opens a dialog or tool where you still choose something before anything changes: *Set gear…*, *Change transport…*, *Split trip…*, *Ignore GPS points…*, *This was a stay…*, *New map snap…*, *Edit this place…*.
  - Items that open a page or sheet with its own name don't get one (*Trip info*, *Your data*), and neither do actions that happen at once (*Hide this trip*).
  - The Working pill's text also ends with … (*Applying your edits…*).
- **Full stops:** a short message that is a fragment has none (*Export ready*, *Edit deleted*, *Done*). A full sentence ends with one, and so does every sentence of a text with several.
- **Contractions** always: couldn’t, isn’t, don’t (not *could not*).
- **Numbers:** numerals (*3 times*, *5 or more GPS points*).
- **Units, dates and times** only through the helpers (standing rule 9). Never write *km*, *m* or a date format into text.
- **Paths:** › for our own screens (*Menu › Your edits › Trip edits*), → for other apps' settings (*Settings → Location → Timeline*).
- **Confirmation dialogs** ask a question as their title (*Delete this edit?*, *Remove your data from this device?*). The danger button repeats the verb (*Delete*, *Remove*).

### Verbs
- **Load** your location files the first time (landing page). **Add files** for more files later (*Menu › Your data*).
- **Export** for everything that leaves the app: trips (JSON, CSV) and the edits file (*Export edits*).
- **Delete:** gone for good (edits, notes, names you gave). **Remove:** taken off this device while the original still exists elsewhere (your data, packs). **Clear:** empty a filter, a search box or a selection.
- **Turn on / Turn off** for switches and edits. A state reads *On* or *Off*; *switch* is only the control's name in code.
- **Stopping an edit**, four verbs only:
  - **Undo**: right after doing something, from the message that confirms it.
  - **Turn off**: pause an edit; it can be turned on again.
  - **Not this trip** / **Not for these trips**: leave trips out of a bulk edit.
  - **Delete edit**: gone for good.
- **Ignore** for GPS points the app should skip (*Ignore GPS points…*, *Ignore cell-tower points*). **Hide** for trips and places taken out of view. **Leave out** only in filters (*Include / Leave out / Only these*) and in counts (*12 left out*).

### Errors
- One sentence when there's no connection: *Couldn’t connect. Check your internet connection and try again.* It can start with what failed: *The map couldn’t load. Check your internet connection and try again.*
- Other errors say what happened and what to do next, in that order, without blame or codes.

## Glossary

One name per thing. Use the word in the first column and never the retired words.

| Use | For | Not |
|---|---|---|
| **trip** | any movement from one place to another | journey |
| **activity** | only a recording from Strava, Garmin, a watch or bike computer (*recorded activity*) | |
| **leg** | one part of a trip split where Google Timeline merged two | |
| **Map layers** | the map sheet (⋮ › *Map layers*): the view, line colours, heatmap, legend and what sits on the map; same name on the menu item and the sheet | Views and layers, Map (as the sheet's title) |
| **stay** | time spent at one place | |
| **visit** | only as a count or in a list of stays at one place (*12 visits*, *First visit*) | |
| **place** | somewhere you stayed, whether you or Google named it | spot |
| **location** | a position on the map (*Google’s location*, *your phone’s location*) | |
| **Home** | the place you set as Home in Your edits. The app never labels a place Home by itself: 20 seconds after loading, when nothing else is open, it asks once (*Is your home in …?*), and *Your data* offers *Set as Home*. Only the demo uses the guess as it is | |
| **transport** | what a trip was by, in the filter and on a trip (*Change transport…*, *Guessed transport*, *Transport checked*) | type, transport type, mode, kind of transport |
| **sport** | only when quoting Strava or Garmin | |
| **kind** | only for places and gear (*kind of place*) | |
| **gear** | bikes, shoes, cars, boats, skis: what a trip was made with | equipment |
| **line** | what is drawn on the map for a trip | path, trail, way |
| **GPS points** | the recorded positions | fixes |
| **GPS track** | the GPS points of a trip, and track files you load (GPX, KML…) | GPS trail |
| **railway** | where train trips are snapped (*Snap train trips to the railway*) | tracks |
| **route** | only *Top routes*: trips between the same two places | |
| **Google Timeline** | Google’s app and its data, always with *Google* (*Open in Google Timeline*, *trips Google Timeline merged*) | Timeline alone |
| **Timeline** | our tab | |
| **your data** | everything loaded into the app | location history, outside the landing page and About |
| **location files** | the files you load | |
| **All time** | the widest date scope | All history |
| **Your edits** | the Menu page with everything you added or fixed; *your edits* in a sentence | My Edits, MyRules, rules, corrections |
| **edits file** | the exported file, *BTDT-Edits.json* | |
| **edit** | one item of your edits | rule, correction |
| **trip edit** | an edit of one trip (tag *Edited*); the *Trip edits* section | correction |
| **bulk edit** | an edit that covers many trips (tag *Bulk edit*): routines, gear periods, map snaps, bad GPS areas | rule |
| **routine** | a bulk edit for trips between the same two places | |
| **gear period** | gear given to trips without gear over a period | |
| **map snap** | a bulk edit that draws trips along one line between two stations | |
| **bad GPS area** | an edit that ignores GPS points around one location | bad GPS spot |
| **station pack / road pack** | the OpenStreetMap data downloaded per country; *packs* together | |
| **Vehicle** | Google’s generic transport | In vehicle |
| **Fitness** | only the heart-rate trend; the Insights section is *Gear & training* | |

## Process

- When David asks for a mockup first, make the mockup (screenshots or a small HTML page), wait for his pick, then build.
- Show screenshots of new UI on a phone and a desktop viewport.
