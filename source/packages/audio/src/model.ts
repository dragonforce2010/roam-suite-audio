export interface AudioSource {
  version: 1; id: string; kind: 'remote' | 'local'; title: string;
  url?: string; fileName?: string; size?: number; modified?: number; duration?: number;
}
export interface AudioClip {
  version: 1; id: string; sourceId: string; sourceUid?: string;
  title: string; start: number; end: number;
}
export interface Cue { start: number; end: number; text: string; line: number }

export function parseTime(text: string): number {
  const value = text.trim().replace(',', '.');
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d{1,3})?$/.test(value)) throw new Error('Invalid time; use seconds, mm:ss or hh:mm:ss.mmm');
  const parts = value.split(':').map(Number);
  if (parts.length > 1 && parts.at(-1)! >= 60 || parts.length === 3 && parts[1] >= 60) throw new Error('Minutes and seconds must be below 60');
  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  if (!Number.isFinite(seconds)) throw new Error('Time must be finite');
  return seconds;
}
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  const ms = Math.round(seconds * 1000), hours = Math.floor(ms / 3600000), minutes = Math.floor(ms / 60000) % 60, whole = Math.floor(ms / 1000) % 60;
  const fraction = ms % 1000 ? `.${String(ms % 1000).padStart(3, '0')}` : '';
  return `${hours ? `${String(hours).padStart(2, '0')}:` : ''}${String(minutes).padStart(2, '0')}:${String(whole).padStart(2, '0')}${fraction}`;
}
export function validateRange(start: number, end: number, duration?: number): void {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) throw new Error('A clip needs finite times with 0 ≤ start < end');
  if (duration !== undefined && (!Number.isFinite(duration) || duration <= 0 || end > duration + 0.001)) throw new Error('Clip end exceeds the media duration or the media is not seekable');
}
export function clampToClip(time: number, start: number, end: number): number { return Math.max(start, Math.min(end, Number.isFinite(time) ? time : start)); }

export function publicMediaURL(input: string): string {
  let url: URL;
  try { url = new URL(input.trim()); } catch { throw new Error('Use an absolute public HTTPS audio URL or choose a local file'); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) throw new Error('Use HTTPS media or an HTTP localhost test source');
  if (url.username || url.password || [...url.searchParams.keys()].some(key => /token|secret|password|credential|signature|api.?key|authorization|^x-amz-|^x-goog-/i.test(key))) throw new Error('Credential-bearing and signed URLs cannot be saved; choose a stable public URL or a local file');
  url.hash = ''; url.searchParams.sort(); return url.href;
}
export async function digest(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const buffer = bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : new Uint8Array(bytes).buffer;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
export async function remoteSource(url: string, title: string): Promise<AudioSource> {
  const normalized = publicMediaURL(url);
  return { version: 1, id: `url-${await digest(normalized)}`, kind: 'remote', title: title.trim() || new URL(normalized).pathname.split('/').at(-1) || 'Audio', url: normalized };
}
export async function localSource(file: File, signal?: AbortSignal): Promise<AudioSource> {
  // Full content hash prevents two similarly named recordings from sharing clip identities.
  // WebCrypto needs a complete ArrayBuffer; very large selected files consume proportional memory.
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const hash = await digest(bytes);
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  return { version: 1, id: `file-${hash}`, kind: 'local', title: file.name, fileName: file.name, size: file.size, modified: file.lastModified };
}
export async function importedClip(sourceId: string, cue: Cue): Promise<AudioClip> {
  validateRange(cue.start, cue.end);
  return { version: 1, id: `cue-${await digest(`${sourceId}\0${cue.start}\0${cue.end}\0${cue.text}`)}`, sourceId, title: cue.text, start: cue.start, end: cue.end };
}
