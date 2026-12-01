import type { ExtensionAPI, PluginContext, PluginDefinition } from './types.ts';
import { makeRoamClient } from './roam.ts';
export type { GraphBlock, GraphPage, PluginContext, RoamClient, Store } from './types.ts';
export { makeRoamClient, normalizeBlock, normalizePage } from './roam.ts';

const baseCss = `
.rr-suite-backdrop{position:fixed;inset:0;background:#0005;z-index:10000;display:grid;place-items:center;padding:24px}
.rr-suite-panel{color:var(--rr-suite-fg,#243333);background:var(--rr-suite-bg,#fff);width:min(1080px,96vw);max-height:90vh;border-radius:12px;box-shadow:0 20px 80px #0004;display:flex;flex-direction:column;border:1px solid #8a9b9b55;font:14px/1.6 system-ui,sans-serif}
.rr-suite-panel header{display:flex;align-items:center;justify-content:space-between;padding:15px 22px;border-bottom:1px solid #8a9b9b55}
.rr-suite-panel h2{font-size:20px;margin:0}.rr-suite-panel h3{font-size:16px;margin:12px 0}
.rr-suite-body{overflow:auto;padding:20px;min-height:100px}.rr-suite-body input,.rr-suite-body textarea,.rr-suite-body select{font:inherit;border:1px solid #8a9b9b99;border-radius:6px;padding:7px 9px;background:inherit;color:inherit;max-width:100%}
.rr-suite-body textarea{width:100%;min-height:100px}.rr-suite-panel button{font:inherit;padding:6px 12px;border:1px solid #8a9b9b88;border-radius:6px;background:transparent;color:inherit;cursor:pointer;margin:3px}.rr-suite-panel button:disabled{opacity:.45;cursor:default}
.rr-suite-panel button:hover{background:#8a9b9b22}.rr-suite-panel :focus-visible{outline:2px solid #3a9779;outline-offset:2px}
.rr-suite-panel table{width:100%;border-collapse:collapse}.rr-suite-panel th,.rr-suite-panel td{text-align:left;border-bottom:1px solid #8a9b9b55;padding:8px;vertical-align:top}
.rr-suite-panel label{display:inline-flex;align-items:center;gap:8px;margin:7px}.rr-suite-panel .error{color:#bd3131}.rr-suite-panel .muted{opacity:.72}.rr-suite-panel .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}
.rr-suite-notice{position:fixed;bottom:25px;right:25px;max-width:450px;z-index:10010;background:#203c32;color:#fff;padding:12px 18px;border-radius:8px}
@media(prefers-color-scheme:dark){.rr-suite-panel{--rr-suite-bg:#202a2a;--rr-suite-fg:#e5eeee}}`;

