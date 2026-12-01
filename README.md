# Audio snippets for Roam

Standalone entry: `src/index.ts`; extension ID: `roam-audio-snippets`.

Open **Audio: clip player and notes** from the command palette. Load a public
HTTPS recording, choose a local file, or use the bundled 8-second test tone.
After metadata loads, set A/B, play once or loop, then save to the chosen Roam
page. **Browse full audio** permits locating a new A/B range using the native
audio controls. The library can open additional bounded players; starting one
pauses the others belonging to this extension.

Saved sources and clips are ordinary Roam blocks with readable summaries and
versioned `rps-audio-source::` / `rps-audio-clip::` metadata. Notes are child
blocks and stay readable after uninstall. “Reference this clip on another
page” creates a normal `((UID))` reference. It does not duplicate the clip.

SRT and WebVTT imports show valid cues and per-line diagnostics before writing.
Repeated imports keep the same source/range/text identities and retain edited
existing clips. Cancelled imports keep completed clips; retry is idempotent.

Local recordings are never uploaded. Their full SHA-256 content hash is the
source identity; a renamed copy of the same recording has the same identity.
Browser object URLs remain in memory only. After restarting the extension or
closing the player panel, reselect the file to play saved clips. Closing the
panel disposes every player, aborts pending reads/writes and releases its local
object URLs. An already-started individual Roam write may finish, but no further
write is initiated after cancellation. WebCrypto hashes a complete ArrayBuffer,
so selecting very large local files temporarily uses memory proportional to
file size. Remote URLs containing credentials or signing parameters are
rejected before storage. This plugin provides no paid transcription service.

AB stopping is driven by media events and a short boundary timer, not
sample-accurate audio processing. A busy or suspended browser can delay the
boundary callback. Finite seekable media is required; live streams are refused.

Source audit and test procedure: `docs/upstreams/audio.md` and
`docs/acceptance/audio.md` in the suite.

## Source and build

`extension.js` at the repository root is the artifact Roam Depot loads. It is
built, unminified, from `source/`, which contains this extension's package, the
shared packages it imports, their unit tests and upstream provenance notes
(`source/docs/upstreams/`). To rebuild and compare with `build.json`:

```bash
cd source
npm ci
npx tsc --noEmit
node scripts/build.mjs audio
shasum -a 256 dist/audio/extension.js
```
