import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioPanelScope, releaseAudioURLs, requireActive } from '../packages/audio/src/lifecycle.ts';
import { localSource } from '../packages/audio/src/model.ts';
import { requireCurrentPreview } from '../packages/audio/src/subtitles.ts';
import { scanLibrary, sourceText } from '../packages/audio/src/repository.ts';

test('new source/file selection supersedes older asynchronous results and close invalidates every read', () => {
  const scope = new AudioPanelScope();
  const first = scope.begin('source'), second = scope.begin('source');
  assert.equal(scope.current('source', first), false); assert.equal(scope.current('source', second), true);
  const subtitles = scope.begin('subtitle-file'); scope.begin('subtitle-file');
  assert.equal(scope.current('subtitle-file', subtitles), false);
  scope.dispose(); assert.equal(scope.current('source', second), false); assert.throws(() => requireActive(scope.signal), { name: 'AbortError' });
});

test('closing during file fingerprinting discards the result before it can create an object URL', async () => {
  let release!: (buffer: ArrayBuffer) => void;
  const file = new File(['audio'], 'recording.wav');
  file.arrayBuffer = () => new Promise(resolve => { release = resolve; });
  const controller = new AbortController(), pending = localSource(file, controller.signal);
  controller.abort(); release(new Uint8Array([1, 2]).buffer);
  await assert.rejects(pending, { name: 'AbortError' });
});

test('subtitle preview must match both current text and current audio source', () => {
  assert.doesNotThrow(() => requireCurrentPreview('cue', 'source-a', 'cue', 'source-a'));
  assert.throws(() => requireCurrentPreview('cue', 'source-a', 'changed', 'source-a'), /preview again/);
  assert.throws(() => requireCurrentPreview('cue', 'source-a', 'cue', 'source-b'), /preview again/);
  assert.throws(() => requireCurrentPreview('', '', '', 'source-a'), /preview again/);
});

test('duplicate query rows for one physical source do not become duplicate identities', () => {
  const source = { version: 1 as const, id: 'source001', kind: 'remote' as const, title: 'Source', url: 'https://example.test/a.wav' };
  const block = { uid: 'block0001', text: sourceText(source) };
  assert.equal(scanLibrary([block, block]).sources.length, 1);
});

test('closing releases each local object URL once and repeated cleanup is harmless', () => {
  const urls = new Map([['one', 'blob:one'], ['renamed', 'blob:one'], ['two', 'blob:two']]);
  const released: string[] = [];
  releaseAudioURLs(urls, url => released.push(url)); releaseAudioURLs(urls, url => released.push(url));
  assert.deepEqual(released, ['blob:one', 'blob:two']); assert.equal(urls.size, 0);
});
