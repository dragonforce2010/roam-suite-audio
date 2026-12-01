import assert from 'node:assert/strict';
import test from 'node:test';
import type { GraphBlock, GraphPage, RoamClient } from '../packages/core/src/types.ts';
import { AudioRepository, parseClip, scanLibrary } from '../packages/audio/src/repository.ts';
import { importedClip, remoteSource, type AudioClip } from '../packages/audio/src/model.ts';

function fakeRoam() {
  const blocks: GraphBlock[] = [], pages: GraphPage[] = []; let next = 1; let writes = 0;
  const uid = () => `id${String(next++).padStart(7, '0')}`;
  const api: RoamClient = {
    async allPages() { return [...pages]; }, async allBlocks() { return blocks.map(block => ({ ...block })); },
    async getBlock(id) { const block = blocks.find(item => item.uid === id); return block ? { ...block, children: blocks.filter(child => child.parentUid === id).map(child => ({ ...child })) } : undefined; },
    async getPage(title) { return pages.find(page => page.title === title); },
    async ensurePage(title) { let page = pages.find(page => page.title === title); if (!page) { page = { uid: uid(), title }; pages.push(page); writes++; } return page; },
    async createBlock(parentUid, text, order = 'last') { const page = pages.find(page => page.uid === parentUid), parent = blocks.find(block => block.uid === parentUid); const id = uid(); blocks.push({ uid: id, text, parentUid, pageUid: page?.uid ?? parent?.pageUid, pageTitle: page?.title ?? parent?.pageTitle, order: order === 'last' ? blocks.filter(block => block.parentUid === parentUid).length : order }); writes++; return id; },
    async updateBlock(id, text) { blocks.find(block => block.uid === id)!.text = text; writes++; },
    async deleteBlock(id) { const index = blocks.findIndex(block => block.uid === id); if (index >= 0) blocks.splice(index, 1); writes++; },
    async moveBlock() { throw new Error('Not used'); }, async open() {}, todayTitle() { return 'December 1st, 2026'; }, uid,
  };
  return { api, blocks, pages, get writes() { return writes; } };
}
const manual = (sourceId: string, id = 'manual001'): AudioClip => ({ version: 1, id, sourceId, title: 'Clip', start: 1, end: 3 });

test('one source supports clips on different pages; repeated save retains UIDs and notes', async () => {
  const fake = fakeRoam(), repository = new AudioRepository(fake.api), source = { ...await remoteSource('https://example.test/audio.wav', 'Audio'), duration: 8 };
  const first = await repository.save(source, [manual(source.id)], 'Page one', { overwrite: true, note: '手写笔记' });
  const repeat = await repository.save(source, [manual(source.id)], 'Page one', { overwrite: true, note: '手写笔记' });
  assert.equal(first.records[0].uid, repeat.records[0].uid);
  const second = await repository.save(source, [manual(source.id, 'manual002')], 'Page two');
  assert.equal(first.sourceUid, second.sourceUid);
  const library = scanLibrary(fake.blocks); assert.equal(library.sources.length, 1); assert.equal(library.clips.length, 2);
  assert.equal(fake.blocks.filter(block => block.parentUid === first.records[0].uid).length, 1);
});
test('subtitle reimport preserves user-edited metadata and notes instead of overwriting', async () => {
  const fake = fakeRoam(), repository = new AudioRepository(fake.api), source = await remoteSource('https://example.test/a.wav', 'Audio');
  const cue = await importedClip(source.id, { start: 1, end: 2, text: 'Subtitle', line: 1 });
  const saved = await repository.save(source, [cue], 'Page'); const record = saved.records[0];
  const edited = { ...record.clip, title: 'User changed this' };
  await repository.save(source, [edited], 'Page', { overwrite: true, expected: record.clip, note: 'Keep my note' });
  const imported = await repository.save(source, [cue], 'Page'); assert.equal(imported.skipped, 1);
  assert.equal(parseClip((await fake.api.getBlock(record.uid))!.text)!.title, 'User changed this');
  assert.equal(fake.blocks.filter(block => block.parentUid === record.uid).length, 1);
});
test('concurrent saves serialize deduplication and cross-page references reuse a normal block', async () => {
  const fake = fakeRoam(), repository = new AudioRepository(fake.api), source = await remoteSource('https://example.test/a.wav', 'Audio'), clip = manual(source.id);
  const [first, second] = await Promise.all([repository.save(source, [clip], 'Page'), repository.save(source, [clip], 'Page')]);
  assert.equal(first.records[0].uid, second.records[0].uid); assert.equal(scanLibrary(fake.blocks).clips.length, 1);
  const ref = await repository.addReference(first.records[0].uid, 'References');
  assert.equal(await repository.addReference(first.records[0].uid, 'References'), ref);
  assert.equal(fake.blocks.find(block => block.uid === ref)!.text, `((${first.records[0].uid}))`);
});
test('invalid and cancelled imports perform no initial writes; partial cancellation resumes idempotently', async () => {
  const fake = fakeRoam(), repository = new AudioRepository(fake.api), source = { ...await remoteSource('https://example.test/a.wav', 'Audio'), duration: 8 };
  await assert.rejects(repository.save(source, [{ ...manual(source.id), end: 9 }], 'Page'), /duration/); assert.equal(fake.writes, 0);
  const already = new AbortController(); already.abort(); await assert.rejects(repository.save(source, [manual(source.id)], 'Page', { signal: already.signal }), { name: 'AbortError' }); assert.equal(fake.writes, 0);
  const clips = [manual(source.id), manual(source.id, 'manual002')], controller = new AbortController();
  await assert.rejects(repository.save(source, clips, 'Page', { signal: controller.signal, progress: () => controller.abort() }), { name: 'AbortError' });
  assert.equal(scanLibrary(fake.blocks).clips.length, 1);
  const retry = await repository.save(source, clips, 'Page'); assert.equal(retry.created, 1); assert.equal(retry.skipped, 1); assert.equal(scanLibrary(fake.blocks).clips.length, 2);
});
test('concurrent metadata edits are reported while plain handwritten additions survive', async () => {
  const fake = fakeRoam(), repository = new AudioRepository(fake.api), source = await remoteSource('https://example.test/a.wav', 'Audio');
  const first = await repository.save(source, [manual(source.id)], 'Page'); const record = first.records[0];
  fake.blocks.find(block => block.uid === record.uid)!.text += '\nUser annotation';
  const next = await repository.save(source, [{ ...record.clip, end: 4 }], 'Page', { overwrite: true, expected: record.clip });
  assert.match(next.records[0].text, /User annotation/);
  await assert.rejects(repository.save(source, [{ ...record.clip, end: 5 }], 'Page', { overwrite: true, expected: record.clip }), /changed since/);
});

