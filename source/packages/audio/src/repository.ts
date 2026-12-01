import type { GraphBlock, RoamClient } from '../../core/src/types.ts';
import { digest, formatTime, publicMediaURL, validateRange, type AudioClip, type AudioSource } from './model.ts';
import { requireActive } from './lifecycle.ts';

export interface SourceRecord { uid: string; source: AudioSource; text: string }
export interface ClipRecord { uid: string; clip: AudioClip; text: string; pageTitle?: string }
export interface AudioLibrary { sources: SourceRecord[]; clips: ClipRecord[]; invalid: string[] }
const SOURCE = 'rps-audio-source::';
const CLIP = 'rps-audio-clip::';
// JSON remains exactly reversible while strings cannot introduce Roam macros/references.
function metadata(value: unknown): string { return JSON.stringify(value).replace(/"(?:\\.|[^"\\])*"/g, token => token.replace(/[{}\[\]<>]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)); }
const readable = (value: string) => value.replace(/\n/g, ' ').replace(/[{}\[\]`]/g, char => `\\${char}`);

function readProperty(text: string, prefix: string): unknown {
  const lines = text.split('\n').filter(line => line.startsWith(prefix));
  if (lines.length !== 1) throw new Error('Expected one metadata line');
  return JSON.parse(lines[0].slice(prefix.length).trim());
}
function id(value: unknown): value is string { return typeof value === 'string' && /^[a-zA-Z0-9_-]{8,100}$/.test(value); }
function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function sameClip(a: AudioClip | undefined, b: AudioClip): boolean { return !!a && a.version === b.version && a.id === b.id && a.sourceId === b.sourceId && a.sourceUid === b.sourceUid && a.title === b.title && a.start === b.start && a.end === b.end; }

export function parseSource(text: string): AudioSource | undefined {
  if (!text.split('\n').some(line => line.startsWith(SOURCE))) return undefined;
  const value = readProperty(text, SOURCE);
  if (!object(value) || value.version !== 1 || !id(value.id) || typeof value.title !== 'string' || !['remote', 'local'].includes(String(value.kind))) throw new Error('Invalid audio-source metadata');
  if (value.kind === 'remote') {
    if (typeof value.url !== 'string') throw new Error('Missing audio URL');
    return { version: 1, id: value.id, kind: 'remote', title: value.title, url: publicMediaURL(value.url), ...(typeof value.duration === 'number' && value.duration > 0 ? { duration: value.duration } : {}) };
  }
  if (typeof value.fileName !== 'string' || typeof value.size !== 'number' || value.size < 0 || typeof value.modified !== 'number') throw new Error('Invalid local audio metadata');
  return { version: 1, id: value.id, kind: 'local', title: value.title, fileName: value.fileName, size: value.size, modified: value.modified, ...(typeof value.duration === 'number' && value.duration > 0 ? { duration: value.duration } : {}) };
}
export function parseClip(text: string): AudioClip | undefined {
  if (!text.split('\n').some(line => line.startsWith(CLIP))) return undefined;
  const value = readProperty(text, CLIP);
  if (!object(value) || value.version !== 1 || !id(value.id) || !id(value.sourceId) || typeof value.title !== 'string' || typeof value.start !== 'number' || typeof value.end !== 'number') throw new Error('Invalid audio-clip metadata');
  validateRange(value.start, value.end);
  if (value.sourceUid !== undefined && (typeof value.sourceUid !== 'string' || !/^[a-zA-Z0-9_-]{9}$/.test(value.sourceUid))) throw new Error('Invalid source block UID');
  return { version: 1, id: value.id, sourceId: value.sourceId, sourceUid: value.sourceUid as string | undefined, title: value.title, start: value.start, end: value.end };
}
export function sourceText(source: AudioSource): string { return `Audio: ${readable(source.title)}\n${SOURCE} ${metadata(source)}`; }
export function clipText(clip: AudioClip): string { return `Audio clip ${formatTime(clip.start)}–${formatTime(clip.end)}: ${readable(clip.title)}\n${clip.sourceUid ? `source:: ((${clip.sourceUid}))\n` : ''}${CLIP} ${metadata(clip)}`; }
export function replaceClipMetadata(original: string, clip: AudioClip): string {
  const lines = original.split('\n'), previous = parseClip(original);
  const previousHeading = previous ? clipText(previous).split('\n')[0] : '';
  return lines.map((line, index) => line.startsWith(CLIP) ? `${CLIP} ${metadata(clip)}`
    : index === 0 && line === previousHeading ? clipText(clip).split('\n')[0]
    : previous?.sourceUid && line === `source:: ((${previous.sourceUid}))` ? `source:: ((${clip.sourceUid}))` : line).join('\n');
}
export function scanLibrary(blocks: GraphBlock[]): AudioLibrary {
  const library: AudioLibrary = { sources: [], clips: [], invalid: [] };
  const seen = new Set<string>();
  for (const block of blocks) {
    if (seen.has(block.uid)) continue;
    seen.add(block.uid);
    try {
      const source = parseSource(block.text), clip = parseClip(block.text);
      if (source) library.sources.push({ uid: block.uid, source, text: block.text });
      if (clip) library.clips.push({ uid: block.uid, clip, text: block.text, pageTitle: block.pageTitle });
    } catch { library.invalid.push(block.uid); }
  }
  return library;
}

export interface SaveOptions { overwrite?: boolean; expected?: AudioClip; note?: string; sourcePage?: string; signal?: AbortSignal; progress?: (done: number, total: number) => void }
export interface SaveResult { sourceUid: string; records: ClipRecord[]; created: number; updated: number; skipped: number }

/** All calls from this extension instance serialize: duplicate clicks cannot create duplicate clip blocks. */
export class AudioRepository {
  private roam: RoamClient;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(roam: RoamClient) { this.roam = roam; }
  async load(): Promise<AudioLibrary> { return scanLibrary(await this.roam.allBlocks()); }
  save(source: AudioSource, clips: AudioClip[], pageTitle: string, options: SaveOptions = {}): Promise<SaveResult> {
    const inputs = { source: { ...source }, clips: clips.map(clip => ({ ...clip })), options: { ...options, expected: options.expected ? { ...options.expected } : undefined, note: options.note?.trim() } };
    const run = this.queue.then(() => this.write(inputs.source, inputs.clips, pageTitle, inputs.options)); this.queue = run.catch(() => {}); return run;
  }
  addReference(clipUid: string, pageTitle: string, signal?: AbortSignal): Promise<string> {
    const run = this.queue.then(async () => {
      requireActive(signal);
      if (!/^[a-zA-Z0-9_-]{9}$/.test(clipUid)) throw new Error('Invalid clip UID');
      if (!pageTitle.trim()) throw new Error('Choose a destination page');
      const block = await this.roam.getBlock(clipUid); requireActive(signal); if (!block || !parseClip(block.text)) throw new Error('Audio clip no longer exists');
      const page = await this.roam.ensurePage(pageTitle.trim()); requireActive(signal); const text = `((${clipUid}))`;
      const existing = (await this.roam.allBlocks()).find(item => item.pageUid === page.uid && item.text.trim() === text);
      requireActive(signal);
      return existing?.uid ?? await this.roam.createBlock(page.uid, text);
    }); this.queue = run.catch(() => {}); return run;
  }
  private async write(source: AudioSource, clips: AudioClip[], pageTitle: string, options: SaveOptions): Promise<SaveResult> {
    const check = () => requireActive(options.signal);
    check(); if (!pageTitle.trim()) throw new Error('Choose a destination page');
    if (options.sourcePage !== undefined && !options.sourcePage.trim()) throw new Error('Choose a destination page');
    if (!clips.length) throw new Error('Choose at least one clip');
    // Validate every input before performing any write.
    parseSource(sourceText(source));
    for (const clip of clips) { parseClip(clipText(clip)); if (clip.sourceId !== source.id) throw new Error('Clip belongs to a different audio source'); validateRange(clip.start, clip.end, source.duration); }
    const blocks = await this.roam.allBlocks(); check(); const library = scanLibrary(blocks);
    const existing = new Map<string, ClipRecord>();
    for (const record of library.clips) { if (existing.has(record.clip.id)) throw new Error('Duplicate clip IDs require manual review'); existing.set(record.clip.id, record); }
    const sources = library.sources.filter(item => item.source.id === source.id);
    if (sources.length > 1) throw new Error('Duplicate audio-source IDs require manual review');
    let savedSource = sources[0];
    if (savedSource && (savedSource.source.kind !== source.kind || savedSource.source.url !== source.url || savedSource.source.size !== source.size)) throw new Error('Audio-source identity conflicts with saved metadata');
    for (const clip of clips) if (existing.has(clip.id) && existing.get(clip.id)!.clip.sourceId !== source.id) throw new Error('Clip identity conflicts with a different source');
    if (!savedSource) {
      check(); const page = await this.roam.ensurePage((options.sourcePage ?? 'Audio sources').trim()); check();
      const text = sourceText(source), uid = await this.roam.createBlock(page.uid, text); check(); savedSource = { uid, source, text };
    }
    let targetUid: string | undefined;
    const result: SaveResult = { sourceUid: savedSource.uid, records: [], created: 0, updated: 0, skipped: 0 };
    for (let index = 0; index < clips.length; index++) {
      check(); const clip = { ...clips[index], sourceUid: savedSource.uid }; let record = existing.get(clip.id);
      if (record) {
        if (record.clip.sourceId !== source.id) throw new Error('Clip identity conflicts with a different source');
        if (options.overwrite) {
          const live = await this.roam.getBlock(record.uid); check(); if (!live) throw new Error('Clip was removed; reload the library');
          const current = parseClip(live.text);
          if (options.expected && !sameClip(current, options.expected)) throw new Error('Clip changed since loading; reload before editing');
          const text = replaceClipMetadata(live.text, clip);
          if (text !== live.text) { check(); await this.roam.updateBlock(record.uid, text); check(); result.updated++; }
          else result.skipped++;
          record = { uid: record.uid, clip, text, pageTitle: record.pageTitle };
        } else result.skipped++;
      } else {
        if (!targetUid) { check(); targetUid = (await this.roam.ensurePage(pageTitle.trim())).uid; check(); }
        const text = clipText(clip); check(); const uid = await this.roam.createBlock(targetUid, text); check();
        record = { uid, clip, text, pageTitle }; existing.set(clip.id, record); result.created++;
      }
      if (options.note?.trim() && clips.length === 1) {
        const normalizedNote = options.note.trim();
        const noteID = `rps-audio-note-id:: ${await digest(`${clip.id}\0${normalizedNote}`)}`; check();
        const current = await this.roam.getBlock(record.uid); check();
        const sameNote = current?.children?.some(child => child.text.split('\n').includes(noteID)
          || child.text.replace(/(?:^|\n)rps-audio-note-id::[^\n]*/g, '').trim() === normalizedNote);
        if (!sameNote) { check(); await this.roam.createBlock(record.uid, `${normalizedNote}\n${noteID}`); check(); }
      }
      result.records.push(record); options.progress?.(index + 1, clips.length);
      check();
    }
    return result;
  }
}
