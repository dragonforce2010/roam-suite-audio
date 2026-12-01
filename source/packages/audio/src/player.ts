import { clampToClip, validateRange } from './model.ts';
export interface MediaPort extends EventTarget {
  src: string; currentTime: number; duration: number; readyState: number; paused: boolean; ended: boolean; playbackRate: number;
  currentSrc?: string;
  error: { code: number } | null;
  play(): Promise<void>; pause(): void; load(): void; removeAttribute?(name: string): void;
}
export interface PlayerSnapshot { state: 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'ended' | 'error'; time: number; duration?: number; warning?: 'seek-clamped'; error?: string }
export interface Scheduler { set(fn: () => void, delay: number): number; clear(id: number): void }
const browserScheduler: Scheduler = { set: (fn, delay) => Number(setTimeout(fn, delay)), clear: id => clearTimeout(id) };

export class PlaybackCoordinator {
  private players = new Set<ClipPlayer>();
  add(player: ClipPlayer): () => void { this.players.add(player); return () => this.players.delete(player); }
  activate(player: ClipPlayer): void { for (const other of this.players) if (other !== player) other.pause(); }
  dispose(): void { for (const player of [...this.players]) player.dispose(); this.players.clear(); }
}

export class ClipPlayer {
  private media: MediaPort;
  private coordinator: PlaybackCoordinator;
  private report: (value: PlayerSnapshot) => void;
  private scheduler: Scheduler;
  private timer: number | undefined;
  private loadingTimer: number | undefined;
  private generation = 0;
  private disposed = false;
  private correcting = false;
  private range: { start: number; end: number } | undefined;
  private loop = false;
  private current: PlayerSnapshot = { state: 'idle', time: 0 };
  private detach: () => void;
  private listeners: [string, EventListener][] = [];