test('single-save cancellation after a read prevents all subsequent writes', async () => {
  const fake = fakeRoam(), repository = new AudioRepository(fake.api), source = await remoteSource('https://example.test/a.wav', 'Audio');
  const controller = new AbortController(); const original = fake.api.allBlocks;
  fake.api.allBlocks = async () => { const blocks = await original(); controller.abort(); return blocks; };
  await assert.rejects(repository.save(source, [manual(source.id)], 'Page', { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(fake.writes, 0);
});

test('cancellation during a permitted write prevents the next write from starting', async () => {
  const fake = fakeRoam(), repository = new AudioRepository(fake.api), source = await remoteSource('https://example.test/a.wav', 'Audio');
  const controller = new AbortController(), original = fake.api.ensurePage;
  fake.api.ensurePage = async title => { const page = await original(title); controller.abort(); return page; };
  await assert.rejects(repository.save(source, [manual(source.id)], 'Page', { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(fake.pages.length, 1); assert.equal(fake.blocks.length, 0);
});

test('cancelled existing-clip edits and references cannot write after their read completes', async () => {
  const fake = fakeRoam(), repository = new AudioRepository(fake.api), source = await remoteSource('https://example.test/a.wav', 'Audio');
  const result = await repository.save(source, [manual(source.id)], 'Page');
  const record = result.records[0], original = fake.api.getBlock, before = fake.writes;
  let controller = new AbortController();
  fake.api.getBlock = async uid => { const block = await original(uid); controller.abort(); return block; };
  await assert.rejects(repository.save(source, [{ ...record.clip, end: 4 }], 'Page', { overwrite: true, expected: record.clip, note: 'Should not be written', signal: controller.signal }), { name: 'AbortError' });
  assert.equal(fake.writes, before);
  controller = new AbortController();
  await assert.rejects(repository.addReference(record.uid, 'Other page', controller.signal), { name: 'AbortError' });
  assert.equal(fake.writes, before);
});

test('queued cancelled saves are skipped and queued inputs retain their submitted values', async () => {
  const fake = fakeRoam(), repository = new AudioRepository(fake.api), source = await remoteSource('https://example.test/a.wav', 'Audio');
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
  const original = fake.api.allBlocks; let firstRead = true;
  fake.api.allBlocks = async () => { if (firstRead) { firstRead = false; await gate; } return original(); };
  const clip = manual(source.id), first = repository.save(source, [clip], 'Page');
  clip.title = 'Changed after submitting';
  const controller = new AbortController();
  const second = assert.rejects(repository.save(source, [manual(source.id, 'manual002')], 'Page', { signal: controller.signal }), { name: 'AbortError' });
  controller.abort(); release(); await first; await second;
  const library = scanLibrary(fake.blocks); assert.equal(library.clips.length, 1); assert.equal(library.clips[0].clip.title, 'Clip');
});

test('note identity follows stored trimmed text and updates do not create unused destination pages', async () => {
  const fake = fakeRoam(), repository = new AudioRepository(fake.api), source = await remoteSource('https://example.test/a.wav', 'Audio');
  const first = await repository.save(source, [manual(source.id)], 'Page', { overwrite: true, note: '  Note text  ' });
  await repository.save(source, [first.records[0].clip], 'Unused destination', { overwrite: true, expected: first.records[0].clip, note: 'Note text' });
  assert.equal(fake.blocks.filter(block => block.parentUid === first.records[0].uid).length, 1);
  assert.equal(fake.pages.some(page => page.title === 'Unused destination'), false);
});
