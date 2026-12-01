import { definePlugin } from '../../core/src/index.ts';
import type { PluginContext } from '../../core/src/types.ts';
import { ClipPlayer, PlaybackCoordinator, type PlayerSnapshot } from './player.ts';
import { AudioRepository, type AudioLibrary, type ClipRecord } from './repository.ts';
import { formatTime, importedClip, localSource, parseTime, remoteSource, validateRange, type AudioClip, type AudioSource } from './model.ts';
import { parseSubtitles, requireCurrentPreview, type SubtitleResult } from './subtitles.ts';
import { demoWav } from './demo.ts';
import { AudioPanelScope, releaseAudioURLs } from './lifecycle.ts';

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, text = ''): HTMLElementTagNameMap[K] => { const node = document.createElement(tag); node.textContent = text; return node; };
const css = `.rps-audio input:not([type=checkbox]),.rps-audio textarea{border:1px solid #8886;border-radius:4px;padding:6px;background:Canvas;color:CanvasText;box-sizing:border-box;max-width:100%}.rps-audio button{margin:4px;padding:6px 10px;cursor:pointer}.rps-audio button:disabled{opacity:.55;cursor:default}.rps-audio label{display:inline-block;margin:5px 8px 5px 0}.rps-audio .rps-audio-wide{display:block;width:100%}.rps-audio .rps-audio-status{white-space:pre-wrap;min-height:1.4em}.rps-audio :focus-visible{outline:2px solid #427bd2;outline-offset:2px}.rps-audio details{padding:5px;border-bottom:1px solid #8884}.rps-audio li{margin:5px 0}`;
function describeError(ctx: PluginContext, error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const translations: [RegExp, string][] = [
    [/metadata is still loading/, '音频元数据仍在加载，请稍后再试。'], [/finite seekable duration|not seekable/, '音频没有可定位的有限时长。直播流暂不支持。'],
    [/end exceeds/, '片段结束时间超出音频时长。'], [/0 ≤ start < end/, '时间范围必须满足 0 ≤ 开始时间 < 结束时间。'], [/Invalid time|below 60|Time must/, '时间格式无效，请用秒数或 时:分:秒.毫秒。'],
    [/Credential-bearing|signed URLs/, '链接包含凭据或签名参数，不能存入笔记；请选择稳定公开链接或本地文件。'], [/HTTPS|absolute public/, '请输入公开 HTTPS 音频链接，或选择本地文件。'],
    [/changed since loading/, '片段已被其他操作修改，请刷新后重新编辑。'], [/Duplicate.*IDs|identity conflicts/, '检测到重复或冲突的来源标识，请先检查已有笔记。'],
    [/source and clip range|source and valid/, '请先选择音频并设置有效的片段范围。'], [/Choose a destination page/, '请填写目标页面。'], [/Choose at least one clip/, '请至少选择一个片段。'],
    [/Audio unavailable|not supported|NotSupportedError/, '音频不可用、网络失败或浏览器不支持此格式。'], [/not allowed|NotAllowedError|user.*interact/i, '浏览器未允许播放，请点击播放按钮重试。'],
    [/no longer exists|removed/, '来源块已被移除，请刷新片段库。'],
    [/Save a clip before/, '请先保存片段，再创建引用。'],
    [/Preview.*again|preview.*changed/i, '音频或字幕已变化，请重新预览字幕后导入。'],
    [/Cancelled|AbortError/, '操作已取消。已完成的写入会保留，后续写入已停止。'],
  ];
  const translation = translations.find(([pattern]) => pattern.test(text));
  return ctx.t(translation?.[1] ?? `操作失败：${text}`, text);
}

interface Services { repository: AudioRepository; coordinator: PlaybackCoordinator; localURLs: Map<string, string> }

