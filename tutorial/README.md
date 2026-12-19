# Training video and investor deck

Both are made from the app itself, so they never fall behind it. Every push to `main` runs
`.github/workflows/tutorial.yml`, which starts a demo store and a demo marketplace, walks through the
app in Chromium chapter by chapter, and puts together:

- `tutorial.fa.mp4`: the whole training video (1920×1080, with chapter marks and a Persian narrator)
- `tutorial.fa.srt`: its captions, and `chapters/NN.mp4`: each chapter on its own
- `screenshots/`: clean screenshots taken on the way
- `deck/deck.pdf`: the investor deck with those screenshots, one PNG per slide, and the speaker notes

Download them from the run's **tutorial** artifact in the Actions tab. When the version in
`package.json` has a GitHub release, the video and its captions are attached to it, and the download
site's «آموزش» section plays the video of the latest release. The deck stays in the artifact only.
To make them without a push, run the workflow by hand (Actions → tutorial → Run workflow).

## Changing the words

Everything said and shown as a caption is in `script.fa.md`, one line per caption. Edit the text
freely; the pacing follows the length of each line. A line's `.say` twin is what the narrator reads,
when it should differ from what is written on screen (for example, keys spelled out). Keep the keys
(`scan:`, `pay:` …) as they are: `chapters.ts` shows each caption by its key.

## Changing what is shown

`chapters.ts` has one block per chapter: which page to open, what to click and type, and which caption
goes with it. `recorder.ts` draws the captions, the cursor and the highlight. To try one chapter:

```sh
npm run build
node tutorial/make.ts 03            # only chapter 03; results in dist/tutorial/
TUTORIAL_TTS=none node tutorial/make.ts   # without narration (faster)
```

Locally this needs ffmpeg, and for the narrator `pipx install edge-tts` (it uses Microsoft's online
voices; `TUTORIAL_VOICE` picks another, e.g. `fa-IR-DilaraNeural`). `TUTORIAL_CHROMIUM` points to a
Chromium of your own. A chapter that fails is left out of the video and named in `report.json`.

## The deck

`deck/` holds the slides as HTML (`slides/*.html`, order in `deck.json`, look in `deck.css`).
`src="shot:NAME"` is replaced with the screenshot `NAME.png` from the run. Speaker notes are each
slide's `<aside>`, collected into `deck/notes.fa.md`. Text in [brackets] is a figure still to fill in.
