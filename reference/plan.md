# plan.json reference

A plan is one JSON object. `voiceover check <dir>` validates it and names every problem.

```json
{
  "title": "Pocket Notes in a minute",
  "subtitle": "Sign in and add your first note.",
  "brand": { "name": "Pocket Notes", "color": "#2b59ff" },
  "viewport": { "width": 1920, "height": 1080 },
  "lines": [ … ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `title` | yes | Shown on the title card. It also names the output file. Up to 120 characters. |
| `subtitle` | no | The smaller line under the title. |
| `brand.name` | no | The name beside the dot on the cards. Defaults to the title. |
| `brand.color` | no | The accent colour for the cursor ripple, highlights, chapter chips and cards. Must be `#rrggbb`. |
| `viewport` | no | The size of the browser that is filmed, and of the video. Defaults to 1920×1080. |
| `lines` | yes | What is said, in order. |

## Lines

Each line is one recording. The video spends exactly as long on a line as it takes to say it. The line's steps run while it is being said. If the steps take longer than the words, the video waits for them, and `film` warns you.

| Field | Meaning |
|---|---|
| `id` | Required. A short unique name such as `add-note`. It names the recording file. |
| `text` | Required. What is said. It is also the subtitle. Up to 600 characters. One or two sentences works best. |
| `say` | Optional. How the computer voice should pronounce the line, if that differs from `text` (for example `"G W 24 68"` for `"GW 2468"`). Only the computer voice uses it. |
| `chapter` | Optional. Starts a new chapter. The name appears in a chip at the top of the screen, on the title card, and as a chapter marker in the MP4. |
| `card` | Optional. `"title"` or `"end"`: the line is shown over a title or closing card instead of the site. |
| `headline`, `note` | Optional. The big text and the small text on that card. |
| `before` | Optional. Steps that run *before* the line starts, usually a `goto`. Their time is not narrated. |
| `steps` | Optional. Steps that run while the line is said. |
| `tail` | Optional. Milliseconds of quiet after the line, before the next one starts. The default is 450. |

## Steps

Each step is an object with exactly one action.

| Step | Example | What it does |
|---|---|---|
| `goto` | `{"goto": "${env:APP_URL}/login"}` | Opens an address. Use `before` for this, so loading time isn't narrated. |
| `click` | `{"click": "#save"}` | Moves the cursor to the element and clicks it. Add `"at": "left"` to click near its left edge, for example to start at the day in a date field. |
| `hover` | `{"hover": "nav a:nth-child(2)"}` | Moves the cursor onto the element. |
| `fill` | `{"fill": "#email", "text": "sam@example.com"}` | Clicks the field, selects what is already there, and types over it, key by key (`"delay"` sets the ms between keys, 0–1000). |
| `type` | `{"type": "14:30"}` | Types into whatever has focus. |
| `key` | `{"key": "Enter"}` | Presses a key (`"times": 3` to repeat): Enter, Tab, Escape, Backspace, Delete, Space, ArrowUp/Down/Left/Right, Home, End, PageUp, PageDown. |
| `pick` | `{"pick": "#colour", "text": "Blu"}` | Opens a `<select>`, types the start of the option's label, and confirms. It fails if the chosen option doesn't start with that text. |
| `wait` | `{"wait": 800}` | Pauses for that many milliseconds. |
| `waitFor` | `{"waitFor": "dialog[open]"}` | Waits until the element is visible (`"timeout"` in ms, default 20000). |
| `waitGone` | `{"waitGone": ".spinner"}` | Waits until the element has gone. |
| `spot` | `{"spot": "#total", "ms": 2500}` | Draws a highlight ring around the element (`"pad"` adds space around it). |
| `scrollTo` | `{"scrollTo": "#footer"}` | Scrolls smoothly to an element, or to `"top"` / `"bottom"`. |
| `wheel` | `{"wheel": ".list", "dy": 600}` | Scrolls inside an element with the mouse wheel (`"times"` repeats it). |

### Finding elements

A target is either:

- a CSS selector: `"#save"` or `"form .primary"`. The first *visible* match is used; or
- a visible label: `{"text": "Save"}`. This finds the innermost visible element whose text is exactly "Save". You can narrow it:
  - `"in": "button"` searches only buttons;
  - `"within": "dialog[open]"` searches only inside that element;
  - `"contains": true` matches part of the text.

Labels are usually sturdier than CSS paths, and they read like the narration.

## Secrets and addresses

Anywhere in a step, `${env:NAME}` is replaced with that environment variable when filming. Use it for passwords and for the site address, so the same plan works locally and on staging:

```sh
# macOS / Linux
export APP_URL=https://staging.example.com APP_PASSWORD='…'
# Windows PowerShell
$env:APP_URL = 'https://staging.example.com'; $env:APP_PASSWORD = '…'
```

`film` lists any variables that are missing before it starts.

## Project folder

```
my-tutorial/
  plan.json          you write this
  voice/             your recordings, one per line (keep them: re-filming reuses them)
  out/               the finished .mp4 and .srt
  .voiceover/        working files: audio, frames, review stills (safe to delete)
```