function openPlayer(ctx: PluginContext, services: Services, initial?: { record: ClipRecord; source: AudioSource }): void {
  ctx.openPanel('音频片段与笔记', 'Audio snippets and notes', body => {
    body.classList.add('rps-audio'); const style = element('style'); style.textContent = css; body.append(style);
    const action = (zh: string, en: string, fn: () => void) => { const node = element('button', ctx.t(zh, en)); node.type = 'button'; node.onclick = fn; return node; };
    const field = (zh: string, en: string, value = '', wide = false) => { const label = element('label', ctx.t(zh, en)), input = element('input'); input.value = value; input.type = 'text'; if (wide) { input.className = 'rps-audio-wide'; label.className = 'rps-audio-wide'; } label.append(input); body.append(label); return input; };
    const remote = field('公开音频 URL', 'Public audio URL', '', true), sourceTitle = field('音频名称', 'Audio title', '', true);
    const status = element('p'); status.className = 'rps-audio-status'; status.setAttribute('role', 'status');
    const audio = element('audio'); audio.controls = true; audio.preload = 'metadata'; audio.style.width = '100%'; audio.setAttribute('aria-label', ctx.t('音频播放器', 'Audio player'));
    const sourceStatus = element('p', ctx.t('请选择音频。', 'Choose an audio source.'));
    let disposed = false, selected: AudioSource | undefined, editing: ClipRecord | undefined, draftId: string = crypto.randomUUID(), busy = false;
    const scope = new AudioPanelScope();
    let invalidateSubtitlePreview = () => {};
    let library: AudioLibrary = { sources: [], clips: [], invalid: [] }, libraryRequest = 0;
    let inlineDisposers: (() => void)[] = [];
    const states: Record<PlayerSnapshot['state'], [string, string]> = { idle: ['未加载', 'Idle'], loading: ['加载中', 'Loading'], ready: ['可播放', 'Ready'], playing: ['播放中', 'Playing'], paused: ['已暂停', 'Paused'], ended: ['片段结束', 'Clip ended'], error: ['播放失败', 'Playback failed'] };
    const playerStatus = element('p'); playerStatus.setAttribute('role', 'status');
    const player = new ClipPlayer(audio, services.coordinator, value => {
      if (disposed) return; const state = states[value.state];
      playerStatus.textContent = `${ctx.t(...state)} · ${formatTime(value.time)} / ${formatTime(value.duration ?? NaN)}${value.warning ? ctx.t(' · 进度已限制在 A–B 范围内', ' · Seek restricted to A–B range') : ''}${value.error ? ` · ${describeError(ctx, value.error)}` : ''}`;
    });
    const chooser = element('input'); chooser.type = 'file'; chooser.accept = 'audio/*,.wav,.mp3,.m4a,.ogg,.flac,.opus,.aac'; chooser.setAttribute('aria-label', ctx.t('选择本地音频', 'Choose local audio'));
    const start = field('开始 A', 'Start A', '00:00'), end = field('结束 B', 'End B', ''), title = field('片段标题', 'Clip title', '', true);
    const loopLabel = element('label'), loop = element('input'); loop.type = 'checkbox'; loopLabel.append(loop, document.createTextNode(ctx.t('A–B 循环', 'Loop A–B'))); loop.onchange = () => player.setLoop(loop.checked);
    const destination = field('保存到页面', 'Save to page', ctx.storage.get('audioDestination', 'Audio notes'), true);
    const sourceDestination = field('音频来源库页面', 'Source library page', ctx.storage.get('audioSourcePage', 'Audio sources'), true);
    const noteLabel = element('label', ctx.t('追加笔记（保留已有笔记）', 'Append note (preserves existing notes)')), note = element('textarea'); note.rows = 3; note.className = 'rps-audio-wide'; noteLabel.className = 'rps-audio-wide'; noteLabel.append(note); body.append(noteLabel);
    const setSource = (source: AudioSource, url: string | undefined, record?: ClipRecord) => {
      if (disposed || busy) return;
      scope.begin('source'); scope.begin('subtitle-file'); invalidateSubtitlePreview();
      selected = source; editing = record; draftId = record?.clip.id ?? crypto.randomUUID(); sourceTitle.value = source.title; remote.value = source.url ?? ''; title.value = record?.clip.title ?? '';
      start.value = formatTime(record?.clip.start ?? 0); end.value = record ? formatTime(record.clip.end) : ''; note.value = '';
      sourceStatus.textContent = `${source.title} · ${source.kind === 'local' ? ctx.t('本地文件；关闭面板后需重新选择同一文件', 'Local file; reselect it after closing this panel') : ctx.t('公开链接', 'Public URL')}`;
      player.pause();
      if (url) { player.setSource(url); if (record) { try { player.setRange(record.clip.start, record.clip.end, loop.checked); } catch (error) { status.textContent = describeError(ctx, error); } } }
      else { player.clearSource(); status.textContent = ctx.t('此本地文件尚未选择。请重新选择同一文件以播放。', 'Reselect this local file before playback.'); }
    };
    const chooseFile = async (file: File) => {
      if (disposed || busy) return;
      const request = scope.begin('source'), previous = editing;
      try {
        const source = await localSource(file, scope.signal); if (!scope.current('source', request) || busy) return;
        let url = services.localURLs.get(source.id); if (!url) { url = URL.createObjectURL(file); services.localURLs.set(source.id, url); }
        const existing = previous?.clip.sourceId === source.id ? previous : undefined; setSource(source, url, existing);
      } catch (error) { if (scope.current('source', request)) status.textContent = describeError(ctx, error); }
    };
    chooser.onchange = () => { const file = chooser.files?.[0]; if (file) void chooseFile(file); };
    const loadRemote = action('加载链接', 'Load URL', () => {
      if (disposed || busy) return;
      const request = scope.begin('source');
      void remoteSource(remote.value, sourceTitle.value).then(source => { if (scope.current('source', request)) setSource(source, source.url); }).catch(error => { if (scope.current('source', request)) status.textContent = describeError(ctx, error); });
    });
    remote.oninput = () => scope.begin('source');
    const demo = action('播放测试音频（8 秒）', 'Use test audio (8 seconds)', () => { const bytes = demoWav(); void chooseFile(new File([new Uint8Array(bytes).buffer], 'Roam test tone.wav', { type: 'audio/wav', lastModified: 0 })); });
    const sourceControls = document.createDocumentFragment(); sourceControls.append(loadRemote, chooser, demo, sourceStatus, audio, playerStatus);
    body.insertBefore(sourceControls, start.parentElement);
    const range = () => { const a = parseTime(start.value), b = parseTime(end.value); validateRange(a, b, player.duration); return { start: a, end: b }; };
    const play = action('播放片段', 'Play clip', () => { try { const value = range(); player.setRange(value.start, value.end, loop.checked); void player.play().catch(error => { status.textContent = describeError(ctx, error); }); } catch (error) { status.textContent = describeError(ctx, error); } });
    body.append(loopLabel, play, action('暂停', 'Pause', () => player.pause()), action('从 A 重播', 'Restart at A', () => { try { player.seek(parseTime(start.value)); play.click(); } catch (error) { status.textContent = describeError(ctx, error); } }),
      action('用当前位置设置 A', 'Set A from playhead', () => { start.value = formatTime(audio.currentTime); }), action('用当前位置设置 B', 'Set B from playhead', () => { end.value = formatTime(audio.currentTime); }),
      action('浏览整段音频', 'Browse full audio', () => { try { if (!player.duration) throw new Error('Audio metadata is still loading'); loop.checked = false; player.setRange(0, player.duration, false); status.textContent = ctx.t('现在可以在完整音频中定位，再设置 A 和 B。', 'Seek anywhere in the source, then set A and B.'); } catch (error) { status.textContent = describeError(ctx, error); } }));
    const loaded = () => { if (!selected || disposed || !player.duration) return; if (!end.value) end.value = formatTime(player.duration); try { const value = range(); player.setRange(value.start, value.end, loop.checked); } catch (error) { status.textContent = describeError(ctx, error); } };
    audio.addEventListener('loadedmetadata', loaded);
    const savedInfo = element('p'); body.append(savedInfo);
    const save = action('保存片段与笔记', 'Save clip and note', () => { void saveDraft(); });
    const saveDraft = async () => {
      if (busy || disposed) return;
      try {
        if (!selected) throw new Error('Choose a source and clip range first');
        if (!player.duration) throw new Error('Audio metadata is still loading');
        const value = range(); const source = { ...selected, title: sourceTitle.value.trim() || selected.title, duration: player.duration };
        const clip: AudioClip = { version: 1, id: draftId, sourceId: source.id, title: title.value.trim() || `${source.title} ${formatTime(value.start)}–${formatTime(value.end)}`, ...value };
        const selection = scope.revision('source'), noteText = note.value, page = destination.value, sourcePage = sourceDestination.value;
        busy = true; save.disabled = true; status.textContent = ctx.t('保存中…', 'Saving…');
        const result = await services.repository.save(source, [clip], page, { overwrite: true, expected: editing?.clip, note: noteText, sourcePage, signal: scope.signal });
        if (!scope.current('source', selection) || draftId !== clip.id) return;
        selected = source; editing = result.records[0]; if (note.value === noteText) note.value = ''; savedInfo.textContent = ctx.t(`已保存片段：${editing.uid}`, `Saved clip: ${editing.uid}`); status.textContent = ctx.t('保存完成，已有手写内容与笔记已保留。', 'Saved. Existing handwritten content and notes were preserved.');
        await ctx.storage.set('audioDestination', page); if (disposed) return; await ctx.storage.set('audioSourcePage', sourcePage); if (!disposed) await loadLibrary();
      } catch (error) { if (!disposed) status.textContent = describeError(ctx, error); }
      finally { busy = false; if (!disposed) save.disabled = false; }
    };
    body.append(save, action('新建另一个片段', 'New clip from this source', () => { if (busy || disposed) return; scope.begin('source'); editing = undefined; draftId = crypto.randomUUID(); title.value = ''; note.value = ''; savedInfo.textContent = ''; }));
    body.append(action('在其他页面引用此片段', 'Reference this clip on another page', () => { void (async () => {
      if (busy || disposed) return;
      try { if (!editing) throw new Error('Save a clip before creating a reference'); busy = true; const uid = await services.repository.addReference(editing.uid, destination.value, scope.signal); if (!disposed) { status.textContent = ctx.t('已创建普通块引用，引用共享同一片段。', 'Created a normal block reference to the same clip.'); await ctx.roam.open(uid); } } catch (error) { if (!disposed) status.textContent = describeError(ctx, error); } finally { busy = false; }
    })(); }));

    const importSection = element('details'), importSummary = element('summary', ctx.t('导入 SRT / WebVTT 字幕', 'Import SRT / WebVTT subtitles')); importSection.append(importSummary);
    const subtitleFile = element('input'); subtitleFile.type = 'file'; subtitleFile.accept = '.srt,.vtt,text/vtt,text/plain'; subtitleFile.setAttribute('aria-label', ctx.t('选择字幕文件', 'Choose subtitle file'));
    const subtitleText = element('textarea'); subtitleText.rows = 5; subtitleText.className = 'rps-audio-wide'; subtitleText.setAttribute('aria-label', ctx.t('字幕内容', 'Subtitle text'));
    const importStatus = element('p'); importStatus.className = 'rps-audio-status'; importStatus.setAttribute('role', 'status'); const cueList = element('div');
    let parsed: SubtitleResult = { cues: [], errors: [] }, checked: HTMLInputElement[] = [], importController: AbortController | undefined;
    let previewText = '', previewSource = '';
    invalidateSubtitlePreview = () => { parsed = { cues: [], errors: [] }; checked = []; previewText = ''; previewSource = ''; cueList.replaceChildren(); importButton.disabled = true; importStatus.textContent = ctx.t('音频或字幕已变化，请重新预览。', 'Audio or subtitles changed. Preview again before importing.'); };
    subtitleText.oninput = () => { scope.begin('subtitle-file'); invalidateSubtitlePreview(); };
    const parse = () => {
      if (busy || disposed) return;
      invalidateSubtitlePreview();
      if (subtitleText.value.length > 2000000) { importStatus.textContent = ctx.t('字幕超过 200 万字符，请拆分后导入。', 'Subtitle text exceeds 2 million characters; split it before import.'); return; }
      parsed = parseSubtitles(subtitleText.value); checked = []; cueList.replaceChildren();
      previewText = subtitleText.value; previewSource = selected?.id ?? ''; importButton.disabled = !parsed.cues.length || !previewSource;
      importStatus.textContent = ctx.t(`${parsed.cues.length} 个有效片段，${parsed.errors.length} 个错误。`, `${parsed.cues.length} valid cues, ${parsed.errors.length} errors.`);
      if (parsed.errors.length) { const errors = element('pre', parsed.errors.map(error => ctx.t(`第 ${error.line} 行：时间或字幕格式无效。`, `Line ${error.line}: ${error.message}`)).join('\n')); cueList.append(errors); }
      const list = element('ol');
      parsed.cues.forEach(cue => { const li = element('li'), label = element('label'), checkbox = element('input'); checkbox.type = 'checkbox'; checkbox.checked = true; checked.push(checkbox); label.append(checkbox, document.createTextNode(`${formatTime(cue.start)}–${formatTime(cue.end)} ${cue.text}`)); li.append(label); list.append(li); }); cueList.append(list);
    };
    subtitleFile.onchange = () => { const file = subtitleFile.files?.[0]; if (file && !busy) {
      const request = scope.begin('subtitle-file'); invalidateSubtitlePreview();
      if (file.size > 2000000) { importStatus.textContent = ctx.t('字幕文件超过 2 MB，请拆分后导入。', 'Subtitle file exceeds 2 MB; split it before importing.'); return; }
      void file.text().then(value => { if (scope.current('subtitle-file', request)) { subtitleText.value = value; parse(); } }).catch(error => { if (scope.current('subtitle-file', request)) importStatus.textContent = describeError(ctx, error); });
    } };
    const importButton = action('导入所选片段', 'Import selected cues', () => { void runImport(); });
    importButton.disabled = true;
    const cancelImport = action('取消导入', 'Cancel import', () => importController?.abort()); cancelImport.disabled = true;
    const runImport = async () => {
      if (busy || disposed) return; let completed = 0;
      try {
        if (!selected) throw new Error('Choose a source and clip range first'); if (!player.duration) throw new Error('Audio metadata is still loading');
        requireCurrentPreview(previewText, previewSource, subtitleText.value, selected.id);
        const sourceSnapshot = { ...selected, duration: player.duration };
        const cues = parsed.cues.filter((_, index) => checked[index]?.checked);
        if (!cues.length) throw new Error('Choose at least one clip');
        for (const cue of cues) validateRange(cue.start, cue.end, player.duration);
        const page = destination.value, sourcePage = sourceDestination.value;
        busy = true; importButton.disabled = true; save.disabled = true; cancelImport.disabled = false; subtitleText.readOnly = true; subtitleFile.disabled = true; importController = new AbortController();
        const clips: AudioClip[] = [];
        for (const cue of cues) { if (importController.signal.aborted) throw new DOMException('Cancelled', 'AbortError'); clips.push(await importedClip(sourceSnapshot.id, cue)); }
        const result = await services.repository.save(sourceSnapshot, clips, page, { signal: importController.signal, sourcePage, progress: (done, total) => { completed = done; if (!disposed) importStatus.textContent = ctx.t(`导入 ${done}/${total}…`, `Importing ${done}/${total}…`); } });
        if (!disposed) { importStatus.textContent = ctx.t(`新建 ${result.created} 个，已存在 ${result.skipped} 个；已有片段和手写修改保留。`, `Created ${result.created}; kept ${result.skipped} existing cues and their edits.`); await loadLibrary(); }
      } catch (error) { if (!disposed) importStatus.textContent = importController?.signal.aborted ? ctx.t(`导入已取消，已处理 ${completed} 个。已保存片段会保留；重试会去重。`, `Import cancelled after ${completed} cues. Saved clips remain; retry deduplicates them.`) : describeError(ctx, error); }
      finally { busy = false; if (!disposed) { importButton.disabled = previewText !== subtitleText.value || previewSource !== selected?.id || !parsed.cues.length; save.disabled = false; cancelImport.disabled = true; subtitleText.readOnly = false; subtitleFile.disabled = false; } }
    };
    importSection.append(subtitleFile, subtitleText, action('预览字幕', 'Preview subtitles', parse), importButton, cancelImport, importStatus, cueList); body.append(importSection);
    const librarySummary = element('h3', ctx.t('片段库', 'Clip library')), search = element('input'); search.type = 'search'; search.placeholder = ctx.t('搜索片段与音频', 'Search clips and sources'); search.setAttribute('aria-label', search.placeholder);
    const libraryList = element('div'), libraryStatus = element('p'); libraryStatus.setAttribute('role', 'status'); body.append(librarySummary, search, action('刷新片段库', 'Refresh library', () => { void loadLibrary(); }), libraryStatus, libraryList, status);
    const renderLibrary = () => {
      inlineDisposers.forEach(dispose => dispose()); inlineDisposers = [];
      libraryList.replaceChildren(); const query = search.value.toLocaleLowerCase();
      const clips = library.clips.filter(record => `${record.clip.title} ${record.pageTitle ?? ''} ${library.sources.find(source => source.source.id === record.clip.sourceId)?.source.title ?? ''}`.toLocaleLowerCase().includes(query));
      libraryStatus.textContent = ctx.t(`${clips.length} 个片段，${library.invalid.length} 个无效元数据块。`, `${clips.length} clips; ${library.invalid.length} blocks with invalid metadata.`);
      if (!clips.length) libraryList.append(element('p', ctx.t('还没有匹配的片段。选择音频并保存一个，或导入字幕。', 'No matching clips. Choose audio and save a clip, or import subtitles.')));
      let shown = 0; const list = element('ol'); libraryList.append(list);
      const more = action('显示更多', 'Show more', () => append());
      const append = () => {
        clips.slice(shown, shown + 100).forEach(record => {
          const li = element('li'), source = library.sources.find(item => item.source.id === record.clip.sourceId)?.source;
          li.append(element('span', `${record.clip.title} · ${formatTime(record.clip.start)}–${formatTime(record.clip.end)} · ${record.pageTitle ?? ''}`));
          li.append(action('打开来源块', 'Open clip block', () => { void ctx.roam.open(record.uid).catch(error => { status.textContent = describeError(ctx, error); }); }));
          if (source) {
            li.append(action('载入此片段', 'Load clip', () => setSource(source, source.kind === 'remote' ? source.url : services.localURLs.get(source.id), record)), action('独立播放器', 'Separate player', () => {
              const url = source.kind === 'remote' ? source.url : services.localURLs.get(source.id);
              if (!url) { status.textContent = ctx.t('请先重新选择此本地音频文件。', 'Reselect this local audio file first.'); return; }
              const container = element('div'), media = element('audio'), info = element('p'); media.controls = true; media.preload = 'metadata'; media.style.width = '100%'; media.setAttribute('aria-label', record.clip.title);
              const bounded = new ClipPlayer(media, services.coordinator, snapshot => { const state = states[snapshot.state]; info.textContent = `${ctx.t(...state)} ${formatTime(snapshot.time)}${snapshot.error ? ` · ${describeError(ctx, snapshot.error)}` : ''}`; });
              const ready = () => { try { bounded.setRange(record.clip.start, record.clip.end); } catch (error) { info.textContent = describeError(ctx, error); } };
              media.addEventListener('loadedmetadata', ready); bounded.setSource(url); container.append(media, info);
              container.append(action('播放此片段', 'Play this clip', () => { try { bounded.setRange(record.clip.start, record.clip.end); void bounded.play().catch(error => { info.textContent = describeError(ctx, error); }); } catch (error) { info.textContent = describeError(ctx, error); } }));
              let closed = false; const close = () => { if (closed) return; closed = true; media.removeEventListener('loadedmetadata', ready); bounded.dispose(); container.remove(); };
              container.append(action('关闭播放器', 'Close player', close)); inlineDisposers.push(close); li.append(container);
            }));
          } else li.append(element('span', ctx.t('音频来源记录缺失，请检查原始块。', 'Audio source record is missing; inspect the original block.')));
          list.append(li);
        }); shown += 100; more.hidden = shown >= clips.length;
      }; libraryList.append(more); append();
    };
    const loadLibrary = async () => {
      const request = ++libraryRequest; libraryStatus.textContent = ctx.t('读取片段库…', 'Reading clip library…');
      try { const result = await services.repository.load(); if (disposed || request !== libraryRequest) return; library = result; renderLibrary(); }
      catch (error) { if (!disposed) libraryStatus.textContent = describeError(ctx, error); }
    };
    search.oninput = renderLibrary;
    if (initial) setSource(initial.source, initial.source.kind === 'remote' ? initial.source.url : services.localURLs.get(initial.source.id), initial.record);
    void loadLibrary();
    return () => { disposed = true; scope.dispose(); libraryRequest++; importController?.abort(); inlineDisposers.forEach(dispose => dispose()); audio.removeEventListener('loadedmetadata', loaded); player.dispose(); releaseAudioURLs(services.localURLs); };
  });
}

export default definePlugin({ id: 'roam-audio-snippets', title: ['音频片段笔记', 'Audio snippets'], setup(ctx) {
  const services: Services = { repository: new AudioRepository(ctx.roam), coordinator: new PlaybackCoordinator(), localURLs: new Map() };
  ctx.command('音频：片段播放器与笔记', 'Audio: clip player and notes', () => openPlayer(ctx, services));
  ctx.cleanup(() => { services.coordinator.dispose(); releaseAudioURLs(services.localURLs); });
} });
