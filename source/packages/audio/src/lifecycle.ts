/** A panel's pending reads and queued writes share one cancellable lifetime. */
export class AudioPanelScope {
  private controller = new AbortController();
  private revisions = new Map<string, number>();
  get signal(): AbortSignal { return this.controller.signal; }
  begin(channel: string): number {
    const revision = (this.revisions.get(channel) ?? 0) + 1;
    this.revisions.set(channel, revision); return revision;
  }
  revision(channel: string): number { return this.revisions.get(channel) ?? 0; }
  current(channel: string, revision: number): boolean { return !this.signal.aborted && this.revision(channel) === revision; }
  dispose(): void { this.controller.abort(); this.revisions.clear(); }
}

export function requireActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
}

export function releaseAudioURLs(urls: Map<string, string>, revoke: (url: string) => void = url => URL.revokeObjectURL(url)): void {
  for (const url of new Set(urls.values())) revoke(url);
  urls.clear();
}