  constructor(media: MediaPort, coordinator: PlaybackCoordinator, report: (value: PlayerSnapshot) => void, scheduler: Scheduler = browserScheduler) {
    this.media = media; this.coordinator = coordinator; this.report = report; this.scheduler = scheduler; this.detach = coordinator.add(this);
    this.on('loadedmetadata', () => { if (!this.currentResource() || this.media.readyState < 1) return; this.stopLoadingTimer(); try { this.validateLoaded(); if (this.range) this.correct(clampToClip(this.media.currentTime, this.range.start, this.range.end)); this.emit('ready'); } catch (error) { this.fail(error); } });
    this.on('durationchange', () => { if (this.media.readyState >= 1) { try { this.validateLoaded(); } catch (error) { this.fail(error); } } });
    this.on('play', () => {
      if (!this.range || !this.media.src) { this.pause(); this.fail('Choose a source and valid clip range first'); return; }
      try { this.validateLoaded(); } catch (error) { this.fail(error); return; }
      this.coordinator.activate(this); this.boundary(); if (!this.media.paused) { this.emit('playing'); this.schedule(); }
    });
    this.on('pause', () => { this.generation++; this.stopTimer(); if (this.current.state !== 'error' && this.current.state !== 'ended') this.emit('paused'); });
    this.on('seeking', () => { if (!this.range || this.correcting) return; const next = clampToClip(this.media.currentTime, this.range.start, this.range.end); if (next !== this.media.currentTime) { this.correct(next); this.emit(this.media.paused ? 'paused' : 'playing', 'seek-clamped'); } this.boundary(); });
    this.on('timeupdate', () => { this.boundary(); if (this.current.state !== 'error') this.emit(this.media.paused ? this.current.state : 'playing'); });
    this.on('ratechange', () => this.schedule());
    this.on('ended', () => { if (this.loop && this.range) { const generation = this.generation; this.correct(this.range.start); void this.media.play().catch(error => { if (generation === this.generation) this.fail(error); }); } else { this.stopTimer(); this.emit('ended'); } });
    this.on('error', () => this.fail(`Audio unavailable or unsupported (media error ${this.media.error?.code ?? 'unknown'})`));
    this.on('waiting', () => { this.stopTimer(); this.emit('loading'); });
    this.on('playing', () => { if (!this.media.paused && this.range) { this.emit('playing'); this.schedule(); } });
  }
  get snapshot(): PlayerSnapshot { return { ...this.current }; }
  get duration(): number | undefined { return this.currentResource() && !this.media.error && this.media.readyState >= 1 && Number.isFinite(this.media.duration) && this.media.duration > 0 ? this.media.duration : undefined; }
  setSource(url: string): void { if (this.disposed) return; this.generation++; this.pause(); this.stopLoadingTimer(); this.range = undefined; this.media.src = url; this.media.load(); this.emit('loading'); this.loadingTimer = this.scheduler.set(() => { this.loadingTimer = undefined; this.fail('Audio unavailable: metadata loading timed out'); }, 15000); }
  clearSource(): void { if (this.disposed) return; this.generation++; this.pause(); this.stopLoadingTimer(); this.range = undefined; this.media.removeAttribute?.('src'); this.media.load(); this.emit('idle'); }
  setRange(start: number, end: number, loop = this.loop): void {
    if (this.disposed) throw new Error('The player is disposed');
    validateRange(start, end, this.media.readyState >= 1 ? this.duration ?? Infinity : undefined);
    this.range = { start, end }; this.loop = loop;
    if (this.media.readyState >= 1) { this.correct(clampToClip(this.media.currentTime, start, end)); if (!this.media.paused) this.boundary(); }
    this.emit(this.media.readyState >= 1 ? this.media.currentTime >= end && this.media.paused ? 'ended' : this.media.paused ? 'ready' : 'playing' : 'loading'); this.schedule();
  }
  setLoop(loop: boolean): void { this.loop = loop; }
  seek(time: number): void { if (this.disposed || !this.range) throw new Error('Choose a clip range first'); this.validateLoaded(); this.correct(clampToClip(time, this.range.start, this.range.end)); this.boundary(); if (this.media.currentTime < this.range.end) this.emit(this.media.paused ? 'paused' : 'playing'); }
  async play(): Promise<void> {
    if (this.disposed || !this.media.src || !this.range) throw new Error('Choose a source and clip range first');
    this.validateLoaded();
    if (this.media.currentTime < this.range.start || this.media.currentTime >= this.range.end) this.correct(this.range.start);
    const generation = this.generation; this.coordinator.activate(this);
    try { await this.media.play(); if (this.disposed || generation !== this.generation) return; this.emit('playing'); this.schedule(); }
    catch (error) { if (this.disposed || generation !== this.generation) return; this.fail(error); throw error; }
  }
  pause(): void { this.generation++; this.stopTimer(); this.media.pause(); if (!this.disposed && this.current.state !== 'error') this.emit('paused'); }
  dispose(): void { if (this.disposed) return; this.disposed = true; this.generation++; this.stopTimer(); this.stopLoadingTimer(); this.media.pause(); for (const [event, handler] of this.listeners) this.media.removeEventListener(event, handler); this.listeners = []; this.detach(); this.media.removeAttribute?.('src'); this.media.load(); }
  private validateLoaded(): void { if (this.media.readyState < 1) throw new Error('Audio metadata is still loading'); if (!this.duration) throw new Error('Media has no finite seekable duration'); if (this.range) validateRange(this.range.start, this.range.end, this.duration); }
  private currentResource(): boolean { return !this.media.currentSrc || this.media.currentSrc === this.media.src; }
  private on(event: string, handler: () => void): void { const listener: EventListener = handler; this.listeners.push([event, listener]); this.media.addEventListener(event, listener); }
  private correct(time: number): void { this.correcting = true; try { this.media.currentTime = time; } finally { this.correcting = false; } }
  private boundary(): void {
    if (!this.range || this.disposed) return;
    if (this.media.currentTime < this.range.start) this.correct(this.range.start);
    if (this.media.currentTime >= this.range.end) {
      if (this.loop && !this.media.paused) { this.correct(this.range.start); this.schedule(); }
      else { this.media.pause(); this.stopTimer(); this.correct(this.range.end); this.emit('ended'); }
    }
  }
  private schedule(): void {
    this.stopTimer(); if (this.disposed || this.media.paused || !this.range) return;
    const remaining = (this.range.end - this.media.currentTime) / Math.max(0.1, this.media.playbackRate) * 1000;
    this.timer = this.scheduler.set(() => { this.timer = undefined; this.boundary(); this.schedule(); }, Math.max(10, Math.min(100, remaining)));
  }
  private stopTimer(): void { if (this.timer !== undefined) { this.scheduler.clear(this.timer); this.timer = undefined; } }
  private stopLoadingTimer(): void { if (this.loadingTimer !== undefined) { this.scheduler.clear(this.loadingTimer); this.loadingTimer = undefined; } }
  private emit(state: PlayerSnapshot['state'], warning?: PlayerSnapshot['warning']): void { if (this.disposed) return; this.current = { state, time: this.media.currentTime || 0, duration: this.duration, warning }; this.report(this.snapshot); }
  private fail(error: unknown): void { if (this.disposed) return; this.stopTimer(); this.stopLoadingTimer(); this.media.pause(); this.current = { state: 'error', time: this.media.currentTime || 0, duration: this.duration, error: error instanceof Error ? error.message : String(error) }; this.report(this.snapshot); }
}
