import { parseTime, validateRange, type Cue } from './model.ts';
export interface SubtitleResult { cues: Cue[]; errors: { line: number; message: string }[] }

export function requireCurrentPreview(previewText: string, previewSource: string, text: string, sourceId: string): void {
  if (!previewSource || previewText !== text || previewSource !== sourceId) throw new Error('Subtitle preview changed; preview again');
}

function plainCue(text: string): string {
  return text.replace(/<\/?(?:c(?:\.[^>]+)?|v(?:\s+[^>]+)?|lang(?:\s+[^>]+)?|b|i|u|ruby|rt)>/gi, '').replace(/<\d{2}:\d{2}(?::\d{2})?\.\d{3}>/g, '').replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g, entity => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ' })[entity] ?? entity);
}

/** Parse SRT or WebVTT without executing subtitle markup. Overlaps are legitimate. */
export function parseSubtitles(input: string): SubtitleResult {
  const lines = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const cues: Cue[] = [], errors: SubtitleResult['errors'] = [];
  let cursor = 0;
  while (cursor < lines.length) {
    if (!lines[cursor].trim() || /^WEBVTT(?:\s|$)/.test(lines[cursor])) { cursor++; continue; }
    if (/^(NOTE|STYLE|REGION)(?:\s|$)/.test(lines[cursor])) { while (cursor < lines.length && lines[cursor].trim()) cursor++; continue; }
    let line = cursor;
    if (!lines[line].includes('-->') && lines[line + 1]?.includes('-->')) line++;
    const time = lines[line].match(/^\s*(\S+)\s+-->\s+(\S+)(?:\s+.*)?$/);
    if (!time) { errors.push({ line: cursor + 1, message: 'Expected an SRT/WebVTT timestamp range' }); while (cursor < lines.length && lines[cursor].trim()) cursor++; continue; }
    let end = line + 1;
    while (end < lines.length && lines[end].trim()) end++;
    try {
      const start = parseTime(time[1]), stop = parseTime(time[2]); validateRange(start, stop);
      const text = plainCue(lines.slice(line + 1, end).join('\n'));
      if (!text.trim()) throw new Error('Empty subtitle cue');
      cues.push({ start, end: stop, text, line: line + 1 });
    } catch (error) { errors.push({ line: line + 1, message: error instanceof Error ? error.message : String(error) }); }
    cursor = end;
  }
  return { cues, errors };
}
