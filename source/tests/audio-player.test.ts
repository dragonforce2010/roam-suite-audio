import assert from 'node:assert/strict';
import test from 'node:test';
import { ClipPlayer, PlaybackCoordinator, type Scheduler } from '../packages/audio/src/player.ts';

class FakeMedia extends EventTarget {
  src = ''; currentTime = 0; duration = 8; readyState = 0; paused = true; ended = false; playbackRate = 1; error: { code: number } | null = null;
  async play() { this.paused = false; this.dispatchEvent(new Event('play')); this.dispatchEvent(new Event('playing')); }
  pause() { const playing = !this.paused; this.paused = true; if (playing) this.dispatchEvent(new Event('pause')); }
  load() { this.readyState = 0; }
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  metadata() { this.readyState = 1; this.dispatchEvent(new Event('loadedmetadata')); }
}
class FakeScheduler implements Scheduler {
  next = 1; jobs = new Map<number, { fn: () => void; delay: number }>();
  set(fn: () => void, delay: number) { const id = this.next++; this.jobs.set(id, { fn, delay }); return id; }
  clear(id: number) { this.jobs.delete(id); }
  once() { const first = this.jobs.entries().next().value; if (first) { this.jobs.delete(first[0]); first[1].fn(); } }
}
function fixture(coordinator = new PlaybackCoordinator()) {
  const media = new FakeMedia(), scheduler = new FakeScheduler(), player = new ClipPlayer(media, coordinator, () => {}, scheduler);
  player.setSource('https://example.test/audio.wav'); player.setRange(2, 4); media.metadata();
  return { media, scheduler, player, coordinator };
}
test('A–B playback pauses at B and clamps manual seeking outside either bound', async () => {
  const { player, media } = fixture(); await player.play(); assert.equal(media.currentTime, 2);
  media.currentTime = 0; media.dispatchEvent(new Event('seeking')); assert.equal(media.currentTime, 2);
  media.currentTime = 5; media.dispatchEvent(new Event('timeupdate')); assert.equal(media.currentTime, 4); assert.equal(media.paused, true); assert.equal(player.snapshot.state, 'ended');
  await player.play(); assert.equal(media.currentTime, 2); player.dispose();
});
test('looping restarts at A while retaining playback', async () => {
  const { player, media } = fixture(); player.setLoop(true); await player.play(); media.currentTime = 4.02; media.dispatchEvent(new Event('timeupdate'));
  assert.equal(media.currentTime, 2); assert.equal(media.paused, false); player.dispose();
});
test('only one coordinated player plays at a time, including native control play events', async () => {
  const coordinator = new PlaybackCoordinator(), first = fixture(coordinator), second = fixture(coordinator);
  await first.player.play(); assert.equal(first.media.paused, false); await second.media.play(); assert.equal(first.media.paused, true); assert.equal(second.media.paused, false); coordinator.dispose();
  assert.equal(second.media.paused, true); assert.equal(first.media.src, '');
});
test('unavailable media and out-of-duration ranges report errors', () => {
  const { player, media } = fixture(); assert.throws(() => player.setRange(1, 9), /duration/);
  media.error = { code: 4 }; media.dispatchEvent(new Event('error')); assert.equal(player.snapshot.state, 'error'); assert.match(player.snapshot.error!, /unavailable/); player.dispose();
});
test('metadata timeout is cancelled after loading; disposal clears timers and detaches events', async () => {
  const { player, media, scheduler } = fixture(); assert.equal(scheduler.jobs.size, 0); await player.play(); assert.equal(scheduler.jobs.size, 1);
  player.dispose(); assert.equal(scheduler.jobs.size, 0); const previous = player.snapshot; media.dispatchEvent(new Event('error')); assert.deepEqual(player.snapshot, previous);
  const pending = new FakeMedia(), timers = new FakeScheduler(), waiting = new ClipPlayer(pending, new PlaybackCoordinator(), () => {}, timers);
  waiting.setSource('https://example.test/never.wav'); timers.once(); assert.match(waiting.snapshot.error!, /timed out/); waiting.dispose();
});

test('range setup waits for HAVE_METADATA and does not expose a previous duration', () => {
  const media = new FakeMedia(), scheduler = new FakeScheduler(); let time = 0;
  Object.defineProperty(media, 'currentTime', { get: () => time, set: value => { if (media.readyState < 1) throw new Error('Cannot seek before metadata'); time = value; } });
  const player = new ClipPlayer(media, new PlaybackCoordinator(), () => {}, scheduler);
  player.setSource('https://example.test/new.wav');
  assert.equal(player.duration, undefined); player.setRange(2, 4); assert.equal(time, 0);
  media.metadata(); assert.equal(time, 2); assert.equal(player.duration, 8); player.dispose();
});

test('stale metadata, clear and dispose cannot revive playback or timers', () => {
  const media = Object.assign(new FakeMedia(), { currentSrc: 'https://example.test/old.wav' });
  const scheduler = new FakeScheduler(), player = new ClipPlayer(media, new PlaybackCoordinator(), () => {}, scheduler);
  player.setSource('https://example.test/new.wav'); media.metadata();
  assert.equal(player.duration, undefined); assert.equal(player.snapshot.state, 'loading');
  media.currentSrc = media.src; media.metadata(); assert.equal(player.snapshot.state, 'ready');
  player.clearSource(); assert.equal(player.snapshot.state, 'idle'); assert.equal(scheduler.jobs.size, 0); assert.equal(player.duration, undefined);
  player.dispose(); player.setSource('https://example.test/revive.wav'); assert.equal(media.src, ''); assert.equal(scheduler.jobs.size, 0);
});

test('seek to B reports ended and shrinking an active range stops immediately', async () => {
  const { player, media } = fixture(); await player.play(); player.seek(4);
  assert.equal(player.snapshot.state, 'ended'); assert.equal(media.paused, true);
  await player.play(); media.currentTime = 3.9; player.setRange(2, 3);
  assert.equal(media.currentTime, 3); assert.equal(media.paused, true); assert.equal(player.snapshot.state, 'ended'); player.dispose();
});

test('a rejected old play promise does not mark a newly selected source as failed', async () => {
  const { player, media } = fixture(); let reject!: (error: Error) => void;
  media.play = () => new Promise<void>((_resolve, fail) => { reject = fail; });
  const pending = player.play(); player.setSource('https://example.test/new.wav'); reject(new Error('old source failed'));
  await pending; media.metadata(); assert.equal(player.snapshot.state, 'ready'); player.dispose();
});
