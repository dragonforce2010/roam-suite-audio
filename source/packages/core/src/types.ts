export type Bilingual = readonly [string, string];
export interface GraphBlock {
  uid: string; text: string; pageUid?: string; pageTitle?: string;
  created?: number; edited?: number; order?: number; parents?: string[]; parentUid?: string;
  children?: GraphBlock[];
}
export interface GraphPage { uid: string; title: string; created?: number; edited?: number }
export interface RoamClient {
  allPages(): Promise<GraphPage[]>;
  allBlocks(): Promise<GraphBlock[]>;
  getBlock(uid: string): Promise<GraphBlock | undefined>;
  getPage(title: string): Promise<GraphPage | undefined>;
  ensurePage(title: string): Promise<GraphPage>;
  createBlock(parentUid: string, text: string, order?: number | 'last'): Promise<string>;
  updateBlock(uid: string, text: string): Promise<void>;
  deleteBlock(uid: string): Promise<void>;
  moveBlock(uid: string, parentUid: string, order?: number | 'last'): Promise<void>;
  open(uid: string, sidebar?: boolean): Promise<void>;
  todayTitle(date?: Date): string;
  uid(): string;
}
export interface Store {
  get<T>(key: string, fallback: T): T;
  set<T>(key: string, value: T): Promise<void>;
}
export interface PluginContext {
  id: string;
  t(zh: string, en: string): string;
  roam: RoamClient;
  storage: Store;
  command(zh: string, en: string, handler: () => void | Promise<void>): void;
  openPanel(zh: string, en: string, render: (body: HTMLElement, close: () => void) => void | (() => void)): () => void;
  cleanup(fn: () => void): void;
  listen(target: EventTarget, event: string, handler: EventListener, options?: AddEventListenerOptions): void;
  interval(fn: () => void, ms: number): number;
  notice(zh: string, en: string, isError?: boolean): void;
}
export interface PluginDefinition {
  id: string; title: Bilingual;
  setup(ctx: PluginContext): void | Promise<void>;
}
export interface ExtensionAPI {
  settings: {
    get(key: string): unknown;
    set(key: string, value: unknown): void | Promise<void>;
    panel?: { create(options: unknown): void };
  };
}
