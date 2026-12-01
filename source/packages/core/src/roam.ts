import type { GraphBlock, GraphPage, RoamClient } from './types.ts';

type Raw = Record<string, any>;
const value = (x: Raw, name: string): any => x[name] ?? x[`:${name}`] ?? x[name.split('/').at(-1)!];

export function normalizeBlock(raw: Raw): GraphBlock {
  const page = value(raw, 'block/page');
  const parents = value(raw, 'block/parents');
  const directParents = value(raw, 'block/_children');
  return {
    uid: String(value(raw, 'block/uid') ?? ''),
    text: String(value(raw, 'block/string') ?? ''),
    pageUid: page ? value(page, 'block/uid') : undefined,
    pageTitle: page ? value(page, 'node/title') : undefined,
    created: value(raw, 'create/time'), edited: value(raw, 'edit/time'),
    order: value(raw, 'block/order'),
    parents: Array.isArray(parents) ? parents.map((p) => value(p, 'block/uid')) : [],
    parentUid: Array.isArray(directParents) && directParents[0] ? value(directParents[0], 'block/uid') : undefined,
    children: Array.isArray(value(raw, 'block/children'))
      ? value(raw, 'block/children').map(normalizeBlock).sort((a: GraphBlock, b: GraphBlock) => (a.order ?? 0) - (b.order ?? 0)) : undefined,
  };
}

export function normalizePage(raw: Raw): GraphPage {
  return { uid: value(raw, 'block/uid'), title: value(raw, 'node/title'),
    created: value(raw, 'create/time'), edited: value(raw, 'edit/time') };
}

const blockPattern = '[:block/uid :block/string :block/order :create/time :edit/time {:block/page [:block/uid :node/title]} {:block/parents [:block/uid]} {:block/_children [:block/uid]} {:block/children ...}]';
const flatPattern = '[:block/uid :block/string :block/order :create/time :edit/time {:block/page [:block/uid :node/title]} {:block/parents [:block/uid]} {:block/_children [:block/uid]} {:block/children [:block/uid :block/string :block/order]}]';
const pagePattern = '[:block/uid :node/title :create/time :edit/time]';

function currentGraph():string|undefined {
  const match=globalThis.location?.hash.match(/^#\/(app|offline)\/([^/?#]+)/);
  if(!match)return undefined;
  try{return `${match[1]}:${decodeURIComponent(match[2])}`;}catch{return `${match[1]}:${match[2]}`;}
}

export function makeRoamClient(api: Raw, isActive:()=>boolean=()=>true): RoamClient {
  if (!api?.q || !api?.pull) throw new Error('Roam API is unavailable');
  let graph=currentGraph();
  const checkGraph=()=>{
    if(!isActive())throw new Error('Roam extension is no longer active');
    const current=currentGraph();
    if(typeof window!=='undefined' && !current)throw new Error('Roam graph is not ready');
    if(graph===undefined)graph=current;
    else if(current!==graph)throw new Error('Roam graph changed; reopen the extension before continuing');
  };
  const client: RoamClient = {
    async allPages() {
      checkGraph();
      const rows = await api.q(`[:find (pull ?p ${pagePattern}) :where [?p :node/title]]`);
      checkGraph();
      return rows.map(([p]: [Raw]) => normalizePage(p));
    },
    async allBlocks() {
      checkGraph();
      const rows = await api.q(`[:find (pull ?b ${flatPattern}) :where [?b :block/string]]`);
      checkGraph();
      return rows.map(([b]: [Raw]) => normalizeBlock(b));
    },
    async getBlock(uid) {
      checkGraph();
      const b = await api.pull(blockPattern, [':block/uid', uid]);
      checkGraph();
      return b ? normalizeBlock(b) : undefined;
    },
    async getPage(title) {
      checkGraph();
      const p = await api.pull(pagePattern, [':node/title', title]);
      checkGraph();
      return p ? normalizePage(p) : undefined;
    },
    async ensurePage(title) {
      const existing = await client.getPage(title);
      if (existing) return existing;
      const uid = client.uid();
      checkGraph();
      await api.createPage({ page: { title, uid } });
      const actual = await client.getPage(title);
      if (!actual) throw new Error('Page creation was not confirmed');
      return actual;
    },
    async createBlock(parentUid, text, order = 'last') {
      checkGraph();
      const uid = client.uid();
      await api.createBlock({ location: { 'parent-uid': parentUid, order }, block: { uid, string: text } });
      const actual = await client.getBlock(uid);
      if (!actual || actual.text !== text) throw new Error('Block creation was not confirmed');
      return uid;
    },
    async updateBlock(uid, text) {
      checkGraph();
      await api.updateBlock({ block: { uid, string: text } });
      const actual = await client.getBlock(uid);
      if (!actual || actual.text !== text) throw new Error('Block update was not confirmed');
    },
    async deleteBlock(uid) {
      checkGraph();
      await api.deleteBlock({block:{uid}});
      if (await client.getBlock(uid)) throw new Error('Block deletion was not confirmed');
    },
    async moveBlock(uid, parentUid, order='last') {
      checkGraph();
      await api.moveBlock({location:{'parent-uid':parentUid,order},block:{uid}});
      const actual=await client.getBlock(uid);
      if(!actual || actual.parentUid!==parentUid || (typeof order==='number' && actual.order!==order))throw new Error('Block move was not confirmed');
    },
    async open(uid, sidebar = false) {
      checkGraph();
      if (sidebar) await api.ui.rightSidebar.addWindow({ window: { type: 'block', 'block-uid': uid } });
      else {
        const page = await api.pull('[:node/title]', [':block/uid', uid]);
        checkGraph();
        if (page && value(page, 'node/title')) await api.ui.mainWindow.openPage({ page: { uid } });
        else await api.ui.mainWindow.openBlock({ block: { uid } });
      }
    },
    todayTitle(date = new Date()) {
      if (api.util?.dateToPageTitle) return api.util.dateToPageTitle(date);
      const d = date.getDate(); const suffix = d % 100 >= 11 && d % 100 <= 13 ? 'th' : ({1:'st',2:'nd',3:'rd'} as Record<number,string>)[d % 10] ?? 'th';
      return `${date.toLocaleString('en-US', { month: 'long' })} ${d}${suffix}, ${date.getFullYear()}`;
    },
    uid() { return api.util?.generateUID?.() ?? crypto.randomUUID().replaceAll('-', '').slice(0, 9); },
  };
  return client;
}
