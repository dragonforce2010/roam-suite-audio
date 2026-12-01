// Roam Plugin Suite 0.1.0 | audio | ca4cf7d8870a91d786026c009efaa778cc8586d3

// packages/core/src/roam.ts
var value = (x, name) => x[name] ?? x[`:${name}`] ?? x[name.split("/").at(-1)];
function normalizeBlock(raw) {
  const page = value(raw, "block/page");
  const parents = value(raw, "block/parents");
  const directParents = value(raw, "block/_children");
  return {
    uid: String(value(raw, "block/uid") ?? ""),
    text: String(value(raw, "block/string") ?? ""),
    pageUid: page ? value(page, "block/uid") : void 0,
    pageTitle: page ? value(page, "node/title") : void 0,
    created: value(raw, "create/time"),
    edited: value(raw, "edit/time"),
    order: value(raw, "block/order"),
    parents: Array.isArray(parents) ? parents.map((p) => value(p, "block/uid")) : [],
    parentUid: Array.isArray(directParents) && directParents[0] ? value(directParents[0], "block/uid") : void 0,
    children: Array.isArray(value(raw, "block/children")) ? value(raw, "block/children").map(normalizeBlock).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : void 0
  };
}
function normalizePage(raw) {
  return {
    uid: value(raw, "block/uid"),
    title: value(raw, "node/title"),
    created: value(raw, "create/time"),
    edited: value(raw, "edit/time")
  };
}
var blockPattern = "[:block/uid :block/string :block/order :create/time :edit/time {:block/page [:block/uid :node/title]} {:block/parents [:block/uid]} {:block/_children [:block/uid]} {:block/children ...}]";
var flatPattern = "[:block/uid :block/string :block/order :create/time :edit/time {:block/page [:block/uid :node/title]} {:block/parents [:block/uid]} {:block/_children [:block/uid]} {:block/children [:block/uid :block/string :block/order]}]";
var pagePattern = "[:block/uid :node/title :create/time :edit/time]";
function currentGraph() {
  const match = globalThis.location?.hash.match(/^#\/(app|offline)\/([^/?#]+)/);
  if (!match) return void 0;
  try {
    return `${match[1]}:${decodeURIComponent(match[2])}`;
  } catch {
    return `${match[1]}:${match[2]}`;
  }
}
function makeRoamClient(api, isActive = () => true) {
  if (!api?.q || !api?.pull) throw new Error("Roam API is unavailable");
  let graph = currentGraph();
  const checkGraph = () => {
    if (!isActive()) throw new Error("Roam extension is no longer active");
    const current = currentGraph();
    if (typeof window !== "undefined" && !current) throw new Error("Roam graph is not ready");
    if (graph === void 0) graph = current;
    else if (current !== graph) throw new Error("Roam graph changed; reopen the extension before continuing");
  };
  const client = {
    async allPages() {
      checkGraph();
      const rows = await api.q(`[:find (pull ?p ${pagePattern}) :where [?p :node/title]]`);
      checkGraph();
      return rows.map(([p]) => normalizePage(p));
    },
    async allBlocks() {
      checkGraph();
      const rows = await api.q(`[:find (pull ?b ${flatPattern}) :where [?b :block/string]]`);
      checkGraph();
      return rows.map(([b]) => normalizeBlock(b));
    },
    async getBlock(uid) {
      checkGraph();
      const b = await api.pull(blockPattern, [":block/uid", uid]);
      checkGraph();
      return b ? normalizeBlock(b) : void 0;
    },
    async getPage(title) {
      checkGraph();
      const p = await api.pull(pagePattern, [":node/title", title]);
      checkGraph();
      return p ? normalizePage(p) : void 0;
    },
    async ensurePage(title) {
      const existing = await client.getPage(title);
      if (existing) return existing;
      const uid = client.uid();
      checkGraph();
      await api.createPage({ page: { title, uid } });
      const actual = await client.getPage(title);
      if (!actual) throw new Error("Page creation was not confirmed");
      return actual;
    },
    async createBlock(parentUid, text, order = "last") {
      checkGraph();
      const uid = client.uid();
      await api.createBlock({ location: { "parent-uid": parentUid, order }, block: { uid, string: text } });
      const actual = await client.getBlock(uid);
      if (!actual || actual.text !== text) throw new Error("Block creation was not confirmed");
      return uid;
    },
    async updateBlock(uid, text) {
      checkGraph();
      await api.updateBlock({ block: { uid, string: text } });
      const actual = await client.getBlock(uid);
      if (!actual || actual.text !== text) throw new Error("Block update was not confirmed");
    },
    async deleteBlock(uid) {
      checkGraph();
      await api.deleteBlock({ block: { uid } });
      if (await client.getBlock(uid)) throw new Error("Block deletion was not confirmed");
    },
    async moveBlock(uid, parentUid, order = "last") {
      checkGraph();
      await api.moveBlock({ location: { "parent-uid": parentUid, order }, block: { uid } });
      const actual = await client.getBlock(uid);
      if (!actual || actual.parentUid !== parentUid || typeof order === "number" && actual.order !== order) throw new Error("Block move was not confirmed");
    },
    async open(uid, sidebar = false) {
      checkGraph();
      if (sidebar) await api.ui.rightSidebar.addWindow({ window: { type: "block", "block-uid": uid } });
      else {
        const page = await api.pull("[:node/title]", [":block/uid", uid]);
        checkGraph();
        if (page && value(page, "node/title")) await api.ui.mainWindow.openPage({ page: { uid } });
        else await api.ui.mainWindow.openBlock({ block: { uid } });
      }
    },
    todayTitle(date = /* @__PURE__ */ new Date()) {
      if (api.util?.dateToPageTitle) return api.util.dateToPageTitle(date);
      const d = date.getDate();
      const suffix = d % 100 >= 11 && d % 100 <= 13 ? "th" : { 1: "st", 2: "nd", 3: "rd" }[d % 10] ?? "th";
      return `${date.toLocaleString("en-US", { month: "long" })} ${d}${suffix}, ${date.getFullYear()}`;
    },
    uid() {
      return api.util?.generateUID?.() ?? crypto.randomUUID().replaceAll("-", "").slice(0, 9);
    }
  };
  return client;
}

// packages/core/src/index.ts
var baseCss = `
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
function definePlugin(definition) {
  let disposers = /* @__PURE__ */ new Set();
  let alive = false;
  let generation = 0;
  const unload = () => {
    generation++;
    alive = false;
    const previous = disposers;
    disposers = /* @__PURE__ */ new Set();
    for (const fn of [...previous].reverse()) {
      try {
        fn();
      } catch {
      }
    }
    previous.clear();
  };
  return {
    async onload({ extensionAPI }) {
      unload();
      alive = true;
      const loadGeneration = generation, localDisposers = disposers;
      const isActive = () => alive && generation === loadGeneration;
      let currentPanel;
      const api = globalThis.roamAlphaAPI;
      const cleanup = (fn) => {
        if (isActive()) localDisposers.add(fn);
        else {
          try {
            fn();
          } catch {
          }
        }
        return () => {
          localDisposers.delete(fn);
        };
      };
      const storage = {
        get(key, fallback) {
          const v = extensionAPI.settings.get(key);
          return v == null ? fallback : v;
        },
        async set(key, value2) {
          if (!isActive()) throw new Error("Roam extension is no longer active");
          await extensionAPI.settings.set(key, value2);
          if (!isActive()) throw new Error("Roam extension is no longer active");
          if (JSON.stringify(extensionAPI.settings.get(key)) !== JSON.stringify(value2)) throw new Error("Roam settings save was not confirmed");
        }
      };
      const t = (zh, en) => storage.get("language", navigator.language.startsWith("zh") ? "zh" : "en") === "zh" ? zh : en;
      const otherPanel = (event) => {
        if (event.detail !== definition.id) currentPanel?.();
      };
      document.addEventListener("roam-suite:open-panel", otherPanel);
      cleanup(() => document.removeEventListener("roam-suite:open-panel", otherPanel));
      extensionAPI.settings.panel?.create({ tabTitle: definition.title[1], settings: [{ id: "language", name: "\u8BED\u8A00 / Language", action: { type: "select", items: ["zh", "en"], onChange: (value2) => storage.set("language", value2) } }] });
      const style = document.createElement("style");
      style.dataset.roamSuite = definition.id;
      style.textContent = baseCss;
      document.head.append(style);
      cleanup(() => style.remove());
      const ctx = {
        id: definition.id,
        t,
        storage,
        roam: makeRoamClient(api, isActive),
        cleanup,
        command(zh, en, callback) {
          if (!isActive()) return;
          const label = `[Roam Suite] ${t(zh, en)}`;
          const wrapped = async () => {
            if (!isActive()) return;
            try {
              await callback();
            } catch (e) {
              ctx.notice("\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u8F93\u5165\u6216\u8FDE\u63A5\u3002", `Operation failed: ${e instanceof Error ? e.message : "unknown error"}`, true);
            }
          };
          api.ui.commandPalette.addCommand({ label, callback: wrapped });
          cleanup(() => api.ui.commandPalette.removeCommand({ label }));
        },
        openPanel(zh, en, render) {
          if (!isActive()) return () => {
          };
          document.dispatchEvent(new CustomEvent("roam-suite:open-panel", { detail: definition.id }));
          currentPanel?.();
          const overlay = document.createElement("div");
          overlay.className = "rr-suite-backdrop";
          overlay.dataset.rrSuitePanel = definition.id;
          const dialog = document.createElement("section");
          dialog.className = "rr-suite-panel";
          dialog.setAttribute("role", "dialog");
          dialog.setAttribute("aria-modal", "true");
          const headingId = `rr-suite-${definition.id}-heading`;
          dialog.setAttribute("aria-labelledby", headingId);
          const header = document.createElement("header");
          const heading = document.createElement("h2");
          heading.id = headingId;
          heading.textContent = t(zh, en);
          const button = document.createElement("button");
          button.textContent = t("\u5173\u95ED", "Close");
          button.setAttribute("aria-label", t("\u5173\u95ED\u5BF9\u8BDD\u6846", "Close dialog"));
          const body = document.createElement("div");
          body.className = "rr-suite-body";
          header.append(heading, button);
          dialog.append(header, body);
          overlay.append(dialog);
          const prior = document.activeElement;
          let renderCleanup;
          let closed = false;
          let unregisterClose = () => {
          };
          const close = () => {
            if (closed) return;
            closed = true;
            try {
              renderCleanup?.();
            } finally {
              renderCleanup = void 0;
              unregisterClose();
              overlay.remove();
              if (prior?.isConnected) prior.focus();
              if (currentPanel === close) currentPanel = void 0;
            }
          };
          currentPanel = close;
          button.onclick = close;
          overlay.addEventListener("mousedown", (e) => {
            if (e.target === overlay) close();
          });
          overlay.addEventListener("keydown", (e) => {
            if (e.key === "Escape") close();
            if (e.key === "Tab") {
              const nodes = [...dialog.querySelectorAll('button:not(:disabled),input,select,textarea,a[href],[tabindex="0"]')].filter((x) => !x.hidden);
              if (!nodes.length) return;
              const first = nodes[0], last = nodes[nodes.length - 1];
              if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
              } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
              }
            }
          });
          document.body.append(overlay);
          unregisterClose = cleanup(close);
          renderCleanup = render(body, close);
          if (closed) {
            renderCleanup?.();
            renderCleanup = void 0;
          } else button.focus();
          return close;
        },
        listen(target, event, handler, options) {
          if (!isActive()) return;
          target.addEventListener(event, handler, options);
          cleanup(() => target.removeEventListener(event, handler, options));
        },
        interval(fn, ms) {
          if (!isActive()) return 0;
          const timer = window.setInterval(() => {
            if (isActive()) fn();
          }, ms);
          cleanup(() => clearInterval(timer));
          return timer;
        },
        notice(zh, en, isError = false) {
          if (!isActive()) return;
          const el = document.createElement("div");
          el.className = "rr-suite-notice";
          el.role = isError ? "alert" : "status";
          el.textContent = t(zh, en);
          document.body.append(el);
          let unregister = () => {
          };
          const timer = window.setTimeout(() => {
            el.remove();
            unregister();
          }, 6500);
          unregister = cleanup(() => {
            clearTimeout(timer);
            el.remove();
          });
        }
      };
      try {
        await definition.setup(ctx);
      } catch (error) {
        if (isActive()) unload();
        throw error;
      }
    },
    onunload: unload
  };
}

// packages/audio/src/model.ts
function parseTime(text) {
  const value2 = text.trim().replace(",", ".");
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d{1,3})?$/.test(value2)) throw new Error("Invalid time; use seconds, mm:ss or hh:mm:ss.mmm");
  const parts = value2.split(":").map(Number);
  if (parts.length > 1 && parts.at(-1) >= 60 || parts.length === 3 && parts[1] >= 60) throw new Error("Minutes and seconds must be below 60");
  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  if (!Number.isFinite(seconds)) throw new Error("Time must be finite");
  return seconds;
}
function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "--:--";
  const ms = Math.round(seconds * 1e3), hours = Math.floor(ms / 36e5), minutes = Math.floor(ms / 6e4) % 60, whole = Math.floor(ms / 1e3) % 60;
  const fraction = ms % 1e3 ? `.${String(ms % 1e3).padStart(3, "0")}` : "";
  return `${hours ? `${String(hours).padStart(2, "0")}:` : ""}${String(minutes).padStart(2, "0")}:${String(whole).padStart(2, "0")}${fraction}`;
}
function validateRange(start, end, duration) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) throw new Error("A clip needs finite times with 0 \u2264 start < end");
  if (duration !== void 0 && (!Number.isFinite(duration) || duration <= 0 || end > duration + 1e-3)) throw new Error("Clip end exceeds the media duration or the media is not seekable");
}
function clampToClip(time, start, end) {
  return Math.max(start, Math.min(end, Number.isFinite(time) ? time : start));
}
function publicMediaURL(input) {
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("Use an absolute public HTTPS audio URL or choose a local file");
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) throw new Error("Use HTTPS media or an HTTP localhost test source");
  if (url.username || url.password || [...url.searchParams.keys()].some((key) => /token|secret|password|credential|signature|api.?key|authorization|^x-amz-|^x-goog-/i.test(key))) throw new Error("Credential-bearing and signed URLs cannot be saved; choose a stable public URL or a local file");
  url.hash = "";
  url.searchParams.sort();
  return url.href;
}
async function digest(value2) {
  const bytes = typeof value2 === "string" ? new TextEncoder().encode(value2) : value2;
  const buffer = bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : new Uint8Array(bytes).buffer;
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", buffer))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function remoteSource(url, title) {
  const normalized = publicMediaURL(url);
  return { version: 1, id: `url-${await digest(normalized)}`, kind: "remote", title: title.trim() || new URL(normalized).pathname.split("/").at(-1) || "Audio", url: normalized };
}
async function localSource(file, signal) {
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  const hash = await digest(bytes);
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  return { version: 1, id: `file-${hash}`, kind: "local", title: file.name, fileName: file.name, size: file.size, modified: file.lastModified };
}
async function importedClip(sourceId, cue) {
  validateRange(cue.start, cue.end);
  return { version: 1, id: `cue-${await digest(`${sourceId}\0${cue.start}\0${cue.end}\0${cue.text}`)}`, sourceId, title: cue.text, start: cue.start, end: cue.end };
}

// packages/audio/src/player.ts
var browserScheduler = { set: (fn, delay) => Number(setTimeout(fn, delay)), clear: (id2) => clearTimeout(id2) };
var PlaybackCoordinator = class {
  players = /* @__PURE__ */ new Set();
  add(player) {
    this.players.add(player);
    return () => this.players.delete(player);
  }
  activate(player) {
    for (const other of this.players) if (other !== player) other.pause();
  }
  dispose() {
    for (const player of [...this.players]) player.dispose();
    this.players.clear();
  }
};
var ClipPlayer = class {
  media;
  coordinator;
  report;
  scheduler;
  timer;
  loadingTimer;
  generation = 0;
  disposed = false;
  correcting = false;
  range;
  loop = false;
  current = { state: "idle", time: 0 };
  detach;
  listeners = [];
  constructor(media, coordinator, report, scheduler = browserScheduler) {
    this.media = media;
    this.coordinator = coordinator;
    this.report = report;
    this.scheduler = scheduler;
    this.detach = coordinator.add(this);
    this.on("loadedmetadata", () => {
      if (!this.currentResource() || this.media.readyState < 1) return;
      this.stopLoadingTimer();
      try {
        this.validateLoaded();
        if (this.range) this.correct(clampToClip(this.media.currentTime, this.range.start, this.range.end));
        this.emit("ready");
      } catch (error) {
        this.fail(error);
      }
    });
    this.on("durationchange", () => {
      if (this.media.readyState >= 1) {
        try {
          this.validateLoaded();
        } catch (error) {
          this.fail(error);
        }
      }
    });
    this.on("play", () => {
      if (!this.range || !this.media.src) {
        this.pause();
        this.fail("Choose a source and valid clip range first");
        return;
      }
      try {
        this.validateLoaded();
      } catch (error) {
        this.fail(error);
        return;
      }
      this.coordinator.activate(this);
      this.boundary();
      if (!this.media.paused) {
        this.emit("playing");
        this.schedule();
      }
    });
    this.on("pause", () => {
      this.generation++;
      this.stopTimer();
      if (this.current.state !== "error" && this.current.state !== "ended") this.emit("paused");
    });
    this.on("seeking", () => {
      if (!this.range || this.correcting) return;
      const next = clampToClip(this.media.currentTime, this.range.start, this.range.end);
      if (next !== this.media.currentTime) {
        this.correct(next);
        this.emit(this.media.paused ? "paused" : "playing", "seek-clamped");
      }
      this.boundary();
    });
    this.on("timeupdate", () => {
      this.boundary();
      if (this.current.state !== "error") this.emit(this.media.paused ? this.current.state : "playing");
    });
    this.on("ratechange", () => this.schedule());
    this.on("ended", () => {
      if (this.loop && this.range) {
        const generation = this.generation;
        this.correct(this.range.start);
        void this.media.play().catch((error) => {
          if (generation === this.generation) this.fail(error);
        });
      } else {
        this.stopTimer();
        this.emit("ended");
      }
    });
    this.on("error", () => this.fail(`Audio unavailable or unsupported (media error ${this.media.error?.code ?? "unknown"})`));
    this.on("waiting", () => {
      this.stopTimer();
      this.emit("loading");
    });
    this.on("playing", () => {
      if (!this.media.paused && this.range) {
        this.emit("playing");
        this.schedule();
      }
    });
  }
  get snapshot() {
    return { ...this.current };
  }
  get duration() {
    return this.currentResource() && !this.media.error && this.media.readyState >= 1 && Number.isFinite(this.media.duration) && this.media.duration > 0 ? this.media.duration : void 0;
  }
  setSource(url) {
    if (this.disposed) return;
    this.generation++;
    this.pause();
    this.stopLoadingTimer();
    this.range = void 0;
    this.media.src = url;
    this.media.load();
    this.emit("loading");
    this.loadingTimer = this.scheduler.set(() => {
      this.loadingTimer = void 0;
      this.fail("Audio unavailable: metadata loading timed out");
    }, 15e3);
  }
  clearSource() {
    if (this.disposed) return;
    this.generation++;
    this.pause();
    this.stopLoadingTimer();
    this.range = void 0;
    this.media.removeAttribute?.("src");
    this.media.load();
    this.emit("idle");
  }
  setRange(start, end, loop = this.loop) {
    if (this.disposed) throw new Error("The player is disposed");
    validateRange(start, end, this.media.readyState >= 1 ? this.duration ?? Infinity : void 0);
    this.range = { start, end };
    this.loop = loop;
    if (this.media.readyState >= 1) {
      this.correct(clampToClip(this.media.currentTime, start, end));
      if (!this.media.paused) this.boundary();
    }
    this.emit(this.media.readyState >= 1 ? this.media.currentTime >= end && this.media.paused ? "ended" : this.media.paused ? "ready" : "playing" : "loading");
    this.schedule();
  }
  setLoop(loop) {
    this.loop = loop;
  }
  seek(time) {
    if (this.disposed || !this.range) throw new Error("Choose a clip range first");
    this.validateLoaded();
    this.correct(clampToClip(time, this.range.start, this.range.end));
    this.boundary();
    if (this.media.currentTime < this.range.end) this.emit(this.media.paused ? "paused" : "playing");
  }
  async play() {
    if (this.disposed || !this.media.src || !this.range) throw new Error("Choose a source and clip range first");
    this.validateLoaded();
    if (this.media.currentTime < this.range.start || this.media.currentTime >= this.range.end) this.correct(this.range.start);
    const generation = this.generation;
    this.coordinator.activate(this);
    try {
      await this.media.play();
      if (this.disposed || generation !== this.generation) return;
      this.emit("playing");
      this.schedule();
    } catch (error) {
      if (this.disposed || generation !== this.generation) return;
      this.fail(error);
      throw error;
    }
  }
  pause() {
    this.generation++;
    this.stopTimer();
    this.media.pause();
    if (!this.disposed && this.current.state !== "error") this.emit("paused");
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.generation++;
    this.stopTimer();
    this.stopLoadingTimer();
    this.media.pause();
    for (const [event, handler] of this.listeners) this.media.removeEventListener(event, handler);
    this.listeners = [];
    this.detach();
    this.media.removeAttribute?.("src");
    this.media.load();
  }
  validateLoaded() {
    if (this.media.readyState < 1) throw new Error("Audio metadata is still loading");
    if (!this.duration) throw new Error("Media has no finite seekable duration");
    if (this.range) validateRange(this.range.start, this.range.end, this.duration);
  }
  currentResource() {
    return !this.media.currentSrc || this.media.currentSrc === this.media.src;
  }
  on(event, handler) {
    const listener = handler;
    this.listeners.push([event, listener]);
    this.media.addEventListener(event, listener);
  }
  correct(time) {
    this.correcting = true;
    try {
      this.media.currentTime = time;
    } finally {
      this.correcting = false;
    }
  }
  boundary() {
    if (!this.range || this.disposed) return;
    if (this.media.currentTime < this.range.start) this.correct(this.range.start);
    if (this.media.currentTime >= this.range.end) {
      if (this.loop && !this.media.paused) {
        this.correct(this.range.start);
        this.schedule();
      } else {
        this.media.pause();
        this.stopTimer();
        this.correct(this.range.end);
        this.emit("ended");
      }
    }
  }
  schedule() {
    this.stopTimer();
    if (this.disposed || this.media.paused || !this.range) return;
    const remaining = (this.range.end - this.media.currentTime) / Math.max(0.1, this.media.playbackRate) * 1e3;
    this.timer = this.scheduler.set(() => {
      this.timer = void 0;
      this.boundary();
      this.schedule();
    }, Math.max(10, Math.min(100, remaining)));
  }
  stopTimer() {
    if (this.timer !== void 0) {
      this.scheduler.clear(this.timer);
      this.timer = void 0;
    }
  }
  stopLoadingTimer() {
    if (this.loadingTimer !== void 0) {
      this.scheduler.clear(this.loadingTimer);
      this.loadingTimer = void 0;
    }
  }
  emit(state, warning) {
    if (this.disposed) return;
    this.current = { state, time: this.media.currentTime || 0, duration: this.duration, warning };
    this.report(this.snapshot);
  }
  fail(error) {
    if (this.disposed) return;
    this.stopTimer();
    this.stopLoadingTimer();
    this.media.pause();
    this.current = { state: "error", time: this.media.currentTime || 0, duration: this.duration, error: error instanceof Error ? error.message : String(error) };
    this.report(this.snapshot);
  }
};

// packages/audio/src/lifecycle.ts
var AudioPanelScope = class {
  controller = new AbortController();
  revisions = /* @__PURE__ */ new Map();
  get signal() {
    return this.controller.signal;
  }
  begin(channel) {
    const revision = (this.revisions.get(channel) ?? 0) + 1;
    this.revisions.set(channel, revision);
    return revision;
  }
  revision(channel) {
    return this.revisions.get(channel) ?? 0;
  }
  current(channel, revision) {
    return !this.signal.aborted && this.revision(channel) === revision;
  }
  dispose() {
    this.controller.abort();
    this.revisions.clear();
  }
};
function requireActive(signal) {
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
}
function releaseAudioURLs(urls, revoke = (url) => URL.revokeObjectURL(url)) {
  for (const url of new Set(urls.values())) revoke(url);
  urls.clear();
}

// packages/audio/src/repository.ts
var SOURCE = "rps-audio-source::";
var CLIP = "rps-audio-clip::";
function metadata(value2) {
  return JSON.stringify(value2).replace(/"(?:\\.|[^"\\])*"/g, (token) => token.replace(/[{}\[\]<>]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`));
}
var readable = (value2) => value2.replace(/\n/g, " ").replace(/[{}\[\]`]/g, (char) => `\\${char}`);
function readProperty(text, prefix) {
  const lines = text.split("\n").filter((line) => line.startsWith(prefix));
  if (lines.length !== 1) throw new Error("Expected one metadata line");
  return JSON.parse(lines[0].slice(prefix.length).trim());
}
function id(value2) {
  return typeof value2 === "string" && /^[a-zA-Z0-9_-]{8,100}$/.test(value2);
}
function object(value2) {
  return !!value2 && typeof value2 === "object" && !Array.isArray(value2);
}
function sameClip(a, b) {
  return !!a && a.version === b.version && a.id === b.id && a.sourceId === b.sourceId && a.sourceUid === b.sourceUid && a.title === b.title && a.start === b.start && a.end === b.end;
}
function parseSource(text) {
  if (!text.split("\n").some((line) => line.startsWith(SOURCE))) return void 0;
  const value2 = readProperty(text, SOURCE);
  if (!object(value2) || value2.version !== 1 || !id(value2.id) || typeof value2.title !== "string" || !["remote", "local"].includes(String(value2.kind))) throw new Error("Invalid audio-source metadata");
  if (value2.kind === "remote") {
    if (typeof value2.url !== "string") throw new Error("Missing audio URL");
    return { version: 1, id: value2.id, kind: "remote", title: value2.title, url: publicMediaURL(value2.url), ...typeof value2.duration === "number" && value2.duration > 0 ? { duration: value2.duration } : {} };
  }
  if (typeof value2.fileName !== "string" || typeof value2.size !== "number" || value2.size < 0 || typeof value2.modified !== "number") throw new Error("Invalid local audio metadata");
  return { version: 1, id: value2.id, kind: "local", title: value2.title, fileName: value2.fileName, size: value2.size, modified: value2.modified, ...typeof value2.duration === "number" && value2.duration > 0 ? { duration: value2.duration } : {} };
}
function parseClip(text) {
  if (!text.split("\n").some((line) => line.startsWith(CLIP))) return void 0;
  const value2 = readProperty(text, CLIP);
  if (!object(value2) || value2.version !== 1 || !id(value2.id) || !id(value2.sourceId) || typeof value2.title !== "string" || typeof value2.start !== "number" || typeof value2.end !== "number") throw new Error("Invalid audio-clip metadata");
  validateRange(value2.start, value2.end);
  if (value2.sourceUid !== void 0 && (typeof value2.sourceUid !== "string" || !/^[a-zA-Z0-9_-]{9}$/.test(value2.sourceUid))) throw new Error("Invalid source block UID");
  return { version: 1, id: value2.id, sourceId: value2.sourceId, sourceUid: value2.sourceUid, title: value2.title, start: value2.start, end: value2.end };
}
function sourceText(source) {
  return `Audio: ${readable(source.title)}
${SOURCE} ${metadata(source)}`;
}
function clipText(clip) {
  return `Audio clip ${formatTime(clip.start)}\u2013${formatTime(clip.end)}: ${readable(clip.title)}
${clip.sourceUid ? `source:: ((${clip.sourceUid}))
` : ""}${CLIP} ${metadata(clip)}`;
}
function replaceClipMetadata(original, clip) {
  const lines = original.split("\n"), previous = parseClip(original);
  const previousHeading = previous ? clipText(previous).split("\n")[0] : "";
  return lines.map((line, index) => line.startsWith(CLIP) ? `${CLIP} ${metadata(clip)}` : index === 0 && line === previousHeading ? clipText(clip).split("\n")[0] : previous?.sourceUid && line === `source:: ((${previous.sourceUid}))` ? `source:: ((${clip.sourceUid}))` : line).join("\n");
}
function scanLibrary(blocks) {
  const library = { sources: [], clips: [], invalid: [] };
  const seen = /* @__PURE__ */ new Set();
  for (const block of blocks) {
    if (seen.has(block.uid)) continue;
    seen.add(block.uid);
    try {
      const source = parseSource(block.text), clip = parseClip(block.text);
      if (source) library.sources.push({ uid: block.uid, source, text: block.text });
      if (clip) library.clips.push({ uid: block.uid, clip, text: block.text, pageTitle: block.pageTitle });
    } catch {
      library.invalid.push(block.uid);
    }
  }
  return library;
}
var AudioRepository = class {
  roam;
  queue = Promise.resolve();
  constructor(roam) {
    this.roam = roam;
  }
  async load() {
    return scanLibrary(await this.roam.allBlocks());
  }
  save(source, clips, pageTitle, options = {}) {
    const inputs = { source: { ...source }, clips: clips.map((clip) => ({ ...clip })), options: { ...options, expected: options.expected ? { ...options.expected } : void 0, note: options.note?.trim() } };
    const run = this.queue.then(() => this.write(inputs.source, inputs.clips, pageTitle, inputs.options));
    this.queue = run.catch(() => {
    });
    return run;
  }
  addReference(clipUid, pageTitle, signal) {
    const run = this.queue.then(async () => {
      requireActive(signal);
      if (!/^[a-zA-Z0-9_-]{9}$/.test(clipUid)) throw new Error("Invalid clip UID");
      if (!pageTitle.trim()) throw new Error("Choose a destination page");
      const block = await this.roam.getBlock(clipUid);
      requireActive(signal);
      if (!block || !parseClip(block.text)) throw new Error("Audio clip no longer exists");
      const page = await this.roam.ensurePage(pageTitle.trim());
      requireActive(signal);
      const text = `((${clipUid}))`;
      const existing = (await this.roam.allBlocks()).find((item) => item.pageUid === page.uid && item.text.trim() === text);
      requireActive(signal);
      return existing?.uid ?? await this.roam.createBlock(page.uid, text);
    });
    this.queue = run.catch(() => {
    });
    return run;
  }
  async write(source, clips, pageTitle, options) {
    const check = () => requireActive(options.signal);
    check();
    if (!pageTitle.trim()) throw new Error("Choose a destination page");
    if (options.sourcePage !== void 0 && !options.sourcePage.trim()) throw new Error("Choose a destination page");
    if (!clips.length) throw new Error("Choose at least one clip");
    parseSource(sourceText(source));
    for (const clip of clips) {
      parseClip(clipText(clip));
      if (clip.sourceId !== source.id) throw new Error("Clip belongs to a different audio source");
      validateRange(clip.start, clip.end, source.duration);
    }
    const blocks = await this.roam.allBlocks();
    check();
    const library = scanLibrary(blocks);
    const existing = /* @__PURE__ */ new Map();
    for (const record of library.clips) {
      if (existing.has(record.clip.id)) throw new Error("Duplicate clip IDs require manual review");
      existing.set(record.clip.id, record);
    }
    const sources = library.sources.filter((item) => item.source.id === source.id);
    if (sources.length > 1) throw new Error("Duplicate audio-source IDs require manual review");
    let savedSource = sources[0];
    if (savedSource && (savedSource.source.kind !== source.kind || savedSource.source.url !== source.url || savedSource.source.size !== source.size)) throw new Error("Audio-source identity conflicts with saved metadata");
    for (const clip of clips) if (existing.has(clip.id) && existing.get(clip.id).clip.sourceId !== source.id) throw new Error("Clip identity conflicts with a different source");
    if (!savedSource) {
      check();
      const page = await this.roam.ensurePage((options.sourcePage ?? "Audio sources").trim());
      check();
      const text = sourceText(source), uid = await this.roam.createBlock(page.uid, text);
      check();
      savedSource = { uid, source, text };
    }
    let targetUid;
    const result = { sourceUid: savedSource.uid, records: [], created: 0, updated: 0, skipped: 0 };
    for (let index = 0; index < clips.length; index++) {
      check();
      const clip = { ...clips[index], sourceUid: savedSource.uid };
      let record = existing.get(clip.id);
      if (record) {
        if (record.clip.sourceId !== source.id) throw new Error("Clip identity conflicts with a different source");
        if (options.overwrite) {
          const live = await this.roam.getBlock(record.uid);
          check();
          if (!live) throw new Error("Clip was removed; reload the library");
          const current = parseClip(live.text);
          if (options.expected && !sameClip(current, options.expected)) throw new Error("Clip changed since loading; reload before editing");
          const text = replaceClipMetadata(live.text, clip);
          if (text !== live.text) {
            check();
            await this.roam.updateBlock(record.uid, text);
            check();
            result.updated++;
          } else result.skipped++;
          record = { uid: record.uid, clip, text, pageTitle: record.pageTitle };
        } else result.skipped++;
      } else {
        if (!targetUid) {
          check();
          targetUid = (await this.roam.ensurePage(pageTitle.trim())).uid;
          check();
        }
        const text = clipText(clip);
        check();
        const uid = await this.roam.createBlock(targetUid, text);
        check();
        record = { uid, clip, text, pageTitle };
        existing.set(clip.id, record);
        result.created++;
      }
      if (options.note?.trim() && clips.length === 1) {
        const normalizedNote = options.note.trim();
        const noteID = `rps-audio-note-id:: ${await digest(`${clip.id}\0${normalizedNote}`)}`;
        check();
        const current = await this.roam.getBlock(record.uid);
        check();
        const sameNote = current?.children?.some((child) => child.text.split("\n").includes(noteID) || child.text.replace(/(?:^|\n)rps-audio-note-id::[^\n]*/g, "").trim() === normalizedNote);
        if (!sameNote) {
          check();
          await this.roam.createBlock(record.uid, `${normalizedNote}
${noteID}`);
          check();
        }
      }
      result.records.push(record);
      options.progress?.(index + 1, clips.length);
      check();
    }
    return result;
  }
};

// packages/audio/src/subtitles.ts
function requireCurrentPreview(previewText, previewSource, text, sourceId) {
  if (!previewSource || previewText !== text || previewSource !== sourceId) throw new Error("Subtitle preview changed; preview again");
}
function plainCue(text) {
  return text.replace(/<\/?(?:c(?:\.[^>]+)?|v(?:\s+[^>]+)?|lang(?:\s+[^>]+)?|b|i|u|ruby|rt)>/gi, "").replace(/<\d{2}:\d{2}(?::\d{2})?\.\d{3}>/g, "").replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g, (entity) => ({ "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'", "&nbsp;": " " })[entity] ?? entity);
}
function parseSubtitles(input) {
  const lines = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  const cues = [], errors = [];
  let cursor = 0;
  while (cursor < lines.length) {
    if (!lines[cursor].trim() || /^WEBVTT(?:\s|$)/.test(lines[cursor])) {
      cursor++;
      continue;
    }
    if (/^(NOTE|STYLE|REGION)(?:\s|$)/.test(lines[cursor])) {
      while (cursor < lines.length && lines[cursor].trim()) cursor++;
      continue;
    }
    let line = cursor;
    if (!lines[line].includes("-->") && lines[line + 1]?.includes("-->")) line++;
    const time = lines[line].match(/^\s*(\S+)\s+-->\s+(\S+)(?:\s+.*)?$/);
    if (!time) {
      errors.push({ line: cursor + 1, message: "Expected an SRT/WebVTT timestamp range" });
      while (cursor < lines.length && lines[cursor].trim()) cursor++;
      continue;
    }
    let end = line + 1;
    while (end < lines.length && lines[end].trim()) end++;
    try {
      const start = parseTime(time[1]), stop = parseTime(time[2]);
      validateRange(start, stop);
      const text = plainCue(lines.slice(line + 1, end).join("\n"));
      if (!text.trim()) throw new Error("Empty subtitle cue");
      cues.push({ start, end: stop, text, line: line + 1 });
    } catch (error) {
      errors.push({ line: line + 1, message: error instanceof Error ? error.message : String(error) });
    }
    cursor = end;
  }
  return { cues, errors };
}

// packages/audio/src/demo.ts
function demoWav(seconds = 8) {
  const rate = 16e3, samples = Math.floor(seconds * rate);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 60) throw new Error("Demo duration must be 0\u201360 seconds");
  const bytes = new Uint8Array(44 + samples * 2), view = new DataView(bytes.buffer);
  const text = (offset, value2) => [...value2].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let sample = 0; sample < samples; sample++) {
    const time = sample / rate, frequency = Math.floor(time) % 2 ? 660 : 440, edge = Math.min(1, time % 1 * 40, (1 - time % 1) * 40);
    view.setInt16(44 + sample * 2, Math.round(Math.sin(time * frequency * Math.PI * 2) * 0.12 * edge * 32767), true);
  }
  return bytes;
}

// packages/audio/src/index.ts
var element = (tag, text = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
var css = `.rps-audio input:not([type=checkbox]),.rps-audio textarea{border:1px solid #8886;border-radius:4px;padding:6px;background:Canvas;color:CanvasText;box-sizing:border-box;max-width:100%}.rps-audio button{margin:4px;padding:6px 10px;cursor:pointer}.rps-audio button:disabled{opacity:.55;cursor:default}.rps-audio label{display:inline-block;margin:5px 8px 5px 0}.rps-audio .rps-audio-wide{display:block;width:100%}.rps-audio .rps-audio-status{white-space:pre-wrap;min-height:1.4em}.rps-audio :focus-visible{outline:2px solid #427bd2;outline-offset:2px}.rps-audio details{padding:5px;border-bottom:1px solid #8884}.rps-audio li{margin:5px 0}`;
function describeError(ctx, error) {
  const text = error instanceof Error ? error.message : String(error);
  const translations = [
    [/metadata is still loading/, "\u97F3\u9891\u5143\u6570\u636E\u4ECD\u5728\u52A0\u8F7D\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002"],
    [/finite seekable duration|not seekable/, "\u97F3\u9891\u6CA1\u6709\u53EF\u5B9A\u4F4D\u7684\u6709\u9650\u65F6\u957F\u3002\u76F4\u64AD\u6D41\u6682\u4E0D\u652F\u6301\u3002"],
    [/end exceeds/, "\u7247\u6BB5\u7ED3\u675F\u65F6\u95F4\u8D85\u51FA\u97F3\u9891\u65F6\u957F\u3002"],
    [/0 ≤ start < end/, "\u65F6\u95F4\u8303\u56F4\u5FC5\u987B\u6EE1\u8DB3 0 \u2264 \u5F00\u59CB\u65F6\u95F4 < \u7ED3\u675F\u65F6\u95F4\u3002"],
    [/Invalid time|below 60|Time must/, "\u65F6\u95F4\u683C\u5F0F\u65E0\u6548\uFF0C\u8BF7\u7528\u79D2\u6570\u6216 \u65F6:\u5206:\u79D2.\u6BEB\u79D2\u3002"],
    [/Credential-bearing|signed URLs/, "\u94FE\u63A5\u5305\u542B\u51ED\u636E\u6216\u7B7E\u540D\u53C2\u6570\uFF0C\u4E0D\u80FD\u5B58\u5165\u7B14\u8BB0\uFF1B\u8BF7\u9009\u62E9\u7A33\u5B9A\u516C\u5F00\u94FE\u63A5\u6216\u672C\u5730\u6587\u4EF6\u3002"],
    [/HTTPS|absolute public/, "\u8BF7\u8F93\u5165\u516C\u5F00 HTTPS \u97F3\u9891\u94FE\u63A5\uFF0C\u6216\u9009\u62E9\u672C\u5730\u6587\u4EF6\u3002"],
    [/changed since loading/, "\u7247\u6BB5\u5DF2\u88AB\u5176\u4ED6\u64CD\u4F5C\u4FEE\u6539\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u65B0\u7F16\u8F91\u3002"],
    [/Duplicate.*IDs|identity conflicts/, "\u68C0\u6D4B\u5230\u91CD\u590D\u6216\u51B2\u7A81\u7684\u6765\u6E90\u6807\u8BC6\uFF0C\u8BF7\u5148\u68C0\u67E5\u5DF2\u6709\u7B14\u8BB0\u3002"],
    [/source and clip range|source and valid/, "\u8BF7\u5148\u9009\u62E9\u97F3\u9891\u5E76\u8BBE\u7F6E\u6709\u6548\u7684\u7247\u6BB5\u8303\u56F4\u3002"],
    [/Choose a destination page/, "\u8BF7\u586B\u5199\u76EE\u6807\u9875\u9762\u3002"],
    [/Choose at least one clip/, "\u8BF7\u81F3\u5C11\u9009\u62E9\u4E00\u4E2A\u7247\u6BB5\u3002"],
    [/Audio unavailable|not supported|NotSupportedError/, "\u97F3\u9891\u4E0D\u53EF\u7528\u3001\u7F51\u7EDC\u5931\u8D25\u6216\u6D4F\u89C8\u5668\u4E0D\u652F\u6301\u6B64\u683C\u5F0F\u3002"],
    [/not allowed|NotAllowedError|user.*interact/i, "\u6D4F\u89C8\u5668\u672A\u5141\u8BB8\u64AD\u653E\uFF0C\u8BF7\u70B9\u51FB\u64AD\u653E\u6309\u94AE\u91CD\u8BD5\u3002"],
    [/no longer exists|removed/, "\u6765\u6E90\u5757\u5DF2\u88AB\u79FB\u9664\uFF0C\u8BF7\u5237\u65B0\u7247\u6BB5\u5E93\u3002"],
    [/Save a clip before/, "\u8BF7\u5148\u4FDD\u5B58\u7247\u6BB5\uFF0C\u518D\u521B\u5EFA\u5F15\u7528\u3002"],
    [/Preview.*again|preview.*changed/i, "\u97F3\u9891\u6216\u5B57\u5E55\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9884\u89C8\u5B57\u5E55\u540E\u5BFC\u5165\u3002"],
    [/Cancelled|AbortError/, "\u64CD\u4F5C\u5DF2\u53D6\u6D88\u3002\u5DF2\u5B8C\u6210\u7684\u5199\u5165\u4F1A\u4FDD\u7559\uFF0C\u540E\u7EED\u5199\u5165\u5DF2\u505C\u6B62\u3002"]
  ];
  const translation = translations.find(([pattern]) => pattern.test(text));
  return ctx.t(translation?.[1] ?? `\u64CD\u4F5C\u5931\u8D25\uFF1A${text}`, text);
}
function openPlayer(ctx, services, initial) {
  ctx.openPanel("\u97F3\u9891\u7247\u6BB5\u4E0E\u7B14\u8BB0", "Audio snippets and notes", (body) => {
    body.classList.add("rps-audio");
    const style = element("style");
    style.textContent = css;
    body.append(style);
    const action = (zh, en, fn) => {
      const node = element("button", ctx.t(zh, en));
      node.type = "button";
      node.onclick = fn;
      return node;
    };
    const field = (zh, en, value2 = "", wide = false) => {
      const label = element("label", ctx.t(zh, en)), input = element("input");
      input.value = value2;
      input.type = "text";
      if (wide) {
        input.className = "rps-audio-wide";
        label.className = "rps-audio-wide";
      }
      label.append(input);
      body.append(label);
      return input;
    };
    const remote = field("\u516C\u5F00\u97F3\u9891 URL", "Public audio URL", "", true), sourceTitle = field("\u97F3\u9891\u540D\u79F0", "Audio title", "", true);
    const status = element("p");
    status.className = "rps-audio-status";
    status.setAttribute("role", "status");
    const audio = element("audio");
    audio.controls = true;
    audio.preload = "metadata";
    audio.style.width = "100%";
    audio.setAttribute("aria-label", ctx.t("\u97F3\u9891\u64AD\u653E\u5668", "Audio player"));
    const sourceStatus = element("p", ctx.t("\u8BF7\u9009\u62E9\u97F3\u9891\u3002", "Choose an audio source."));
    let disposed = false, selected, editing, draftId = crypto.randomUUID(), busy = false;
    const scope = new AudioPanelScope();
    let invalidateSubtitlePreview = () => {
    };
    let library = { sources: [], clips: [], invalid: [] }, libraryRequest = 0;
    let inlineDisposers = [];
    const states = { idle: ["\u672A\u52A0\u8F7D", "Idle"], loading: ["\u52A0\u8F7D\u4E2D", "Loading"], ready: ["\u53EF\u64AD\u653E", "Ready"], playing: ["\u64AD\u653E\u4E2D", "Playing"], paused: ["\u5DF2\u6682\u505C", "Paused"], ended: ["\u7247\u6BB5\u7ED3\u675F", "Clip ended"], error: ["\u64AD\u653E\u5931\u8D25", "Playback failed"] };
    const playerStatus = element("p");
    playerStatus.setAttribute("role", "status");
    const player = new ClipPlayer(audio, services.coordinator, (value2) => {
      if (disposed) return;
      const state = states[value2.state];
      playerStatus.textContent = `${ctx.t(...state)} \xB7 ${formatTime(value2.time)} / ${formatTime(value2.duration ?? NaN)}${value2.warning ? ctx.t(" \xB7 \u8FDB\u5EA6\u5DF2\u9650\u5236\u5728 A\u2013B \u8303\u56F4\u5185", " \xB7 Seek restricted to A\u2013B range") : ""}${value2.error ? ` \xB7 ${describeError(ctx, value2.error)}` : ""}`;
    });
    const chooser = element("input");
    chooser.type = "file";
    chooser.accept = "audio/*,.wav,.mp3,.m4a,.ogg,.flac,.opus,.aac";
    chooser.setAttribute("aria-label", ctx.t("\u9009\u62E9\u672C\u5730\u97F3\u9891", "Choose local audio"));
    const start = field("\u5F00\u59CB A", "Start A", "00:00"), end = field("\u7ED3\u675F B", "End B", ""), title = field("\u7247\u6BB5\u6807\u9898", "Clip title", "", true);
    const loopLabel = element("label"), loop = element("input");
    loop.type = "checkbox";
    loopLabel.append(loop, document.createTextNode(ctx.t("A\u2013B \u5FAA\u73AF", "Loop A\u2013B")));
    loop.onchange = () => player.setLoop(loop.checked);
    const destination = field("\u4FDD\u5B58\u5230\u9875\u9762", "Save to page", ctx.storage.get("audioDestination", "Audio notes"), true);
    const sourceDestination = field("\u97F3\u9891\u6765\u6E90\u5E93\u9875\u9762", "Source library page", ctx.storage.get("audioSourcePage", "Audio sources"), true);
    const noteLabel = element("label", ctx.t("\u8FFD\u52A0\u7B14\u8BB0\uFF08\u4FDD\u7559\u5DF2\u6709\u7B14\u8BB0\uFF09", "Append note (preserves existing notes)")), note = element("textarea");
    note.rows = 3;
    note.className = "rps-audio-wide";
    noteLabel.className = "rps-audio-wide";
    noteLabel.append(note);
    body.append(noteLabel);
    const setSource = (source, url, record) => {
      if (disposed || busy) return;
      scope.begin("source");
      scope.begin("subtitle-file");
      invalidateSubtitlePreview();
      selected = source;
      editing = record;
      draftId = record?.clip.id ?? crypto.randomUUID();
      sourceTitle.value = source.title;
      remote.value = source.url ?? "";
      title.value = record?.clip.title ?? "";
      start.value = formatTime(record?.clip.start ?? 0);
      end.value = record ? formatTime(record.clip.end) : "";
      note.value = "";
      sourceStatus.textContent = `${source.title} \xB7 ${source.kind === "local" ? ctx.t("\u672C\u5730\u6587\u4EF6\uFF1B\u5173\u95ED\u9762\u677F\u540E\u9700\u91CD\u65B0\u9009\u62E9\u540C\u4E00\u6587\u4EF6", "Local file; reselect it after closing this panel") : ctx.t("\u516C\u5F00\u94FE\u63A5", "Public URL")}`;
      player.pause();
      if (url) {
        player.setSource(url);
        if (record) {
          try {
            player.setRange(record.clip.start, record.clip.end, loop.checked);
          } catch (error) {
            status.textContent = describeError(ctx, error);
          }
        }
      } else {
        player.clearSource();
        status.textContent = ctx.t("\u6B64\u672C\u5730\u6587\u4EF6\u5C1A\u672A\u9009\u62E9\u3002\u8BF7\u91CD\u65B0\u9009\u62E9\u540C\u4E00\u6587\u4EF6\u4EE5\u64AD\u653E\u3002", "Reselect this local file before playback.");
      }
    };
    const chooseFile = async (file) => {
      if (disposed || busy) return;
      const request = scope.begin("source"), previous = editing;
      try {
        const source = await localSource(file, scope.signal);
        if (!scope.current("source", request) || busy) return;
        let url = services.localURLs.get(source.id);
        if (!url) {
          url = URL.createObjectURL(file);
          services.localURLs.set(source.id, url);
        }
        const existing = previous?.clip.sourceId === source.id ? previous : void 0;
        setSource(source, url, existing);
      } catch (error) {
        if (scope.current("source", request)) status.textContent = describeError(ctx, error);
      }
    };
    chooser.onchange = () => {
      const file = chooser.files?.[0];
      if (file) void chooseFile(file);
    };
    const loadRemote = action("\u52A0\u8F7D\u94FE\u63A5", "Load URL", () => {
      if (disposed || busy) return;
      const request = scope.begin("source");
      void remoteSource(remote.value, sourceTitle.value).then((source) => {
        if (scope.current("source", request)) setSource(source, source.url);
      }).catch((error) => {
        if (scope.current("source", request)) status.textContent = describeError(ctx, error);
      });
    });
    remote.oninput = () => scope.begin("source");
    const demo = action("\u64AD\u653E\u6D4B\u8BD5\u97F3\u9891\uFF088 \u79D2\uFF09", "Use test audio (8 seconds)", () => {
      const bytes = demoWav();
      void chooseFile(new File([new Uint8Array(bytes).buffer], "Roam test tone.wav", { type: "audio/wav", lastModified: 0 }));
    });
    const sourceControls = document.createDocumentFragment();
    sourceControls.append(loadRemote, chooser, demo, sourceStatus, audio, playerStatus);
    body.insertBefore(sourceControls, start.parentElement);
    const range = () => {
      const a = parseTime(start.value), b = parseTime(end.value);
      validateRange(a, b, player.duration);
      return { start: a, end: b };
    };
    const play = action("\u64AD\u653E\u7247\u6BB5", "Play clip", () => {
      try {
        const value2 = range();
        player.setRange(value2.start, value2.end, loop.checked);
        void player.play().catch((error) => {
          status.textContent = describeError(ctx, error);
        });
      } catch (error) {
        status.textContent = describeError(ctx, error);
      }
    });
    body.append(
      loopLabel,
      play,
      action("\u6682\u505C", "Pause", () => player.pause()),
      action("\u4ECE A \u91CD\u64AD", "Restart at A", () => {
        try {
          player.seek(parseTime(start.value));
          play.click();
        } catch (error) {
          status.textContent = describeError(ctx, error);
        }
      }),
      action("\u7528\u5F53\u524D\u4F4D\u7F6E\u8BBE\u7F6E A", "Set A from playhead", () => {
        start.value = formatTime(audio.currentTime);
      }),
      action("\u7528\u5F53\u524D\u4F4D\u7F6E\u8BBE\u7F6E B", "Set B from playhead", () => {
        end.value = formatTime(audio.currentTime);
      }),
      action("\u6D4F\u89C8\u6574\u6BB5\u97F3\u9891", "Browse full audio", () => {
        try {
          if (!player.duration) throw new Error("Audio metadata is still loading");
          loop.checked = false;
          player.setRange(0, player.duration, false);
          status.textContent = ctx.t("\u73B0\u5728\u53EF\u4EE5\u5728\u5B8C\u6574\u97F3\u9891\u4E2D\u5B9A\u4F4D\uFF0C\u518D\u8BBE\u7F6E A \u548C B\u3002", "Seek anywhere in the source, then set A and B.");
        } catch (error) {
          status.textContent = describeError(ctx, error);
        }
      })
    );
    const loaded = () => {
      if (!selected || disposed || !player.duration) return;
      if (!end.value) end.value = formatTime(player.duration);
      try {
        const value2 = range();
        player.setRange(value2.start, value2.end, loop.checked);
      } catch (error) {
        status.textContent = describeError(ctx, error);
      }
    };
    audio.addEventListener("loadedmetadata", loaded);
    const savedInfo = element("p");
    body.append(savedInfo);
    const save = action("\u4FDD\u5B58\u7247\u6BB5\u4E0E\u7B14\u8BB0", "Save clip and note", () => {
      void saveDraft();
    });
    const saveDraft = async () => {
      if (busy || disposed) return;
      try {
        if (!selected) throw new Error("Choose a source and clip range first");
        if (!player.duration) throw new Error("Audio metadata is still loading");
        const value2 = range();
        const source = { ...selected, title: sourceTitle.value.trim() || selected.title, duration: player.duration };
        const clip = { version: 1, id: draftId, sourceId: source.id, title: title.value.trim() || `${source.title} ${formatTime(value2.start)}\u2013${formatTime(value2.end)}`, ...value2 };
        const selection = scope.revision("source"), noteText = note.value, page = destination.value, sourcePage = sourceDestination.value;
        busy = true;
        save.disabled = true;
        status.textContent = ctx.t("\u4FDD\u5B58\u4E2D\u2026", "Saving\u2026");
        const result = await services.repository.save(source, [clip], page, { overwrite: true, expected: editing?.clip, note: noteText, sourcePage, signal: scope.signal });
        if (!scope.current("source", selection) || draftId !== clip.id) return;
        selected = source;
        editing = result.records[0];
        if (note.value === noteText) note.value = "";
        savedInfo.textContent = ctx.t(`\u5DF2\u4FDD\u5B58\u7247\u6BB5\uFF1A${editing.uid}`, `Saved clip: ${editing.uid}`);
        status.textContent = ctx.t("\u4FDD\u5B58\u5B8C\u6210\uFF0C\u5DF2\u6709\u624B\u5199\u5185\u5BB9\u4E0E\u7B14\u8BB0\u5DF2\u4FDD\u7559\u3002", "Saved. Existing handwritten content and notes were preserved.");
        await ctx.storage.set("audioDestination", page);
        if (disposed) return;
        await ctx.storage.set("audioSourcePage", sourcePage);
        if (!disposed) await loadLibrary();
      } catch (error) {
        if (!disposed) status.textContent = describeError(ctx, error);
      } finally {
        busy = false;
        if (!disposed) save.disabled = false;
      }
    };
    body.append(save, action("\u65B0\u5EFA\u53E6\u4E00\u4E2A\u7247\u6BB5", "New clip from this source", () => {
      if (busy || disposed) return;
      scope.begin("source");
      editing = void 0;
      draftId = crypto.randomUUID();
      title.value = "";
      note.value = "";
      savedInfo.textContent = "";
    }));
    body.append(action("\u5728\u5176\u4ED6\u9875\u9762\u5F15\u7528\u6B64\u7247\u6BB5", "Reference this clip on another page", () => {
      void (async () => {
        if (busy || disposed) return;
        try {
          if (!editing) throw new Error("Save a clip before creating a reference");
          busy = true;
          const uid = await services.repository.addReference(editing.uid, destination.value, scope.signal);
          if (!disposed) {
            status.textContent = ctx.t("\u5DF2\u521B\u5EFA\u666E\u901A\u5757\u5F15\u7528\uFF0C\u5F15\u7528\u5171\u4EAB\u540C\u4E00\u7247\u6BB5\u3002", "Created a normal block reference to the same clip.");
            await ctx.roam.open(uid);
          }
        } catch (error) {
          if (!disposed) status.textContent = describeError(ctx, error);
        } finally {
          busy = false;
        }
      })();
    }));
    const importSection = element("details"), importSummary = element("summary", ctx.t("\u5BFC\u5165 SRT / WebVTT \u5B57\u5E55", "Import SRT / WebVTT subtitles"));
    importSection.append(importSummary);
    const subtitleFile = element("input");
    subtitleFile.type = "file";
    subtitleFile.accept = ".srt,.vtt,text/vtt,text/plain";
    subtitleFile.setAttribute("aria-label", ctx.t("\u9009\u62E9\u5B57\u5E55\u6587\u4EF6", "Choose subtitle file"));
    const subtitleText = element("textarea");
    subtitleText.rows = 5;
    subtitleText.className = "rps-audio-wide";
    subtitleText.setAttribute("aria-label", ctx.t("\u5B57\u5E55\u5185\u5BB9", "Subtitle text"));
    const importStatus = element("p");
    importStatus.className = "rps-audio-status";
    importStatus.setAttribute("role", "status");
    const cueList = element("div");
    let parsed = { cues: [], errors: [] }, checked = [], importController;
    let previewText = "", previewSource = "";
    invalidateSubtitlePreview = () => {
      parsed = { cues: [], errors: [] };
      checked = [];
      previewText = "";
      previewSource = "";
      cueList.replaceChildren();
      importButton.disabled = true;
      importStatus.textContent = ctx.t("\u97F3\u9891\u6216\u5B57\u5E55\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9884\u89C8\u3002", "Audio or subtitles changed. Preview again before importing.");
    };
    subtitleText.oninput = () => {
      scope.begin("subtitle-file");
      invalidateSubtitlePreview();
    };
    const parse = () => {
      if (busy || disposed) return;
      invalidateSubtitlePreview();
      if (subtitleText.value.length > 2e6) {
        importStatus.textContent = ctx.t("\u5B57\u5E55\u8D85\u8FC7 200 \u4E07\u5B57\u7B26\uFF0C\u8BF7\u62C6\u5206\u540E\u5BFC\u5165\u3002", "Subtitle text exceeds 2 million characters; split it before import.");
        return;
      }
      parsed = parseSubtitles(subtitleText.value);
      checked = [];
      cueList.replaceChildren();
      previewText = subtitleText.value;
      previewSource = selected?.id ?? "";
      importButton.disabled = !parsed.cues.length || !previewSource;
      importStatus.textContent = ctx.t(`${parsed.cues.length} \u4E2A\u6709\u6548\u7247\u6BB5\uFF0C${parsed.errors.length} \u4E2A\u9519\u8BEF\u3002`, `${parsed.cues.length} valid cues, ${parsed.errors.length} errors.`);
      if (parsed.errors.length) {
        const errors = element("pre", parsed.errors.map((error) => ctx.t(`\u7B2C ${error.line} \u884C\uFF1A\u65F6\u95F4\u6216\u5B57\u5E55\u683C\u5F0F\u65E0\u6548\u3002`, `Line ${error.line}: ${error.message}`)).join("\n"));
        cueList.append(errors);
      }
      const list = element("ol");
      parsed.cues.forEach((cue) => {
        const li = element("li"), label = element("label"), checkbox = element("input");
        checkbox.type = "checkbox";
        checkbox.checked = true;
        checked.push(checkbox);
        label.append(checkbox, document.createTextNode(`${formatTime(cue.start)}\u2013${formatTime(cue.end)} ${cue.text}`));
        li.append(label);
        list.append(li);
      });
      cueList.append(list);
    };
    subtitleFile.onchange = () => {
      const file = subtitleFile.files?.[0];
      if (file && !busy) {
        const request = scope.begin("subtitle-file");
        invalidateSubtitlePreview();
        if (file.size > 2e6) {
          importStatus.textContent = ctx.t("\u5B57\u5E55\u6587\u4EF6\u8D85\u8FC7 2 MB\uFF0C\u8BF7\u62C6\u5206\u540E\u5BFC\u5165\u3002", "Subtitle file exceeds 2 MB; split it before importing.");
          return;
        }
        void file.text().then((value2) => {
          if (scope.current("subtitle-file", request)) {
            subtitleText.value = value2;
            parse();
          }
        }).catch((error) => {
          if (scope.current("subtitle-file", request)) importStatus.textContent = describeError(ctx, error);
        });
      }
    };
    const importButton = action("\u5BFC\u5165\u6240\u9009\u7247\u6BB5", "Import selected cues", () => {
      void runImport();
    });
    importButton.disabled = true;
    const cancelImport = action("\u53D6\u6D88\u5BFC\u5165", "Cancel import", () => importController?.abort());
    cancelImport.disabled = true;
    const runImport = async () => {
      if (busy || disposed) return;
      let completed = 0;
      try {
        if (!selected) throw new Error("Choose a source and clip range first");
        if (!player.duration) throw new Error("Audio metadata is still loading");
        requireCurrentPreview(previewText, previewSource, subtitleText.value, selected.id);
        const sourceSnapshot = { ...selected, duration: player.duration };
        const cues = parsed.cues.filter((_, index) => checked[index]?.checked);
        if (!cues.length) throw new Error("Choose at least one clip");
        for (const cue of cues) validateRange(cue.start, cue.end, player.duration);
        const page = destination.value, sourcePage = sourceDestination.value;
        busy = true;
        importButton.disabled = true;
        save.disabled = true;
        cancelImport.disabled = false;
        subtitleText.readOnly = true;
        subtitleFile.disabled = true;
        importController = new AbortController();
        const clips = [];
        for (const cue of cues) {
          if (importController.signal.aborted) throw new DOMException("Cancelled", "AbortError");
          clips.push(await importedClip(sourceSnapshot.id, cue));
        }
        const result = await services.repository.save(sourceSnapshot, clips, page, { signal: importController.signal, sourcePage, progress: (done, total) => {
          completed = done;
          if (!disposed) importStatus.textContent = ctx.t(`\u5BFC\u5165 ${done}/${total}\u2026`, `Importing ${done}/${total}\u2026`);
        } });
        if (!disposed) {
          importStatus.textContent = ctx.t(`\u65B0\u5EFA ${result.created} \u4E2A\uFF0C\u5DF2\u5B58\u5728 ${result.skipped} \u4E2A\uFF1B\u5DF2\u6709\u7247\u6BB5\u548C\u624B\u5199\u4FEE\u6539\u4FDD\u7559\u3002`, `Created ${result.created}; kept ${result.skipped} existing cues and their edits.`);
          await loadLibrary();
        }
      } catch (error) {
        if (!disposed) importStatus.textContent = importController?.signal.aborted ? ctx.t(`\u5BFC\u5165\u5DF2\u53D6\u6D88\uFF0C\u5DF2\u5904\u7406 ${completed} \u4E2A\u3002\u5DF2\u4FDD\u5B58\u7247\u6BB5\u4F1A\u4FDD\u7559\uFF1B\u91CD\u8BD5\u4F1A\u53BB\u91CD\u3002`, `Import cancelled after ${completed} cues. Saved clips remain; retry deduplicates them.`) : describeError(ctx, error);
      } finally {
        busy = false;
        if (!disposed) {
          importButton.disabled = previewText !== subtitleText.value || previewSource !== selected?.id || !parsed.cues.length;
          save.disabled = false;
          cancelImport.disabled = true;
          subtitleText.readOnly = false;
          subtitleFile.disabled = false;
        }
      }
    };
    importSection.append(subtitleFile, subtitleText, action("\u9884\u89C8\u5B57\u5E55", "Preview subtitles", parse), importButton, cancelImport, importStatus, cueList);
    body.append(importSection);
    const librarySummary = element("h3", ctx.t("\u7247\u6BB5\u5E93", "Clip library")), search = element("input");
    search.type = "search";
    search.placeholder = ctx.t("\u641C\u7D22\u7247\u6BB5\u4E0E\u97F3\u9891", "Search clips and sources");
    search.setAttribute("aria-label", search.placeholder);
    const libraryList = element("div"), libraryStatus = element("p");
    libraryStatus.setAttribute("role", "status");
    body.append(librarySummary, search, action("\u5237\u65B0\u7247\u6BB5\u5E93", "Refresh library", () => {
      void loadLibrary();
    }), libraryStatus, libraryList, status);
    const renderLibrary = () => {
      inlineDisposers.forEach((dispose) => dispose());
      inlineDisposers = [];
      libraryList.replaceChildren();
      const query = search.value.toLocaleLowerCase();
      const clips = library.clips.filter((record) => `${record.clip.title} ${record.pageTitle ?? ""} ${library.sources.find((source) => source.source.id === record.clip.sourceId)?.source.title ?? ""}`.toLocaleLowerCase().includes(query));
      libraryStatus.textContent = ctx.t(`${clips.length} \u4E2A\u7247\u6BB5\uFF0C${library.invalid.length} \u4E2A\u65E0\u6548\u5143\u6570\u636E\u5757\u3002`, `${clips.length} clips; ${library.invalid.length} blocks with invalid metadata.`);
      if (!clips.length) libraryList.append(element("p", ctx.t("\u8FD8\u6CA1\u6709\u5339\u914D\u7684\u7247\u6BB5\u3002\u9009\u62E9\u97F3\u9891\u5E76\u4FDD\u5B58\u4E00\u4E2A\uFF0C\u6216\u5BFC\u5165\u5B57\u5E55\u3002", "No matching clips. Choose audio and save a clip, or import subtitles.")));
      let shown = 0;
      const list = element("ol");
      libraryList.append(list);
      const more = action("\u663E\u793A\u66F4\u591A", "Show more", () => append());
      const append = () => {
        clips.slice(shown, shown + 100).forEach((record) => {
          const li = element("li"), source = library.sources.find((item) => item.source.id === record.clip.sourceId)?.source;
          li.append(element("span", `${record.clip.title} \xB7 ${formatTime(record.clip.start)}\u2013${formatTime(record.clip.end)} \xB7 ${record.pageTitle ?? ""}`));
          li.append(action("\u6253\u5F00\u6765\u6E90\u5757", "Open clip block", () => {
            void ctx.roam.open(record.uid).catch((error) => {
              status.textContent = describeError(ctx, error);
            });
          }));
          if (source) {
            li.append(action("\u8F7D\u5165\u6B64\u7247\u6BB5", "Load clip", () => setSource(source, source.kind === "remote" ? source.url : services.localURLs.get(source.id), record)), action("\u72EC\u7ACB\u64AD\u653E\u5668", "Separate player", () => {
              const url = source.kind === "remote" ? source.url : services.localURLs.get(source.id);
              if (!url) {
                status.textContent = ctx.t("\u8BF7\u5148\u91CD\u65B0\u9009\u62E9\u6B64\u672C\u5730\u97F3\u9891\u6587\u4EF6\u3002", "Reselect this local audio file first.");
                return;
              }
              const container = element("div"), media = element("audio"), info = element("p");
              media.controls = true;
              media.preload = "metadata";
              media.style.width = "100%";
              media.setAttribute("aria-label", record.clip.title);
              const bounded = new ClipPlayer(media, services.coordinator, (snapshot) => {
                const state = states[snapshot.state];
                info.textContent = `${ctx.t(...state)} ${formatTime(snapshot.time)}${snapshot.error ? ` \xB7 ${describeError(ctx, snapshot.error)}` : ""}`;
              });
              const ready = () => {
                try {
                  bounded.setRange(record.clip.start, record.clip.end);
                } catch (error) {
                  info.textContent = describeError(ctx, error);
                }
              };
              media.addEventListener("loadedmetadata", ready);
              bounded.setSource(url);
              container.append(media, info);
              container.append(action("\u64AD\u653E\u6B64\u7247\u6BB5", "Play this clip", () => {
                try {
                  bounded.setRange(record.clip.start, record.clip.end);
                  void bounded.play().catch((error) => {
                    info.textContent = describeError(ctx, error);
                  });
                } catch (error) {
                  info.textContent = describeError(ctx, error);
                }
              }));
              let closed = false;
              const close = () => {
                if (closed) return;
                closed = true;
                media.removeEventListener("loadedmetadata", ready);
                bounded.dispose();
                container.remove();
              };
              container.append(action("\u5173\u95ED\u64AD\u653E\u5668", "Close player", close));
              inlineDisposers.push(close);
              li.append(container);
            }));
          } else li.append(element("span", ctx.t("\u97F3\u9891\u6765\u6E90\u8BB0\u5F55\u7F3A\u5931\uFF0C\u8BF7\u68C0\u67E5\u539F\u59CB\u5757\u3002", "Audio source record is missing; inspect the original block.")));
          list.append(li);
        });
        shown += 100;
        more.hidden = shown >= clips.length;
      };
      libraryList.append(more);
      append();
    };
    const loadLibrary = async () => {
      const request = ++libraryRequest;
      libraryStatus.textContent = ctx.t("\u8BFB\u53D6\u7247\u6BB5\u5E93\u2026", "Reading clip library\u2026");
      try {
        const result = await services.repository.load();
        if (disposed || request !== libraryRequest) return;
        library = result;
        renderLibrary();
      } catch (error) {
        if (!disposed) libraryStatus.textContent = describeError(ctx, error);
      }
    };
    search.oninput = renderLibrary;
    if (initial) setSource(initial.source, initial.source.kind === "remote" ? initial.source.url : services.localURLs.get(initial.source.id), initial.record);
    void loadLibrary();
    return () => {
      disposed = true;
      scope.dispose();
      libraryRequest++;
      importController?.abort();
      inlineDisposers.forEach((dispose) => dispose());
      audio.removeEventListener("loadedmetadata", loaded);
      player.dispose();
      releaseAudioURLs(services.localURLs);
    };
  });
}
var index_default = definePlugin({ id: "roam-audio-snippets", title: ["\u97F3\u9891\u7247\u6BB5\u7B14\u8BB0", "Audio snippets"], setup(ctx) {
  const services = { repository: new AudioRepository(ctx.roam), coordinator: new PlaybackCoordinator(), localURLs: /* @__PURE__ */ new Map() };
  ctx.command("\u97F3\u9891\uFF1A\u7247\u6BB5\u64AD\u653E\u5668\u4E0E\u7B14\u8BB0", "Audio: clip player and notes", () => openPlayer(ctx, services));
  ctx.cleanup(() => {
    services.coordinator.dispose();
    releaseAudioURLs(services.localURLs);
  });
} });
export {
  index_default as default
};
//# sourceMappingURL=extension.js.map
