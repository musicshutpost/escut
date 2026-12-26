# ESCUT: notes for coding agents

ESCUT is a free, open source (MIT) video editor for Windows, built with Electron. It is an original product: its own name, look, icons, music and backgrounds. Do not copy names, artwork or assets from CapCut or any other editor.

Interface text, code comments, commit messages and docs are in English.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies (Node.js 22.12 or later) |
| `npm start` | Run the app from source |
| `npm test` | Unit tests, a second or so. Run after every change |
| `npm run test:app` | Starts the real app, edits, records, exports and checks the file. Needs `ffmpeg` and `ffprobe` on PATH |
| `npm run test:speech` | Automatic captions with the real Russian model (170 MB, downloaded once into `test/models`). Also needs `ffmpeg` |
| `npm run dist` | Installer and portable zip into `dist/`. Run on Windows |
| `npm run debug-folder` | `dist/ESCUT-debug`, a Windows folder that runs the plain source files |

On Linux without a screen, run the app tests under `xvfb-run -a -s "-screen 0 1600x1000x24"`. The tests pass the flags that turn on software WebGL; without WebGL, colors and effects are not applied.

GitHub Actions runs all of this on `windows-latest` for every push to `main`. A `v*` tag also attaches the installer and zip to the release.

## Architecture

There is no bundler, framework or build step. The page runs the ES modules in `app/js` as they are.

- `electron/main.js`: window, `app://escut` protocol, file access, projects, export and recording files. Every page request goes through `handlers`.
- `electron/preload.cjs`: the list of handler names the page may call, as `window.desktop.<name>()`. **A new handler has to be added in both files.**
- `electron/speech.js`, `speech-worker.cjs`: speech recognition (sherpa-onnx) in a separate process. Downloads models on first use.
- `app/js/timeline.js`, `words.js`: editing rules and caption timing. Pure logic: no DOM, no media. Covered by unit tests.
- `app/js/store.js`: project state, selection, undo.
- `app/js/actions.js`: everything a person can do to a project.
- `app/js/render.js`, `fx.js`: draw a frame. `mixer.js`: schedules sound. **Preview and export share these**, so what you see is what you get. Never add a drawing or sound path for only one of them.
- `app/js/player.js`: live playback; the audio clock is the master. `exporter.js`: frame-by-frame export with Mediabunny.
- `app/js/commands.js`: toolbar buttons, and the steps of custom actions. `toolbar.js`: the customizable toolbar.
- `app/js/recorder.js`, `recorder-worklet.js`: voice recording. `speech.js`: automatic captions.
- `app/js/presets.js`: looks, effects, transitions, text and caption styles, shapes.
- `app/js/library.js`, `inspector.js`, `timeline-view.js`, `stage.js`, `app.js`: the interface. `dom.js`: the `h()` element helper, icons, toasts.

## Rules that are easy to break

- Change the project only through `edit(p => ...)`, or `begin()`, `preview()` and `commit()` for drags and sliders. Several edits that should be one undo step go inside `batch()`. Direct changes to `state.p` are lost to undo and autosave.
- The project is plain JSON: undo, autosave and project files all serialize it. Decoded sound, images and other runtime objects live in `media.js`, not in the project.
- Old project files must keep opening. Give new clip fields a default in the code that reads them.
- Time is in seconds on the timeline. `clip.in` is where the clip starts inside its source.
- Main track clips have no gaps: call `layout(p)` after changing their length, order or transitions.
- The page has a strict content security policy, no Node access, and reads only files registered in `main.js`. Keep it that way. Changing the import map in `app/index.html` means updating its hash in the policy on the same page.
- The only browser permission the page gets is the microphone.
- Nothing the person edits is uploaded anywhere. The only download is the speech models.
- Put text from files, projects and captions into the page as text (`h()` does this), never as HTML.
- A new runtime dependency also has to be copied by `scripts/debug-folder.js`, listed in `THIRD_PARTY.md`, and have a license that allows bundling. Native files must be in `build.asarUnpack` in `package.json`.
- Interface style: use the color variables at the top of `app/css/app.css`. The area around the picture has the same grey as the side panels.
- A new project starts empty, with no sample clips.

## Before you finish

1. `npm test`, and `npm run test:app` when the interface, playback, export or `electron/` changed.
2. Add a unit test for new timeline logic, or a step in `test/app/smoke.js` for a new feature.
3. Update `README.md` if what a person can do has changed.

## Ideas not built yet

Cut silences automatically, edit the video by editing its transcript, lower music under speech, remove noise and level loudness for imported clips, remove a background without a green screen, speed ramps, reverse playback, keep the pitch when the speed changes, reusable templates.