export function definePlugin(definition: PluginDefinition) {
  let disposers = new Set<() => void>();
  let alive = false;
  let generation=0;
  const unload = () => { generation++;alive = false;const previous=disposers;disposers=new Set();for (const fn of [...previous].reverse()) { try { fn(); } catch {} }previous.clear(); };
  return {
    async onload({ extensionAPI }: { extensionAPI: ExtensionAPI }) {
      unload(); alive = true;
      const loadGeneration=generation, localDisposers=disposers;
      const isActive=()=>alive && generation===loadGeneration;
      let currentPanel: (()=>void)|undefined;
      const api = (globalThis as any).roamAlphaAPI;
      const cleanup = (fn: () => void) => { if(isActive())localDisposers.add(fn);else {try{fn();}catch{}}return ()=>{localDisposers.delete(fn);}; };
      const storage = {
        get<T>(key: string, fallback: T): T { const v = extensionAPI.settings.get(key); return (v == null ? fallback : v) as T; },
        async set<T>(key: string, value: T) { if(!isActive())throw new Error('Roam extension is no longer active');await extensionAPI.settings.set(key, value);if(!isActive())throw new Error('Roam extension is no longer active');if(JSON.stringify(extensionAPI.settings.get(key))!==JSON.stringify(value))throw new Error('Roam settings save was not confirmed'); },
      };
      const t = (zh: string, en: string) => storage.get('language', navigator.language.startsWith('zh') ? 'zh' : 'en') === 'zh' ? zh : en;
      const otherPanel = (event: Event) => { if ((event as CustomEvent).detail !== definition.id) currentPanel?.(); };
      document.addEventListener('roam-suite:open-panel', otherPanel);
      cleanup(() => document.removeEventListener('roam-suite:open-panel', otherPanel));
      extensionAPI.settings.panel?.create({ tabTitle: definition.title[1], settings: [{ id: 'language', name: '语言 / Language', action: { type: 'select', items: ['zh','en'], onChange: (value: string) => storage.set('language', value) } }] });
      const style = document.createElement('style'); style.dataset.roamSuite = definition.id; style.textContent = baseCss; document.head.append(style); cleanup(() => style.remove());
      const ctx: PluginContext = {
        id: definition.id, t, storage, roam: makeRoamClient(api,isActive), cleanup,
        command(zh, en, callback) {
          if(!isActive())return;
          const label = `[Roam Suite] ${t(zh, en)}`;
          const wrapped = async () => { if (!isActive()) return; try { await callback(); } catch (e) { ctx.notice('操作失败，请检查输入或连接。', `Operation failed: ${e instanceof Error ? e.message : 'unknown error'}`, true); } };
          api.ui.commandPalette.addCommand({ label, callback: wrapped });
          cleanup(() => api.ui.commandPalette.removeCommand({ label }));
        },
        openPanel(zh, en, render) {
          if(!isActive())return ()=>{};
          document.dispatchEvent(new CustomEvent('roam-suite:open-panel', { detail: definition.id }));
          currentPanel?.();
          const overlay = document.createElement('div'); overlay.className = 'rr-suite-backdrop'; overlay.dataset.rrSuitePanel = definition.id;
          const dialog = document.createElement('section'); dialog.className = 'rr-suite-panel'; dialog.setAttribute('role','dialog'); dialog.setAttribute('aria-modal','true');
          const headingId = `rr-suite-${definition.id}-heading`;dialog.setAttribute('aria-labelledby',headingId);
          const header = document.createElement('header');const heading = document.createElement('h2');heading.id=headingId;heading.textContent=t(zh,en);
          const button=document.createElement('button');button.textContent=t('关闭','Close');button.setAttribute('aria-label',t('关闭对话框','Close dialog'));
          const body=document.createElement('div');body.className='rr-suite-body';header.append(heading,button);dialog.append(header,body);overlay.append(dialog);
          const prior=document.activeElement as HTMLElement|null;let renderCleanup: void|(()=>void);let closed=false;let unregisterClose=()=>{};
          const close=()=>{ if(closed)return;closed=true;try{renderCleanup?.();}finally{renderCleanup=undefined;unregisterClose();overlay.remove();if(prior?.isConnected)prior.focus();if(currentPanel===close)currentPanel=undefined;} };
          currentPanel=close;
          button.onclick=close;overlay.addEventListener('mousedown',e=>{if(e.target===overlay)close();});
          overlay.addEventListener('keydown',e=>{if(e.key==='Escape')close();if(e.key==='Tab'){const nodes=[...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,textarea,a[href],[tabindex="0"]')].filter(x=>!x.hidden);if(!nodes.length)return;const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}});
          document.body.append(overlay);unregisterClose=cleanup(close);renderCleanup=render(body,close);if(closed){renderCleanup?.();renderCleanup=undefined;}else button.focus();return close;
        },
        listen(target,event,handler,options) { if(!isActive())return;target.addEventListener(event,handler,options);cleanup(()=>target.removeEventListener(event,handler,options)); },
        interval(fn,ms) { if(!isActive())return 0;const timer=window.setInterval(()=>{if(isActive())fn();},ms);cleanup(()=>clearInterval(timer));return timer; },
        notice(zh,en,isError=false) { if(!isActive())return;const el=document.createElement('div');el.className='rr-suite-notice';el.role=isError?'alert':'status';el.textContent=t(zh,en);document.body.append(el);let unregister=()=>{};const timer=window.setTimeout(()=>{el.remove();unregister();},6500);unregister=cleanup(()=>{clearTimeout(timer);el.remove();}); },
      };
      try { await definition.setup(ctx); } catch (error) { if(isActive())unload();throw error; }
    },
    onunload: unload,
  };
}
