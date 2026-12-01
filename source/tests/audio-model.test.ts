import assert from 'node:assert/strict';
import test from 'node:test';
import { formatTime, importedClip, localSource, parseTime, publicMediaURL, remoteSource, validateRange } from '../packages/audio/src/model.ts';
import { parseSubtitles } from '../packages/audio/src/subtitles.ts';
import { clipText, parseClip, parseSource, replaceClipMetadata, scanLibrary, sourceText } from '../packages/audio/src/repository.ts';
import { demoWav } from '../packages/audio/src/demo.ts';

test('timestamps support seconds, SRT/VTT fractions and hours without accepting invalid ranges', () => {
  assert.equal(parseTime('01:02:03,125'), 3723.125); assert.equal(parseTime('02:03.250'), 123.25); assert.equal(parseTime('3.5'), 3.5);
  assert.equal(formatTime(3723.125), '01:02:03.125'); assert.equal(formatTime(59.9999), '01:00');
  for (const value of ['-1', '1:99', '1:60:00', 'Infinity', 'abc']) assert.throws(() => parseTime(value));
  assert.throws(() => validateRange(2, 2)); assert.throws(() => validateRange(0, 9, 8)); assert.throws(() => validateRange(NaN, 2));
});
test('remote sources are stable, strip media fragments, and reject credentials before persistence', async () => {
  const first = await remoteSource('https://example.test/audio.mp3?b=2&a=1#t=2,4', 'One');
  const second = await remoteSource('https://example.test/audio.mp3?a=1&b=2', 'Two');
  assert.equal(first.id, second.id); assert.equal(first.url, 'https://example.test/audio.mp3?a=1&b=2');
  for (const url of ['javascript:alert(1)', 'http://example.test/a.wav', 'https://user:password@example.test/a', 'https://example.test/a?token=secret', 'https://example.test/a?X-Amz-Signature=secret']) assert.throws(() => publicMediaURL(url));
  assert.equal(publicMediaURL('http://127.0.0.1:8080/demo.wav'), 'http://127.0.0.1:8080/demo.wav');
});
test('local identity follows complete file bytes rather than its filename', async () => {
  const first = await localSource(new File(['same audio'], 'one.wav', { lastModified: 1 }));
  const renamed = await localSource(new File(['same audio'], 'renamed.wav', { lastModified: 2 }));
  const changed = await localSource(new File(['new recording'], 'one.wav', { lastModified: 1 }));
  assert.equal(first.id, renamed.id); assert.notEqual(first.id, changed.id);
});
test('SRT import preserves multiline text and accepts overlaps; invalid cues have diagnostics', () => {
  const result = parseSubtitles('\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\nFirst line\r\n中文\r\n\r\n2\r\n00:00:02,000 --> 00:00:04,000\r\nSecond\r\n\r\n3\r\n00:00:05,000 --> 00:00:04,000\r\nInvalid');
  assert.equal(result.cues.length, 2); assert.equal(result.errors.length, 1); assert.equal(result.cues[0].text, 'First line\n中文');
  assert.equal(result.cues[1].start, 2);
});
test('WebVTT identifiers, settings, NOTE and STYLE blocks are parsed without executing markup', () => {
  const result = parseSubtitles('WEBVTT\n\nNOTE comment\nignore\n\nSTYLE\n::cue {color:red}\n\ncue-id\n00:01.000 --> 00:03.000 align:start\n<v Speaker><b>Hello</b> &amp; world</v>\n\n00:04.000 --> 00:05.000\n<00:04.200>next');
  assert.deepEqual(result.cues.map(cue => cue.text), ['Hello & world', 'next']); assert.equal(result.errors.length, 0);
});
test('clip and source metadata roundtrip, preserve handwritten content and reject malformed records', async () => {
  const source = await remoteSource('https://example.test/a.wav', '中文 audio');
  assert.deepEqual(parseSource(sourceText(source)), source);
  const clip = { version: 1 as const, id: 'clip00001', sourceId: source.id, sourceUid: 'block0001', start: 1, end: 2, title: 'Original' };
  const text = clipText(clip); assert.deepEqual(parseClip(text), clip);
  const updated = { ...clip, end: 3, title: 'Updated' };
  assert.match(replaceClipMetadata(text, updated), /00:01–00:03: Updated/);
  const custom = 'My handwritten heading\n' + text.split('\n').slice(1).join('\n') + '\nHandwritten body';
  const replaced = replaceClipMetadata(custom, updated); assert.match(replaced, /^My handwritten heading/); assert.match(replaced, /Handwritten body$/);
  const scanned = scanLibrary([{ uid: 'valid0001', text }, { uid: 'broken001', text: 'rps-audio-clip:: {broken}' }]);
  assert.equal(scanned.clips.length, 1); assert.deepEqual(scanned.invalid, ['broken001']);
});
test('subtitle identities are deterministic and distinct across sources and times', async () => {
  const cue = { start: 1, end: 2, text: 'A', line: 1 };
  assert.equal((await importedClip('source01', cue)).id, (await importedClip('source01', cue)).id);
  assert.notEqual((await importedClip('source01', cue)).id, (await importedClip('source02', cue)).id);
  assert.notEqual((await importedClip('source01', cue)).id, (await importedClip('source01', { ...cue, end: 3 })).id);
});
test('stored subtitle metadata preserves macro-looking text without activating it', () => {
  const clip = { version: 1 as const, id: 'clip00001', sourceId: 'source001', title: '{{[[roam/js]]}} <text>', start: 1, end: 2 };
  const text = clipText(clip), metadata = text.split('\n').find(line => line.startsWith('rps-audio-clip::'))!;
  assert.equal(metadata.includes('{{'), false); assert.equal(metadata.includes('[['), false); assert.equal(parseClip(text)!.title, clip.title);
});
test('demo fixture is real bounded PCM audio with a valid WAV header', () => {
  const bytes = demoWav(8), view = new DataView(bytes.buffer);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), 'RIFF'); assert.equal(view.getUint32(24, true), 16000); assert.equal(view.getUint32(40, true), 8 * 16000 * 2); assert.equal(bytes.length, 44 + 8 * 16000 * 2);
  assert.throws(() => demoWav(1000));
});
