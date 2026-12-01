# B5 audio source audit

Inspected on 2026-12-01:

- Repository: https://github.com/tinpotnick/logseq-audiosnippet-plugin
- Default branch read: `main`.
- Fixed commit: `38084575a0e7e68eb1174de4cc14a39520c9858e`.
- Commit date: 2025-07-30. The [v0.1.4 release](https://github.com/tinpotnick/logseq-audiosnippet-plugin/releases/tag/v0.1.4) points at this commit; its `package.json` still reports `0.1.2`, so that package field is not used to infer the current release.
- License: MIT, copyright Nick Knight, 2025. Full notice retained in `packages/audio/licenses/logseq-audiosnippet-MIT.txt`.
- Files read in full: `src/index.js`, `src/index.html`, `package.json`, `README.md`, `LICENSE`. No test/spec files or test command are present at the pinned revision.

The upstream uses one plugin-owned `<audio>` element, resolves an audio URL
from nearby source blocks and their block references, and handles start/stop
timestamps from renderer macros. The Roam port uses a new typed controller and
ordinary Roam metadata; no Logseq DOM selectors, renderer macros, `file://`
graph paths or global inline event templates are copied.

Relevant issue/release investigation:

- [Issue 8](https://github.com/tinpotnick/logseq-audiosnippet-plugin/issues/8)
  reports timestamp links that do not start playback. The port surfaces media
  failures, metadata timeouts and browser play rejections, and its acceptance
  requires advancing actual playback time, not just rendering a link.
- [Issue 9](https://github.com/tinpotnick/logseq-audiosnippet-plugin/issues/9)
  requests subtitle-based timestamp navigation. The port accepts local SRT and
  WebVTT directly, including multiline cues and per-line diagnostics, without
  requiring Whisper or an external transcription subscription.
- [Merged PR 7](https://github.com/tinpotnick/logseq-audiosnippet-plugin/pull/7)
  moves away from host DOM audio discovery. This port owns each audio element
  and coordinates its players without querying or modifying Roam's players.

No new runtime dependencies are needed. Native HTMLAudioElement, WebCrypto,
File/Object URL and the shared Roam API are used. The small WAV demo generator
is original test-fixture code and generates an audible PCM tone locally;
there is no bundled third-party recording or remote upload.

Identity and preservation decisions:

- Remote source ID hashes the normalized public URL, excluding media fragments.
- Local source ID hashes the complete selected file. Filenames and temporary
  blob URLs are not identities; blob URLs are never persisted.
- Manual clip IDs are stable across edits. Imported cue IDs hash source, start,
  end and original text. Reimport skips existing IDs, retaining manual changes.
- Mutations are serialized in one extension instance. Source/clip duplicates
  are surfaced for review. Notes are append-only, deduplicated child blocks.
- Metadata is versioned JSON on ordinary block lines. Macro-looking text in
  metadata is Unicode-escaped and roundtrips without turning into Roam macros.
- Updates preserve non-managed block text and notes; a changed managed clip
  record is treated as a conflict. Cross-page references use normal block UIDs.

Limits are explicit: finite seekable media only, local file reselection after
restart, no sample-accurate audio DSP, and proportional temporary memory for
full-content hashing. Real media format support follows the user's browser.
