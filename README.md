# voiceover-tutorials

Make a narrated, screen-recorded MP4 tutorial of any website, **in your own voice**.

Write down what you want to say, line by line, and what should happen on screen while you say it. Then read each line into your phone. voiceover-tutorials films the site in a fresh browser and fits each part of the picture to the length of your recording. It draws a visible cursor, click ripples and highlight rings, and adds chapter titles, a title card and a closing card, subtitles and chapter markers.

<p align="center">
  <img src="docs/recorder-phone.jpg" alt="The recording page on a phone: a 3D studio microphone above the line to read and a large red Record button" width="260">
  &nbsp;
  <img src="docs/title-card.jpg" alt="A video's title card: the title, its chapters, and a 3D microphone lit in the brand colour" width="540">
</p>

- **The recording page** shows a 3D studio microphone that glows and pulses with your voice. Below it, the line to read is set in large type like a teleprompter, with one big button to record.
- **Every video** opens and closes on a card with the same microphone turning in your brand colour.
- **The review page** puts the stills on a 3D carousel next to the video. Click any line to play it from there.

The 3D is drawn with plain WebGL: no libraries, nothing to download. Without WebGL the pages show a simple glowing orb instead, and they respect your device's "reduce motion" setting.

There are four voice options:

| Mode | You get |
|---|---|
| `phone` | Your voice, recorded line by line on your phone: scan a QR code, over Wi-Fi or your phone's own hotspot. A phone microphone usually sounds better than a laptop's. |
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

`voiceover voice <dir> --mode phone` starts a small recorder on your computer and shows a **QR code** and a link. Scan the code with your phone's camera.

- Phones only allow the microphone on secure (HTTPS) pages, so the recorder makes its own certificate for this session. Your phone will warn that the connection is not private. That is expected on your own network:
  - Chrome: **Advanced → Proceed**.
  - Safari: **Show Details → visit this website**.

  The terminal says when the phone has reached the computer, including when it is waiting at this warning.
- Tap **Record**, read the line, tap **Stop**, and play it back. Redo any line as often as you like. The page moves on to the next line by itself.
- Already recorded a line in a voice-memo app? Tap **Use a file** on that line.
- If a sentence doesn't sound natural, edit its words on the page before recording. The new wording is used for the subtitle.
- If the connection drops, keep the page open. Takes wait on the phone ("waiting to save") and save themselves when the computer is back.
- Tap **I'm done** when every line has a take.

Each take is trimmed, cleaned of rumble and clipping, and levelled. Takes are kept in `<dir>/voice/`. If you change the steps later, run `voiceover make` again without recording anything. If you change one line, run the recorder again: lines you've already recorded keep their takes. Ctrl+C stops the recorder at any time and keeps what you've recorded.

### Which network?

The phone and the computer only need to be on the same network. Either of these works:

- **The same Wi-Fi**, at home or in the office.
- **Your phone's hotspot.** Turn on the hotspot, connect the computer to it, then start the recorder. No other Wi-Fi is needed, and the recordings go straight from the phone to the computer, so they use no mobile data. If you switch networks while the recorder is running, it notices and shows a new QR code.

On Windows, `voiceover doctor` and the recorder check the two settings that usually block phones, and tell you what to change:

- **The network is set to Public.** Windows often marks a new network, such as a phone hotspot, as *Public*, and blocks incoming connections there. For your own hotspot or home Wi-Fi, set it to *Private*: Settings → Network & internet → Wi-Fi → (the network) → Private network.
- **Node.js isn't allowed through the firewall.** The first time, Windows asks whether Node.js may accept connections: tick *Private networks* and click Allow.

Guest and public Wi-Fi (hotels, cafés, some offices) often stop devices seeing each other, and so do VPNs. Use your phone's hotspot there instead. If nothing has connected after a minute, the recorder prints a checklist.

### No connection? Use voice memos

You don't need the recorder page at all:

1. Record each line with any voice-memo app.
2. Copy the files into `<dir>/voice/`, named by line number (`1.m4a`, `2.m4a`, `03 sign in.mp3`, …) or by line id (`intro.m4a`).
3. Run `voiceover voice <dir> --mode takes`.

Most audio types work: m4a, mp3, wav, aac, ogg, opus, flac, amr, 3gp, caf and webm. If any line is missing, the command lists the file names it expects.

### Privacy

The recorder only accepts requests that carry the random key in its link. It accepts audio only, for the lines in your plan, and it stops when you finish. Nothing leaves your network. Use it on a network you trust, such as your home or office Wi-Fi or your own hotspot.

## Commands

```
voiceover doctor                 check this computer
voiceover init <dir>             start a project
voiceover check <dir>            validate plan.json
voiceover voice <dir> --mode m   phone | computer | takes | system | silent
                                 (takes: voice-memo files already in <dir>/voice)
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
5. The 3D microphone and carousel come from one small WebGL renderer (`src/ui/studio3d.js`). It builds its models from revolved profiles, and its shaders draw the studio lighting, the woven grille and the glow.

## Review before you share

![The review page: stills of every line on a 3D carousel above the video and a list of lines with their words](docs/review.jpg)

`voiceover make` ends by writing a review page. It shows one still per line, taken as the line finishes, next to the words. Check that every picture shows what its sentence says. Lines where the actions ran longer than the words are flagged, because the video pauses there.

## Status

Tested on Windows 11 with Chrome and ffmpeg 9. The recording page is tested in Chrome with a simulated phone and microphone, and an earlier version was used from a real Android phone over home Wi-Fi. Not yet tried on real hardware: recording over a phone's hotspot (the network switch is covered by tests, the real thing isn't), and macOS (`say`, Homebrew) and Linux (espeak-ng, apt), whose code paths are written but have not been run. Bug reports are welcome.

```sh
npm test     # unit tests, plus a full film-and-build of the demo when Chrome and ffmpeg are present
```

## Credits

Inspired by the walkthrough approach of [dashenbibi/tutorial-generator](https://github.com/dashenbibi/tutorial-generator). This project is a separate implementation built around recording your own voice.

## Licence

[MIT](LICENSE)
