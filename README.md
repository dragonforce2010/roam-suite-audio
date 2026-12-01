> **Superseded by [Roam Suite: Listening Notes](https://github.com/dragonforce2010/roam-suite-listening-notes)** — a docked player with timestamps while you type. This v0.1 extension is no longer developed.
>
> **已由 [Roam Suite: Listening Notes](https://github.com/dragonforce2010/roam-suite-listening-notes) 取代**，本 v0.1 扩展不再维护。

# Roam Suite: Audio

**Cut A–B clips from podcasts, interviews and lectures, save them as Roam blocks with your notes, and replay exactly that range — for [Roam Research](https://roamresearch.com), ported from a Logseq plugin.**

![Audio: clip player and notes](docs/media/hero.webp)

**▶ Watch the 2:40 walkthrough on YouTube** (this extension starts at 2:06): [https://youtu.be/ux15_PK0hUc?t=126](https://youtu.be/ux15_PK0hUc?t=126)

[![Roam Suite walkthrough video](docs/media/video-thumbnail.webp)](https://youtu.be/ux15_PK0hUc?t=126)

[简体中文说明](README.zh-CN.md)

## Why

- **Clips, not timestamps.** Set A and B (by typing or from the playhead), play once or loop, and save. The clip becomes a readable block; your notes become its children.
- **Replay from anywhere.** Each saved clip can be loaded back into the player, or referenced on another page as an ordinary `((block ref))`.
- **Subtitles to clips.** Paste or open an SRT/WebVTT file, preview the cues with per-line problems flagged, and import the ones you want. Re-importing updates instead of duplicating.
- **Local files stay local.** A local recording is played in the browser and never uploaded; it is identified by its content hash, so a renamed copy still matches. Remote URLs must be public HTTPS (links carrying credentials or signatures are refused).
- **English and 简体中文** interface.

## Install

1. In Roam, open **Roam Depot** from the left sidebar.
2. Search for **Roam Suite: Audio** and click **Install**.
3. Press `Cmd/Ctrl + P` and run **[Roam Suite] Audio: clip player and notes**.

## Using it

### Save a clip with a note

![Save a clip with a note](docs/media/clip.gif)

1. Open **[Roam Suite] Audio: clip player and notes**.
2. Load audio: paste a **Public audio URL** (+ title) and click **Load URL**, choose a local file, or click **Use test audio (8 seconds)** to try it.
3. Set **Start A** and **End B** (`mm:ss`, decimals allowed) or use **Set A / Set B from playhead**. **Browse full audio** lets you scrub the whole file to find a range.
4. Give it a **Clip title**, choose **Save to page**, write a note, and press **Play clip** (tick **Loop A–B** to repeat).
5. **Save clip and note**. The clip lands on the page; the source is recorded once on the **Source library page**.

A saved clip is an ordinary block; the first line is readable on its own, and your note is a child block:

```text
Audio clip 00:01–00:03.500: Customer quote: onboarding
source:: Audio: Roam test tone.wav
rps-audio-source:: {…}   ← machine-readable source and range, used to replay
rps-audio-clip:: {…}
  - Skipped the tutorial on day one. Link to Research.
```

### Import subtitles as clips

![Import subtitles](docs/media/subtitles.gif)

1. Load the audio first.
2. Expand **Import SRT / WebVTT subtitles**, open a subtitle file or paste its text into **Subtitle text**, then **Preview subtitles**.
3. Untick cues you don't want and click **Import selected cues**. Each cue becomes a clip with its text.
4. Use **Search clips and sources** to find any clip later and **Load clip** to replay it.

## What it writes

Clip and source blocks (and their notes) on the pages you choose, only when you save or import. Nothing is uploaded. Closing the panel stops all playback.

## Credits

Adapted from [logseq-audiosnippet-plugin](https://github.com/tinpotnick/logseq-audiosnippet-plugin) by Nick Knight (MIT, notice in `licenses/`).

Part of **Roam Suite**: [Navigation](https://github.com/dragonforce2010/roam-suite-navigation) · [Knowledge](https://github.com/dragonforce2010/roam-suite-knowledge) · [Tasks](https://github.com/dragonforce2010/roam-suite-tasks) · [Metrics](https://github.com/dragonforce2010/roam-suite-metrics) · [Graph Health](https://github.com/dragonforce2010/roam-suite-graph-health) · [Audio](https://github.com/dragonforce2010/roam-suite-audio)

## Build from source

Roam Depot runs `build.sh` at the repository root, which builds the unminified
`extension.js` from `source/` (this extension's package, the shared packages it imports,
their unit tests and upstream provenance in `source/docs/upstreams/`). To reproduce:

```bash
./build.sh
shasum -a 256 extension.js   # matches sha256 in build.json
```
