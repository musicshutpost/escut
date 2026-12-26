# ESCUT

A free, open source video editor for Windows. No account, no watermark, no uploads: your files stay on your computer.

![The ESCUT window with a short film on the timeline](docs/screenshot.png)

## Download

Get the installer or the portable zip from [Releases](https://github.com/musicshutpost/escut/releases). Windows 10 or later, 64-bit.

The app is not code-signed yet, so Windows SmartScreen may warn you the first time. Choose **More info**, then **Run anyway**, or build it yourself from source.

## What it does

- **Timeline**: a main track that closes its own gaps, any number of layers and audio tracks, split, trim, box selection, snapping, markers, copy and paste, undo
- **Picture**: move, scale and rotate in the preview, keyframes, freeze frame, speed from 0.1× to 8×
- **Color**: 11 looks, 10 adjustment sliders, green screen removal
- **Text**: 15 title and caption styles, 9 fonts with Latin and Cyrillic, outline, box, shadow, sing-along highlighting
- **Voice recording**: record over the playing picture, with a countdown, a level meter, noise reduction and a choice of microphone
- **Automatic captions**: choose the spoken language, and speech in your clips becomes timed captions. Runs on your computer; Russian and 24 other European languages
- **Caption styles**: the spoken word changes color, grows or gets a box exactly in time with the voice, words appear one by one, and key words get their own color. Corrected words keep their timing
- **More captions**: split a script into timed captions, or import SRT and VTT files
- **Motion**: 12 transitions, 12 effects, entrance and exit animations, 14 shapes
- **Sound**: waveforms, volume, fades, detached audio, built-in music and sound effects you can publish freely
- **Your own toolbar**: choose and order the buttons above the timeline, and program your own: a list of steps that runs with one click or key
- **Export**: one-click 1080p, or H.264 MP4 with AAC sound, 720p to 4K, 24 to 60 fps
- **Formats**: 16:9, 9:16, 1:1, 4:5, 4:3 and 21:9

Not there yet: reverse playback and pitch correction when the speed changes.

## Shortcuts

| Key | Action |
| --- | --- |
| Space | Play or pause |
| S | Split at the playhead |
| Del | Delete |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Left, Right | One frame back or forward (Shift: one second) |
| T, R | Add text, record voice |
| K, M | Keyframe, marker |
| Drag over empty timeline | Select clips with a box (Shift adds to the selection) |
| Ctrl+wheel | Zoom the timeline |
| Ctrl+E, Ctrl+Shift+E | Export with options, export in 1080p |

Press **?** in the app for the full list.

## Good to know

- Projects (`.escut`) store links to your media, not copies. If you move a file, click it in the Media tab to locate it again.
- Work is saved automatically and comes back when you reopen the app.
- Sound is decoded into memory, roughly 23 MB per minute of stereo. Sources longer than about an hour need a lot of RAM.
- Voice recordings are WAV files in `Documents\ESCUT recordings`, about 6 MB per minute.
- The first automatic captions download a speech model from GitHub: 170 MB for Russian, 490 MB for the other languages. After that they work offline, and your sound is never sent anywhere.
- Which video formats open depends on the decoders in Electron and Windows. H.264, VP9 and AV1 work everywhere; H.265 needs hardware support.

## Build from source

You need [Node.js](https://nodejs.org) 22.12 or later.

```
git clone https://github.com/musicshutpost/escut
cd escut
npm install
npm start
```

`npm run dist` builds the installer and the portable zip into `dist/` (run it on Windows).

`npm run debug-folder` makes `dist/ESCUT-debug`, a Windows folder that runs the plain source files and reloads when they change.

`npm test` runs the unit tests. `npm run test:app` starts the real app, edits a project, exports it and checks the resulting file; it needs `ffmpeg` and `ffprobe` on your PATH. `npm run test:speech` checks automatic captions with the real Russian model (170 MB, downloaded once).

## How the code is organised

| Path | What is there |
| --- | --- |
| `electron/` | Window, file access, project files, writing exports to disk |
| `electron/speech-worker.cjs` | Speech recognition, in its own process |
| `app/js/commands.js` | Toolbar buttons and the steps of custom actions. Also a good first place to contribute |
| `app/js/timeline.js` | Editing rules, with no interface code; covered by unit tests |
| `app/js/render.js`, `fx.js` | Draws a frame; used by both the preview and the export |
| `app/js/mixer.js` | Schedules sound; used by both the preview and the export |
| `app/js/player.js`, `exporter.js` | Live playback, and frame-by-frame export |
| `app/js/presets.js` | Looks, effects, transitions, title styles and shapes. A good first place to contribute |

There is no bundler or build step: the app runs the source files as they are.

## Contributing

Issues and pull requests are welcome. Please run `npm test` before you send a change.

## License

[MIT](LICENSE). Bundled components are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
