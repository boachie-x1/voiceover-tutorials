# voiceover-tutorials

Make a narrated, screen-recorded MP4 tutorial of any website, **in your own voice**.

Write down what you want to say, line by line, and what should happen on screen while you say it. Then read each line into your phone. voiceover-tutorials films the site in a fresh browser and fits each part of the picture to the length of your recording. It draws a visible cursor, click ripples and highlight rings, and adds chapter titles, a title card and a closing card, subtitles and chapter markers.

There are four voice options:

| Mode | You get |
|---|---|
| `phone` | Your voice, recorded line by line on your phone over Wi-Fi. A phone microphone usually sounds better than a laptop's. |
| `computer` | Your voice, recorded with this computer's microphone. |
| `system` | The computer's built-in voice: Windows speech, macOS `say`, or espeak-ng on Linux. |
| `silent` | No narration; each caption stays up long enough to read. |

It can run as a skill for an AI agent such as Claude Code. The agent explores the site, writes the plan, rehearses it, and then hands you a link to record. It also works as a plain command-line tool.

## Requirements

- **Node.js 22.4 or newer.** No npm packages are needed.
- **Chrome**, or Edge, Chromium or Brave.
- **ffmpeg**:
  - Windows: `winget install Gyan.FFmpeg`
  - macOS: `brew install ffmpeg`
  - Linux: `sudo apt install ffmpeg`
- For `system` mode on Linux: `sudo apt install espeak-ng`.

Run `voiceover doctor` to check everything and see the fix for anything missing.

## Install

As an agent skill:

```sh
npx skills add boachie-x1/voiceover-tutorials -g
```

Then ask your agent for "a tutorial video of <site> showing how to <task>".

As a command-line tool:

```sh
git clone https://github.com/boachie-x1/voiceover-tutorials
cd voiceover-tutorials
npm link        # puts `voiceover` on your PATH (or run: node bin/voiceover.mjs)
```

## Quick start

Try it on the demo site that ships with the repo:

```sh
node examples/demo/serve.mjs          # leave running; it prints the address
```

In a second terminal:

```sh
# macOS / Linux
export DEMO_URL=http://127.0.0.1:4173/
# Windows PowerShell
$env:DEMO_URL = 'http://127.0.0.1:4173/'

voiceover voice examples/demo --mode phone     # or computer / system / silent
voiceover make examples/demo
```

The video goes to `examples/demo/out/`. The review page, `examples/demo/.voiceover/review/review.html`, shows a still of every line next to its words, so you can check each sentence matches the picture.

Your own project:

```sh
voiceover init my-tutorial          # writes my-tutorial/plan.json to edit
voiceover check my-tutorial
voiceover voice my-tutorial --mode phone
voiceover make my-tutorial
```

The plan format is documented in [reference/plan.md](reference/plan.md). A small plan line looks like this:

```json
{
  "id": "new",
  "chapter": "Add a note",
  "text": "To add one, click New note, give it a title, and choose a colour.",
  "steps": [
    { "click": "#new" },
    { "fill": "#title", "text": "Book the venue" },
    { "pick": "#colour", "text": "Blue" }
  ]
}
```

## Recording on your phone

`voiceover voice <dir> --mode phone` starts a small recorder on your computer and prints a link. Open it on your phone, which must be on the same Wi-Fi.

- Phones only allow the microphone on secure (HTTPS) pages, so the recorder makes its own certificate for this session. Your phone will warn that the connection is not private. That is expected on your own network:
  - Chrome: **Advanced → Proceed**.
  - Safari: **Show Details → visit this website**.
- Tap **Record**, read the line, tap **Stop**, and play it back. Redo any line as often as you like.
- If a sentence doesn't sound natural, edit its words on the page before recording. The new wording is used for the subtitle.
- Tap **I'm done** when every line has a take.

Each take is trimmed, cleaned of rumble and clipping, and levelled. Takes are kept in `<dir>/voice/`. If you change the steps later, run `voiceover make` again without recording anything. If you change one line, run the recorder again: lines you've already recorded keep their takes.

The recorder only accepts requests that carry the random key in its link. It accepts audio files only, for the lines in your plan, and it stops when you finish. Use it on a network you trust, such as your home or office Wi-Fi.

If your computer's firewall asks whether Node.js may accept connections, allow it on **private** networks.

## Commands

```
voiceover doctor                 check this computer
voiceover init <dir>             start a project
voiceover check <dir>            validate plan.json
voiceover voice <dir> --mode m   phone | computer | takes | system | silent
voiceover voices                 list computer voices (use with --voice "Name")
voiceover film <dir>             film the plan
voiceover build <dir>            make the MP4 (--no-burn: switchable subtitles)
voiceover review <dir>           stills next to the words
voiceover make <dir>             film + build + review
voiceover clean <dir>            delete working files
```

## Safety

- Filming always uses a **fresh, empty browser profile**. It never opens your everyday browser, its cookies or its saved passwords.
- Passwords belong in environment variables (`"text": "${env:APP_PASSWORD}"`), not in the plan.
- The browser really clicks and types. Film against a test account or a staging copy whenever the tutorial creates, changes or deletes something, and end the video *before* anything irreversible, such as payments, emails to real people or deletions.
- Before sharing a video, check its review stills for personal data visible on screen.

## How it works

1. Each line's audio is measured. That length becomes the line's slot in the video.
2. Chrome is driven through the DevTools Protocol. It films with `Page.startScreencast`, which time-stamps every frame. The cursor, ripples and highlights are drawn in the page's top layer, so they stay visible above modal dialogs.
3. Frames are placed on an exact 30 fps grid by their real timestamps, not by adding rounded frame durations. This keeps the picture in sync with the voice over long videos.
4. ffmpeg mixes the takes at their start times, normalises loudness to −16 LUFS, burns the subtitles (or adds them as a switchable track), and adds chapter markers.

## Status

Fully tested on Windows 11 with Chrome and ffmpeg 9. The code paths for macOS (`say`, Homebrew) and Linux (espeak-ng, apt) are written but have not been run on those systems yet. Bug reports are welcome.

```sh
npm test     # unit tests, plus a full film-and-build of the demo when Chrome and ffmpeg are present
```

## Credits

Inspired by the walkthrough approach of [dashenbibi/tutorial-generator](https://github.com/dashenbibi/tutorial-generator). This project is a separate implementation built around recording your own voice.

## Licence

[MIT](LICENSE)
