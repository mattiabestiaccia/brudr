// prova_mod.mjs: runs the pannelli mod against a fake brudr and a fake core.
//
// Usage: node personal/pannelli/prova_mod.mjs <mod folder> <brudr-pannelli.json> [<brudr-verticale.json> [<brudr-verticale-2.json>]]
// Prints one JSON object: for each scenario, what the window shows at the end.
// "alberoOrizzontale" is the tab bar the mod draws in brudr-pannelli, call by call
// (test-dati/albero-orizzontale.json keeps it as drawn before the vertical bar existed);
// with the vertical layout, "verticale" runs the same mod as the bar of brudr-verticale, and
// "alberoVerticale" is that bar call by call (test-dati/albero-verticale.json keeps it as drawn
// before brudr-verticale-2); with brudr-verticale-2, "piede" runs it as the sidebar's foot, with
// the panels' menu, the column moved to the bottom and the dropdown.
//
// The fake brudr does what src/window.rs does with a layout, in the parts the
// mod meets: terminal_ended drops an ended block from the layout in memory;
// save() writes layout_sync::without_clicks (the tree as it is now, clicks put
// back as the file has them) unless the file changed meanwhile; layout.switch
// saves, then loads; an edited layout file is applied (check_layout_file) with
// the clicks (hidden, active) kept; layout.select fails on a missing child.
// The fake core keeps named terminals with labels (hc run/get/rm).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [modDir, layoutFile, verticaleFile, verticale2File] = process.argv.slice(2);
if (!modDir || !layoutFile) {
  console.error("usage: node prova_mod.mjs <mod folder> <brudr-pannelli.json> [<brudr-verticale.json> [<brudr-verticale-2.json>]]");
  process.exit(64);
}

const APP = "/app", NOME = "brudr-pannelli";
const percorso = (nome) => `${APP}/layouts/${nome}.json`;
const clone = (x) => JSON.parse(JSON.stringify(x));
function trova(n, id) {
  if (!n || typeof n !== "object") return null;
  if (n.id === id) return n;
  for (const c of n.children ?? []) {
    const f = trova(c, id);
    if (f) return f;
  }
  return null;
}
const nodi = (n) => [n, ...(n.children ?? []).flatMap(nodi)];

class Brudr {
  constructor(testo, nome = NOME) {
    this.nome = nome; // the active layout (shared key "layout")
    this.layout = percorso(nome);
    this.file = new Map([[this.layout, testo]]);
    this.core = new Map();
    this.chiamateCore = [];
    this.n = 0;
    this.falliti = [];
    this.avvisi = [];
    this.attese = new Set();
    this.timer = [];
    this.cadenze = []; // timer.every callbacks: the scenarios run them by hand
    this.eventi = [];
    this.condivisi = new Map(); // the mods' shared keys
    this.comandi = []; // every run(name, args)
    this.elencoRevisioni = []; // what pr-revisione-ai elenco answers
    this.macchine = [{ name: null, layout: "ready" }]; // machines()
    this.elenchiRemoti = {}; // machine -> its list (null: it fails; absent: no pr-revisione-ai there)
    this.fileChrome = null;
    this.chrome = null;
    this.scritto = "";
    this.spazi = null; // spaces(): null keeps the one space with one tab
    this.finestra = null; // window(): null keeps the Mac without buttons
    this.props = null; // the block's props
    this.esecuzioni = []; // exec(): [program, ...args]
    this.brudrWeb = true; // brudr-web --controlla
    this.agenti = []; // agents()
    this.tasti = []; // keys()
    this.carica();
  }

  // ---- layout, as src/window.rs and src/layout_sync.rs
  static tra(file, ora) {
    const s = {};
    for (const n of nodi(ora)) {
      const f = trova(file, n.id);
      if (!f) continue;
      const c = {};
      if (Boolean(n.hidden) !== Boolean(f.hidden)) c.hidden = Boolean(n.hidden);
      if (n.active !== f.active) c.active = n.active;
      if (Object.keys(c).length) s[n.id] = c;
    }
    return s;
  }
  static applica(s, radice) {
    for (const [id, c] of Object.entries(s)) {
      const n = trova(radice, id);
      if (!n) continue;
      if ("hidden" in c) n.hidden = c.hidden;
      if ("active" in c && (n.children ?? []).some((x) => x.id === c.active)) n.active = c.active;
    }
  }
  static senzaClic(file, ora) {
    const out = clone(ora);
    for (const n of nodi(out)) {
      const f = trova(file, n.id);
      if (!f) continue;
      if ("hidden" in f) n.hidden = f.hidden; else delete n.hidden;
      if ("active" in f) n.active = f.active; else delete n.active;
    }
    return out;
  }
  carica() {
    const testo = this.file.get(this.layout);
    const n = JSON.parse(testo);
    const clic = this.chrome ? Brudr.tra(this.fileChrome, this.chrome) : {};
    this.scritto = testo;
    this.fileChrome = n;
    this.chrome = clone(n);
    Brudr.applica(clic, this.chrome);
  }
  salva() {
    const modificato = Brudr.senzaClic(this.fileChrome, this.chrome);
    if (JSON.stringify(modificato) === JSON.stringify(this.fileChrome)) return;
    if (this.scritto && this.file.get(this.layout) !== this.scritto) return; // theirs wins
    const testo = JSON.stringify(modificato, null, 2) + "\n";
    this.file.set(this.layout, testo);
    this.scritto = testo;
    this.fileChrome = modificato;
  }
  controllaFile() {
    const testo = this.file.get(this.layout);
    if (testo === this.scritto) return;
    const n = JSON.parse(testo);
    const clic = Brudr.tra(this.fileChrome, this.chrome);
    this.scritto = testo;
    this.fileChrome = n;
    this.chrome = clone(n);
    Brudr.applica(clic, this.chrome);
  }
  // terminal_ended: the shown block of an ended terminal leaves the layout in memory.
  // `vicino`: also as remove_inner (src/layout.rs) does with a stack's active
  // child: the neighbor that slides into its place (or the last one) becomes
  // active. The Neovim scenarios below were written without it and keep the
  // removed id as active; the view scenario uses it.
  terminaleFinito(nome, vicino = false) {
    for (const n of nodi(this.chrome)) {
      const i = (n.children ?? []).findIndex((c) => c.content?.terminal === nome);
      if (i < 0) continue;
      const [via] = n.children.splice(i, 1);
      if (vicino && n.active === via.id) n.active = (n.children[i] ?? n.children[n.children.length - 1])?.id;
    }
  }
  run(nome, a = {}) {
    if (nome === "layout.select") {
      const s = trova(this.chrome, a.stack);
      if (!s || !(s.children ?? []).some((c) => c.id === a.child)) {
        this.falliti.push(`layout.select failed: no stack ${JSON.stringify(a.stack)} with a child ${JSON.stringify(a.child)}`);
      } else s.active = a.child;
    } else if (nome === "layout.show" || nome === "layout.hide") {
      const n = trova(this.chrome, a.id);
      if (n) n.hidden = nome === "layout.hide";
    } else if (nome === "layout.switch") {
      this.salva();
      this.carica();
    } else if (nome === "layout.resize") {
      const n = trova(this.chrome, a.id);
      if (n && a.px != null) n.size = { px: a.px };
    }
    this.comandi.push([nome, a]);
    return null;
  }

  // exec: the fake pr-revisione-ai answers the list set in elencoRevisioni (null: it fails); on another
  // machine (sh with `on`) the one in elenchiRemoti; brudr-web --controlla answers brudrWeb (true: ok,
  // false: something missing, null: not installed); mkdir does nothing.
  exec(comando, args = [], o) {
    if (o?.on) {
      (this.chiamateRemote ??= []).push(o.on);
      const l = this.elenchiRemoti[o.on];
      if (comando !== "sh" || args?.[3] !== "pr-revisione-ai" || l === undefined) return { code: 127, stdout: "", stderr: "non c'è" };
      return l === null ? { code: 1, stdout: "", stderr: "boom" } : { code: 0, stdout: JSON.stringify({ mostrate: l.length, totale: l.length, revisioni: l }), stderr: "" };
    }
    this.esecuzioni.push([comando, ...args]);
    if (comando.endsWith("/brudr-web")) {
      if (this.brudrWeb === null) throw new Error(`spawn ${comando} ENOENT`);
      return this.brudrWeb ? { code: 0, stdout: "ok\n", stderr: "" } : { code: 1, stdout: "", stderr: "brudr-web: missing chromium" };
    }
    if (comando.endsWith("/pr-revisione-ai")) {
      return this.elencoRevisioni === null ? { code: 1, stdout: "", stderr: "boom" }
        : { code: 0, stdout: JSON.stringify({ mostrate: this.elencoRevisioni.length, totale: this.elencoRevisioni.length, revisioni: this.elencoRevisioni }), stderr: "" };
    }
    return { code: 0, stdout: "", stderr: "" };
  }

  // ---- core
  hc(args) {
    this.chiamateCore.push(args);
    const [verbo, ...resto] = args;
    const nome = resto[resto.length - 1];
    if (verbo === "get") {
      const r = this.core.get(nome);
      return r ? { code: 0, stdout: JSON.stringify(r), stderr: "" } : { code: 3, stdout: "", stderr: "not_found" };
    }
    if (verbo === "rm") {
      const r = this.core.get(nome);
      if (r && r.state !== "live") this.core.delete(nome);
      return { code: r ? 0 : 3, stdout: "", stderr: "" };
    }
    if (verbo === "run") {
      const n = resto[resto.indexOf("--name") + 1];
      if (this.core.get(n)?.state === "live") return { code: 1, stdout: "", stderr: "name_taken" };
      const labels = {};
      resto.forEach((x, i) => {
        if (x === "--label") {
          const [k, v] = resto[i + 1].split("=");
          labels[k] = v;
        }
      });
      const r = { address: `t${++this.n}`, name: n, state: "live", labels };
      this.core.set(n, r);
      return { code: 0, stdout: JSON.stringify(r), stderr: "" };
    }
    return { code: 1, stdout: "", stderr: "not in the fake core" };
  }
  // hc kill on a terminal made with --rm: the record goes, the block's stream ends.
  uccidi(nome, vicino = false) {
    this.core.delete(nome);
    this.terminaleFinito(nome, vicino);
  }
}

// ---- the modules the mod imports
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "prova-mod-"));
const scrivi = (rel, testo) => {
  fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
  fs.writeFileSync(path.join(tmp, rel), testo);
};
for (const f of fs.readdirSync(modDir)) if (f.endsWith(".js")) scrivi(`mod/${f}`, fs.readFileSync(path.join(modDir, f)));
scrivi("mod/package.json", '{"type":"module"}');
// The status rows of brudr-verticale's sidebar, beside the pannelli mod.
const statoDir = path.join(modDir, "..", "stato-laterale");
if (verticaleFile) {
  scrivi("stato/main.js", fs.readFileSync(path.join(statoDir, "main.js")));
  scrivi("stato/package.json", '{"type":"module"}');
}
const pacchetto = (nome, corpo) => {
  scrivi(`node_modules/${nome}/package.json`, JSON.stringify({ name: nome, type: "module", main: "index.js" }));
  scrivi(`node_modules/${nome}/index.js`, corpo);
};
pacchetto("gpui-kit", `
export class View {}
export const div = () => globalThis.ELEMENTO("div");
export const svg = (p) => globalThis.ELEMENTO("svg", p);
export const image = (p) => globalThis.ELEMENTO("image", p);`);
pacchetto("gpui-base", `
export const h_flex = () => globalThis.ELEMENTO("h_flex");
export const v_flex = () => globalThis.ELEMENTO("v_flex");
export const ScrollHandle = { new: () => ({ scroll_to_item() {} }) };
export const HoverCard = { new: (id) => globalThis.ELEMENTO("HoverCard", id) };`);
pacchetto("herdr", `
const b = () => globalThis.BRUDR;
const clone = (x) => JSON.parse(JSON.stringify(x));
export const spaces = () => clone(b().spazi ?? [{ id: "sp1", active: true, folder: "/progetto", machine: null, tabs: [{ id: "tb1", name: "tb1", active: true }] }]);
export const panes = () => [];
export const focused = () => null;
export const terminals = () => clone([...b().core.values()]);
export const layout = () => clone(b().chrome);
export const theme = () => new Proxy({}, { get: (_t, k) => String(k) });
export const run = (n, a) => b().run(n, a);
export const hc = async (args) => b().hc(args);
export const exec = async (c, a, o) => b().exec(c, a, o);
export const machines = () => clone(b().macchine);
export const home = () => "/casa";
export const appHome = () => "${APP}";
export const strips = () => b().strisce ?? { current: "", strips: [] };
export const readTextFile = async (p, o) => b().file.get(o?.on ? o.on + ":" + p : p) ?? null;
export const writeTextFile = async (p, testo, atteso) => {
  if ((b().file.get(p) ?? null) !== atteso) throw new Error("stale snapshot");
  b().file.set(p, testo);
  b().eventi.push(p);
  return null;
};
export const watchFolder = () => Promise.reject(new Error("no watch in the fake brudr")); // the mod falls back to its timer
export const shared = (k) => (k === "layout" ? b().nome : b().condivisi.get(k) ?? null);
export const notify = (n) => { b().avvisi.push(n.body); return null; };
export const openOverlay = (o) => { const id = "ov" + ((b().overlay ??= []).push(clone(o))); return id; };
export const closeOverlay = (id) => { (b().chiusi ??= []).push(id); return null; };
export const updates = () => ({ app: { ready: b().pronto ?? null } });
export const window = () => clone(b().finestra ?? { platform: "macos", titlebar: "none", buttons: false, maximized: false, fullscreen: false, active: true });
export const props = () => clone(b().props);
export const agents = () => clone(b().agenti ?? []);
export const keys = () => clone(b().tasti ?? []);
export const settings = () => ({ zoom: 1 });
// No mod command arrives in these scenarios: nextCommand rejects, as when the app shuts down.
export const nextCommand = () => Promise.reject(new Error("herdr-app is shutting down"));
export const setShared = (k, v) => { b().condivisi.set(k, clone(v)); return null; };`);
globalThis.MEMORIA = new Map(); // localStorage, new for each scenario
globalThis.localStorage = { getItem: (k) => MEMORIA.get(k) ?? null, setItem: (k, v) => MEMORIA.set(k, String(v)) };

// An element records what the mod asks of it, in order: its kind (and the svg's or
// image's path), every style call with its arguments (a function as "f", a hover's style
// drawn on an element of its own), its children. forma() gives that record as plain data.
globalThis.ELEMENTO = (tipo = "div", arg = null) => {
  const e = { tipo, arg, id: null, click: null, wheel: null, figli: [], chiamate: [] };
  const p = new Proxy(e, {
    get(t, k) {
      if (k === "_e") return t;
      if (k === "id") return (x) => ((t.id = x), t.chiamate.push(["id", x]), p);
      if (k === "on_click") return (f) => ((t.click = f), t.chiamate.push(["on_click", "f"]), p);
      if (k === "on_scroll_wheel") return (f) => ((t.wheel = f), t.chiamate.push(["on_scroll_wheel", "f"]), p);
      if (k === "child") return (c) => (t.figli.push(c), t.chiamate.push(["child"]), p);
      if (k === "children") return (cs) => (t.figli.push(...cs), t.chiamate.push(["children", cs.length]), p);
      if (k === "when") return (c, f) => (c ? f(p) : p);
      if (k === "trigger" || k === "content") return (c) => (t.figli.push(c), t.chiamate.push([k]), p);
      // brudr refuses anything but text (herdr-app check: "tooltip(text) expects a string").
      if (k === "tooltip") return (x) => {
        if (typeof x !== "string") globalThis.BRUDR?.falliti.push(`tooltip(${JSON.stringify(x) ?? "undefined"}) on ${t.id ?? t.tipo}`);
        t.chiamate.push(["tooltip", x]);
        return p;
      };
      if (k === "hover") return (f) => {
        const s = globalThis.ELEMENTO("stile");
        f(s);
        t.chiamate.push(["hover", forma(s)]);
        return p;
      };
      return (...a) => (t.chiamate.push([k, ...a.map((x) => (typeof x === "function" ? "f" : x?._e ? forma(x) : x))]), p);
    },
  });
  return p;
};
function forma(x) {
  const t = x?._e;
  if (!t) return x ?? null;
  return { tipo: t.tipo, arg: t.arg, chiamate: t.chiamate, figli: t.figli.map(forma) };
}
const { default: Pannelli } = await import(pathToFileURL(path.join(tmp, "mod", "main.js")).href);
const StatoLaterale = verticaleFile ? (await import(pathToFileURL(path.join(tmp, "stato", "main.js")).href)).default : null;

function cx(b) {
  const c = {
    spawn(f) {
      const pr = Promise.resolve().then(() => f(c));
      b.attese.add(pr);
      pr.catch((e) => b.falliti.push(`mod error: ${e?.stack ?? e}`)).finally(() => b.attese.delete(pr));
    },
    notify() {},
    timer: { after: (_ms, f) => b.timer.push(() => f(c)), every: (_ms, f) => b.cadenze.push(() => f(c)) },
  };
  return c;
}

function trovaElemento(e, id) {
  const t = e?._e;
  if (!t) return null;
  if (t.id === id) return t;
  for (const f of t.figli) {
    const x = trovaElemento(f, id);
    if (x) return x;
  }
  return null;
}

async function quieto(b, v) {
  for (let i = 0; i < 100; i++) {
    b.albero = v.render(cx(b));
    if (b.attese.size) {
      await Promise.allSettled([...b.attese]);
      continue;
    }
    if (b.timer.length) {
      b.timer.splice(0).forEach((f) => f());
      continue;
    }
    if (b.eventi.length) {
      b.eventi.splice(0);
      b.controllaFile();
      continue;
    }
    return;
  }
  b.falliti.push("never quiet");
}

async function clic(b, v, child) {
  const e = trovaElemento(b.albero, `pannello-${child}`);
  if (!e?.click) {
    b.falliti.push(`no button for ${child}`);
    return;
  }
  e.click(null, cx(b));
  await quieto(b, v);
}

function esito(b) {
  const body = trova(b.chrome, "panel-body"), panel = trova(b.chrome, "panel");
  const suDisco = trova(JSON.parse(b.file.get(b.layout)), "panel-body");
  return {
    falliti: b.falliti,
    avvisi: b.avvisi,
    blocchi: (body?.children ?? []).map((c) => c.id),
    blocchiSuDisco: (suDisco?.children ?? []).map((c) => c.id),
    neovimSuDisco: (suDisco?.children ?? []).find((c) => c.id === "neovim") ?? null,
    attivo: body?.active ?? null,
    visibile: Boolean(panel && !panel.hidden),
    nvim: b.core.get("brudr-nvim") ?? null,
  };
}

async function avvioNeovim() {
  globalThis.MEMORIA = new Map();
  const b = new Brudr(fs.readFileSync(layoutFile, "utf8"));
  globalThis.BRUDR = b;
  b.core.set("mac/brudr-nvim", { address: "mac/t1", name: "brudr-nvim", state: "live",
    labels: { "brudr.panel": "nvim", "brudr.private": "1" } });
  const v = new Pannelli();
  v.init(null, cx(b));
  const hc = b.hc.bind(b);
  b.hc = (args) => args[0] === "run" ? { code: 1, stderr: "launch failed" } : hc(args);
  const stato = () => clone({ ...esito(b), errore: v.errori.nvim });
  await quieto(b, v);
  await clic(b, v, "neovim");
  const guasto = stato();
  b.hc = hc;
  await clic(b, v, "neovim");
  const riprova = stato();
  await clic(b, v, "neovim");
  b.core.get("brudr-nvim").labels["brudr.private"] = "0";
  await clic(b, v, "neovim");
  return [guasto, riprova, stato()];
}

// Scenario: Neovim shown, its terminal killed, brudr saves (or not yet) before
// the mod looks; then two clicks on the Neovim button (hide, show).
async function scenario(salvaPrima) {
  globalThis.MEMORIA = new Map();
  const b = new Brudr(fs.readFileSync(layoutFile, "utf8"));
  globalThis.BRUDR = b;
  const v = new Pannelli();
  v.init(null, cx(b));
  await quieto(b, v);
  await clic(b, v, "neovim");
  const prima = esito(b);
  const primo = prima.nvim?.address ?? null;
  b.uccidi("brudr-nvim");
  if (salvaPrima) b.salva();
  await quieto(b, v);
  const dopoChiusura = esito(b);
  await clic(b, v, "neovim");
  const nascosto = esito(b);
  await clic(b, v, "neovim");
  b.salva(); // a later save keeps what the file says now
  const nuovo = b.core.get("brudr-nvim");
  return { prima, dopoChiusura, nascosto, dopo: { ...esito(b), nuovoTerminale: Boolean(nuovo) && nuovo.address !== primo } };
}

// Scenario: the layout file already lost the Neovim block (an earlier session
// saved it so, as on the author's Mac on 23 November); the panel is closed; one click.
async function fileSenzaNeovim() {
  const d = JSON.parse(fs.readFileSync(layoutFile, "utf8"));
  const body = trova(d, "panel-body");
  body.children = body.children.filter((c) => c.id !== "neovim");
  globalThis.MEMORIA = new Map();
  const b = new Brudr(JSON.stringify(d, null, 2) + "\n");
  globalThis.BRUDR = b;
  const v = new Pannelli();
  v.init(null, cx(b));
  await quieto(b, v);
  const prima = esito(b);
  await clic(b, v, "neovim");
  b.salva();
  return { prima, dopo: { ...esito(b), nuovoTerminale: Boolean(b.core.get("brudr-nvim")) } };
}

async function browser() {
  globalThis.MEMORIA = new Map();
  const b = new Brudr(fs.readFileSync(layoutFile, "utf8"));
  globalThis.BRUDR = b;
  const v = new Pannelli();
  v.init(null, cx(b));
  await quieto(b, v);
  const pulsante = trovaElemento(b.albero, "pannello-browser").figli;
  await clic(b, v, "browser");
  const aperto = esito(b);
  await clic(b, v, "browser");
  const chiuso = esito(b);
  const chiamatePrimaDiNeovim = b.chiamateCore.length;
  await clic(b, v, "neovim");
  await clic(b, v, "browser");
  return { pulsante, aperto, chiuso, ritorno: esito(b), chiamatePrimaDiNeovim, chiamate: b.chiamateCore,
    memorizzato: JSON.parse(MEMORIA.get("panels")) };
}

// Browser on Linux: the web block when brudr-web says Hyprland and Chromium are there, the
// side-by-side window of brudr-pannello browser when it is missing or not installed.
async function browserLinux() {
  const giro = async (brudrWeb) => {
    globalThis.MEMORIA = new Map();
    const b = new Brudr(fs.readFileSync(layoutFile, "utf8"));
    globalThis.BRUDR = b;
    b.finestra = LINUX;
    b.brudrWeb = brudrWeb;
    const v = new Pannelli();
    v.init(null, cx(b));
    await quieto(b, v);
    b.esecuzioni = [];
    await clic(b, v, "browser");
    const aperto = esito(b);
    await clic(b, v, "browser");
    return { aperto, chiuso: esito(b), esecuzioni: b.esecuzioni, errore: v.errori.web ?? null };
  };
  return { pronto: await giro(true), manca: await giro(false), assente: await giro(null) };
}

// Scenario: Superfile's Nushell view (spf-apri starts brudr-spf-vista and
// selects its block; q selects Superfile again and the view's terminal ends).
async function vista() {
  globalThis.MEMORIA = new Map();
  const b = new Brudr(fs.readFileSync(layoutFile, "utf8"));
  globalThis.BRUDR = b;
  const v = new Pannelli();
  v.init(null, cx(b));
  await quieto(b, v);
  const apri = async () => { // what spf-apri does in the panel
    b.core.set("brudr-spf-vista", { address: `t${++b.n}`, name: "brudr-spf-vista", state: "live",
      labels: { "brudr.panel": "spf-vista", "brudr.private": "1" } });
    b.run("layout.select", { stack: "panel-body", child: "spf-vista" });
    await quieto(b, v);
  };
  const stato = () => ({ ...esito(b), pannello: v.attivo().p?.child ?? null });
  await clic(b, v, "files");
  const superfile = stato();
  const scrittePrima = [...b.file.values()].join();
  await apri();
  const aperta = stato();
  // q: spf-apri's view selects Superfile, then ends; its block was hidden: no view, no drop.
  b.run("layout.select", { stack: "panel-body", child: "files" });
  b.core.delete("brudr-spf-vista");
  await quieto(b, v);
  const chiusa = { ...stato(), fileUguale: [...b.file.values()].join() === scrittePrima };
  // The view's terminal killed while shown: brudr drops its block, Superfile slides in.
  await apri();
  b.uccidi("brudr-spf-vista", true);
  await quieto(b, v);
  b.salva();
  const uccisa = stato();
  // A view left under Neovim comes back with the Superfile button.
  await apri();
  await clic(b, v, "neovim");
  const sottoNeovim = stato();
  await clic(b, v, "files");
  const ritorno = stato();
  // Superfile's button while the view is shown hides the panel, like Superfile's.
  await clic(b, v, "files");
  const nascosta = stato();
  return { superfile, aperta, chiusa, uccisa, sottoNeovim, ritorno, nascosta,
    memorizzato: JSON.parse(MEMORIA.get("panels") ?? "{}") };
}

// Scenario: the Revisioni panel (a mod block) and its web view revisioni-web (the V1
// prototype, selected by the revisioni mod): no core, the button stays lit on the view,
// a click hides the panel, the next one shows the mod again.
async function revisioni() {
  globalThis.MEMORIA = new Map();
  const b = new Brudr(fs.readFileSync(layoutFile, "utf8"));
  globalThis.BRUDR = b;
  const v = new Pannelli();
  v.init(null, cx(b));
  await quieto(b, v);
  const stato = () => ({ ...esito(b), pannello: v.attivo().p?.child ?? null });
  await clic(b, v, "revisioni");
  const aperto = stato();
  b.run("layout.select", { stack: "panel-body", child: "revisioni-web" });
  await quieto(b, v);
  const web = stato();
  await clic(b, v, "revisioni");
  const nascosto = stato();
  await clic(b, v, "revisioni");
  return { aperto, web, nascosto, ritorno: stato(), chiamate: b.chiamateCore, memorizzato: JSON.parse(MEMORIA.get("panels") ?? "{}") };
}

// Scenario: the purple dot on Revisioni (nuove.js): a review of an open PR nobody opened in
// the panel lights it; opening it (the revisioni mod asks through the shared key) puts it out;
// the executor redoing the page for the same head does not relight it, a new head does; a
// merged or closed PR, a review with no page, and a failing executor change nothing; a
// restart keeps what was seen.
async function pallino() {
  globalThis.MEMORIA = new Map();
  const b = new Brudr(fs.readFileSync(layoutFile, "utf8"));
  globalThis.BRUDR = b;
  const CART = "/casa/.local/state/pr-revisione", VISTE = `${APP}/data/pannelli/revisioni-viste.json`;
  const pagina = (testa) => JSON.stringify({ header: { facts: [{ label: "PR", text: "#1" }, { label: "Head", text: "`" + testa + "`" }] }, sections: [] });
  const rev = (nome, stato, generata, extra = {}) => ({ nome, stato, generata, titolo: nome, repo: "o/r", numero: 1,
    cartella: `${CART}/${nome}`, pagina_json: `${CART}/${nome}/pagina.json`, ...extra });
  const metti = (nome, testa) => b.file.set(`${CART}/${nome}/pagina.json`, pagina(testa));
  metti("o-r-1", "aaaaaaa"); metti("o-r-2", "ccccccc"); metti("o-r-3", "ddddddd");
  b.elencoRevisioni = [rev("o-r-1", "aperta", 1), rev("o-r-2", "unita", 1), rev("o-r-3", "bozza", 1, { pagina_json: null })];
  let v = new Pannelli();
  v.init(null, cx(b));
  await quieto(b, v);
  const punto = () => {
    const e = trovaElemento(b.albero, "pallino-revisioni");
    return { acceso: Boolean(e) };
  };
  const stato = () => ({ ...punto(), nuove: b.condivisi.get("revisioni.nuove"), viste: JSON.parse(b.file.get(VISTE) ?? "{}"),
    falliti: b.falliti, avvisi: b.avvisi });
  const rileggi = async () => { b.cadenze.forEach((f) => f()); await quieto(b, v); };
  const apertaDa = async (nome, n) => { b.condivisi.set("revisioni.aperta", { nome, n }); await quieto(b, v); };
  const out = {};
  out.nuova = stato(); // o-r-1 open with a page and never seen; o-r-2 merged, o-r-3 without a page: only o-r-1
  out.soloRevisioni = ["files", "neovim", "changes", "quota", "tasti", "privato", "browser"]
    .every((c) => !JSON.stringify(trovaElemento(b.albero, `pannello-${c}`).figli.map((f) => f?._e?.id ?? null)).includes("pallino-revisioni"));
  await apertaDa("o-r-1", 1);
  out.vista = stato(); // opened in the panel: out
  b.elencoRevisioni = [rev("o-r-1", "aperta", 2), rev("o-r-2", "unita", 1), rev("o-r-3", "bozza", 1, { pagina_json: null })];
  await rileggi();
  out.stessaTesta = stato(); // the executor redid the page, same head: still out
  metti("o-r-1", "bbbbbbb");
  b.elencoRevisioni = [rev("o-r-1", "aperta", 3), rev("o-r-2", "unita", 1)];
  await rileggi();
  out.testaNuova = stato(); // a new head: on again
  await apertaDa("o-r-1", 2);
  out.dopoLaTestaNuova = stato();
  metti("o-r-4", "eeeeeee");
  b.elencoRevisioni = [rev("o-r-4", "bozza", 1), rev("o-r-1", "aperta", 3)];
  await rileggi();
  out.bozza = stato(); // a draft PR counts
  b.elencoRevisioni = null; // the executor fails: nothing changes
  await rileggi();
  out.esecutoreGuasto = stato();
  b.elencoRevisioni = [rev("o-r-4", "unita", 2), rev("o-r-1", "aperta", 3)];
  await rileggi();
  out.unita = stato(); // merged: out
  b.elencoRevisioni = [rev("o-r-4", "bozza", 2), rev("o-r-1", "aperta", 3)];
  await rileggi();
  const prima = b.file.get(VISTE);
  b.condivisi.set("revisioni.nuove", ["vecchio"]);
  globalThis.MEMORIA = new Map();
  v = new Pannelli(); // a restart: the seen state is in the file, the persisted shared key is replaced
  v.init(null, cx(b));
  await quieto(b, v);
  out.riavvio = { ...stato(), fileUguale: b.file.get(VISTE) === prima };
  await apertaDa("../x", 3); // a name that is not a review's: nothing written
  out.nomeStorto = { viste: Object.keys(JSON.parse(b.file.get(VISTE))), falliti: b.falliti };
  // Another connected machine: its reviews light the dot under «<machine>:<name>», a machine
  // without pr-revisione-ai is not a source, one that fails keeps its last list, and opening the
  // review there puts it out with the head read on that machine.
  b.macchine = [{ name: null, layout: "ready" }, { name: "omarchy", layout: "ready" }, { name: "senza", layout: "ready" }, { name: "spenta", layout: "unavailable" }];
  b.file.set(`omarchy:${CART}/o-r-1/pagina.json`, pagina("fffffff"));
  b.elenchiRemoti = { omarchy: [rev("o-r-1", "aperta", 1)] };
  b.chiamateRemote = [];
  await rileggi();
  out.remota = { ...stato(), macchineChieste: [...new Set(b.chiamateRemote)] };
  b.elenchiRemoti = { omarchy: null }; // fails: the last list stays
  await rileggi();
  out.remotaGuasta = stato();
  await apertaDa("omarchy:o-r-1", 4);
  out.remotaVista = stato();
  return out;
}

// Three tabs of one space: the default name, one working, one waiting.
const SPAZI = [{ id: "sp1", active: true, folder: "/progetto", machine: null, branch: "main", tabs: [
  { id: "tb1", name: "tb1", active: true },
  { id: "tb2", name: "lavoro", status: "working" },
  { id: "tb3", name: "un nome di scheda molto lungo", status: "blocked" }] }];
const LINUX = { platform: "linux", titlebar: "none", buttons: true, maximized: false, fullscreen: false, active: true };

// The horizontal bar of brudr-pannelli, call by call: on the Mac with one tab and the panel
// closed; on Linux (window buttons) with three tabs, Neovim shown and an error message.
async function alberoOrizzontale() {
  globalThis.MEMORIA = new Map();
  const b = new Brudr(fs.readFileSync(layoutFile, "utf8"));
  globalThis.BRUDR = b;
  const v = new Pannelli();
  v.init(null, cx(b));
  await quieto(b, v);
  const mac = forma(b.albero);
  b.spazi = SPAZI;
  b.finestra = LINUX;
  await clic(b, v, "neovim");
  v.errori.quota = "brudr-quota: prova";
  await quieto(b, v);
  return { mac, linux: forma(b.albero), falliti: b.falliti };
}

// The vertical bar of brudr-verticale (props.verticale), call by call: wide on Linux with three
// tabs, Neovim shown and an error message, then the rail. test-dati/albero-verticale.json keeps it
// as drawn before brudr-verticale-2 (props.laterale) existed: the first version stays as it is.
async function alberoVerticale() {
  globalThis.MEMORIA = new Map();
  const b = new Brudr(fs.readFileSync(verticaleFile, "utf8"), "brudr-verticale");
  globalThis.BRUDR = b;
  b.props = { verticale: true };
  b.spazi = SPAZI;
  b.finestra = LINUX;
  const v = new Pannelli();
  v.init(null, cx(b));
  await quieto(b, v);
  await clic(b, v, "neovim");
  v.errori.quota = "brudr-quota: prova";
  await quieto(b, v);
  const larga = forma(b.albero);
  trova(b.chrome, "barra-schede").size = { px: 44 };
  await quieto(b, v);
  return { larga, binario: forma(b.albero), falliti: b.falliti };
}

// What a drawn element shows: its ids in order, and the arguments of one call of one element.
const ids = (e) => (e?._e ? [e._e.id, ...e._e.figli.flatMap(ids)].filter(Boolean) : []);
const chiamata = (e, nome) => e?.chiamate.find((c) => c[0] === nome)?.slice(1) ?? null;
const svgDi = (e) => e?.figli.map((f) => f?._e).find((f) => f?.tipo === "svg")?.arg ?? null;
// The icons that could be drawn at a zero size: an svg or image that is a flex item (its parent is
// h_flex, v_flex or a div with flex()) without flex_none shrinks to its min-content, 0, when its
// row or column runs out of room, and gpui logs "can't render at a zero size" for it. A parent
// of fixed size (size(n), as the window buttons and the rail's cells) never runs out of room.
const flessibile = (t) => (t.tipo === "h_flex" || t.tipo === "v_flex" || t.chiamate.some((c) => c[0] === "flex"))
  && !t.chiamate.some((c) => c[0] === "size");
function restringibili(e, padre = null) {
  const t = e?._e;
  if (!t) return [];
  const qui = (t.tipo === "svg" || t.tipo === "image") && padre && flessibile(padre) && !t.chiamate.some((c) => c[0] === "flex_none")
    ? [`${t.arg} in ${padre.id ?? padre.tipo}`] : [];
  return [...qui, ...t.figli.flatMap((f) => restringibili(f, t))];
}
// The text an element shows (not its tooltips): the strings among its children, all the way down.
const testi = (e) => (e?._e ? e._e.figli.flatMap((f) => (typeof f === "string" ? [f] : testi(f))) : []);

// The same mod as the bar of brudr-verticale (props.verticale): wide with names, then a rail by
// its button and by dragging; the keeper puts back an ended panel's block in brudr-verticale.json.
async function verticale() {
  globalThis.MEMORIA = new Map();
  const b = new Brudr(fs.readFileSync(verticaleFile, "utf8"), "brudr-verticale");
  globalThis.BRUDR = b;
  b.props = { verticale: true };
  b.spazi = SPAZI;
  b.finestra = LINUX;
  const v = new Pannelli();
  v.init(null, cx(b));
  await quieto(b, v);
  const barra = () => {
    const e = b.albero._e, lista = trovaElemento(b.albero, "tab-scroll");
    return {
      radice: e.tipo,
      rotella: Boolean(e.wheel), // the horizontal bar's wheel changes tab; here the list scrolls
      ids: ids(b.albero),
      larghezza: trova(b.chrome, "barra-schede")?.size?.px ?? null,
      lista: lista?.tipo ?? null,
      scorre: Boolean(lista && chiamata(lista, "overflow_y_scrollbar")),
      suggerimenti: shown().map((c) => chiamata(trovaElemento(b.albero, `tab-${c.id}`), "tooltip")?.[0] ?? null),
      icone: Object.fromEntries(["files", "neovim", "changes", "revisioni", "quota", "tasti", "privato", "browser"]
        .map((c) => [c, svgDi(trovaElemento(b.albero, `pannello-${c}`))])),
      testi: testi(b.albero),
      restringibili: restringibili(b.albero),
      falliti: [...b.falliti],
    };
  };
  const shown = () => b.spazi[0].tabs;
  const premi = async (id) => {
    const e = trovaElemento(b.albero, id);
    if (!e?.click) { b.falliti.push(`no element ${id}`); return; }
    e.click(null, cx(b));
    await quieto(b, v);
  };
  const out = { larga: barra() };
  await clic(b, v, "neovim");
  out.neovim = esito(b);
  await premi("barra-stringi");
  out.binario = barra();
  await clic(b, v, "files");
  out.filesNelBinario = esito(b);
  await premi("barra-stringi");
  out.riaperta = barra();
  // Dragged: under 120 px a rail, from 120 px names again.
  trova(b.chrome, "barra-schede").size = { px: 100 };
  await quieto(b, v);
  out.trascinata = barra();
  trova(b.chrome, "barra-schede").size = { px: 150 };
  await quieto(b, v);
  out.trascinataLarga = barra();
  // An error: its text at the bottom of the wide bar, a "!" with the text as tooltip on the rail.
  const errore = () => {
    const e = trovaElemento(b.albero, "pannelli-errore");
    return { testo: e ? testi({ _e: e }) : null, suggerimento: chiamata(e, "tooltip")?.[0] ?? null, falliti: [...b.falliti] };
  };
  v.errori.quota = "brudr-quota: prova";
  await quieto(b, v);
  out.erroreLarga = errore();
  trova(b.chrome, "barra-schede").size = { px: 44 };
  await quieto(b, v);
  out.erroreBinario = errore();
  delete v.errori.quota;
  trova(b.chrome, "barra-schede").size = { px: 150 };
  await quieto(b, v);
  await premi("barra-stringi"); // the rail, then back to the width it had (150)
  await premi("barra-stringi");
  out.tornaA = trova(b.chrome, "barra-schede")?.size?.px ?? null;
  // The keeper: Neovim's terminal killed while shown, brudr saves; the block comes back.
  await clic(b, v, "neovim");
  b.uccidi("brudr-nvim");
  b.salva();
  await quieto(b, v);
  out.custode = { ...esito(b), barreSuDisco: JSON.parse(b.file.get(b.layout)).children.map((c) => c.id) };
  out.ridimensioni = b.comandi.filter(([n]) => n === "layout.resize");
  return out;
}

// The same mod as the sidebar's foot of brudr-verticale-2 (props.piede): the machine's icon and the
// panels' button; its menu (props.menu, another copy); the panels' column moved to the bottom and
// back (the layout file); the dropdown (a window overlay); the keeper as in the other layouts.
async function piede() {
  globalThis.MEMORIA = new Map();
  const b = new Brudr(fs.readFileSync(verticale2File, "utf8"), "brudr-verticale-2");
  globalThis.BRUDR = b;
  b.props = { piede: true };
  b.spazi = SPAZI;
  b.finestra = LINUX;
  b.condivisi.set("spazi.macchine", { "": { nome: "portatile", logo: "mods/spazi/loghi/omarchy.png", colore: "#E5C07B" } });
  b.tasti = [{ section: "global", action: "app.palette", keys: "ctrl-shift-p" }, { section: "global", action: "pannelli.variante", keys: "ctrl-alt-shift-p" }];
  const v = new Pannelli();
  v.init(null, cx(b));
  await quieto(b, v);
  const vedi = (albero) => ({
    radice: albero._e.tipo,
    ids: ids(albero),
    suggerimenti: Object.fromEntries(ids(albero).map((i) => [i, chiamata(trovaElemento(albero, i), "tooltip")?.[0] ?? null]).filter(([, x]) => x)),
    immagini: immagini(albero),
    testi: testi(albero),
    restringibili: restringibili(albero),
    lato: chiamata(trovaElemento(albero, "piede-pannelli"), "size")?.[0] ?? null,
  });
  const out = { largo: vedi(b.albero) };
  // The button opens the menu, a popup of this mod.
  trovaElemento(b.albero, "piede-pannelli").click(null, cx(b));
  out.apre = b.overlay.at(-1);
  // The menu: another copy (props.menu) that only sends mod commands.
  const menu = new Pannelli();
  b.props = { menu: true, overlay: "ov-menu" };
  menu.init(null, cx(b));
  const m = menu.render(cx(b));
  out.menu = vedi(m);
  for (const id of ["menu-neovim", "menu-impostazioni", "menu-comandi", "menu-ricerca", "menu-aiuto", "menu-disposizione"]) trovaElemento(m, id).click(null, cx(b));
  out.menuComandi = b.comandi.splice(0);
  out.menuChiusi = b.chiusi.splice(0);
  b.props = { piede: true };
  // The keeper gets them as mod commands: show Neovim.
  v.comando(cx(b), { tipo: "pannello", child: "neovim" });
  await quieto(b, v);
  out.neovim = esito(b);
  // Bottom: the layout file's work-body becomes a column, the column a height.
  v.comando(cx(b), { tipo: "posizione" });
  await quieto(b, v);
  const disco = () => JSON.parse(b.file.get(b.layout));
  const forma = (n) => ({ tipo: trova(n, "work-body").type, panel: trova(n, "panel").size, min: trova(n, "panel").min });
  out.basso = { colonna: b.condivisi.get("pannelli.colonna"), disco: forma(disco()), finestra: forma(b.chrome), ...esito(b) };
  // The dropdown: Neovim leaves the column for a window over the work area.
  v.comando(cx(b), { tipo: "variante" });
  await quieto(b, v);
  out.tendina = { colonna: b.condivisi.get("pannelli.colonna"), tendina: b.condivisi.get("pannelli.tendina"), overlay: b.overlay.at(-1), ...esito(b) };
  // Another panel: the first dropdown closes, Quota opens; Browser stays in the fixed column.
  v.comando(cx(b), { tipo: "pannello", child: "quota" });
  await quieto(b, v);
  out.altraTendina = { tendina: b.condivisi.get("pannelli.tendina"), chiusi: b.chiusi.splice(0), overlay: b.overlay.at(-1).layout?.children?.[1] ?? null, ...esito(b) };
  v.comando(cx(b), { tipo: "pannello", child: "browser" });
  await quieto(b, v);
  out.browserFisso = esito(b);
  v.comando(cx(b), { tipo: "pannello", child: "browser" });
  await quieto(b, v);
  // The dropdown's title bar: another copy (props.tendina).
  const testa = new Pannelli();
  b.props = { tendina: "quota", overlay: "ov-tendina" };
  testa.init(null, cx(b));
  const tt = testa.render(cx(b));
  out.testa = vedi(tt);
  trovaElemento(tt, "tendina-fissa").click(null, cx(b));
  out.testaComandi = b.comandi.splice(0).filter(([n]) => !n.startsWith("layout."));
  b.props = { piede: true };
  // Back to the fixed column, on the right: Quota shows there.
  v.comando(cx(b), { tipo: "variante" });
  v.comando(cx(b), { tipo: "posizione" });
  await quieto(b, v);
  out.fissa = { colonna: b.condivisi.get("pannelli.colonna"), tendina: b.condivisi.get("pannelli.tendina"), chiusi: b.chiusi.splice(0),
    disco: forma(disco()), ...esito(b) };
  // On the sidebar's rail: smaller icons; an error shows its "!".
  trova(b.chrome, "sidebar").size = { px: 44 };
  v.errori.quota = "brudr-quota: prova";
  await quieto(b, v);
  out.binario = vedi(b.albero);
  delete v.errori.quota;
  trova(b.chrome, "sidebar").size = { px: 268 };
  // The keeper: Quota's terminal killed while shown, brudr saves; the block comes back.
  b.uccidi("brudr-quota");
  b.salva();
  await quieto(b, v);
  const suDisco = disco();
  out.custode = { ...esito(b), latoSuDisco: trova(suDisco, "sidebar").children.map((c) => c.id) };
  out.falliti = [...b.falliti];
  return out;
}
// The image and svg paths an element draws, in order.
const immagini = (e) => (e?._e ? [...(["svg", "image"].includes(e._e.tipo) ? [e._e.arg] : []), ...e._e.figli.flatMap(immagini)] : []);

// The status rows in the sidebar: labels on a wide sidebar, icons with tooltips on its rail.
async function statoLaterale() {
  const b = new Brudr(fs.readFileSync(verticaleFile, "utf8"), "brudr-verticale");
  globalThis.BRUDR = b;
  b.spazi = SPAZI;
  b.finestra = LINUX;
  b.agenti = [{ status: "working" }, { status: "blocked" }, { status: "idle" }];
  b.tasti = [{ section: "global", action: "app.palette", keys: "ctrl-shift-p" }];
  const v = new StatoLaterale();
  let a = null;
  const vedi = () => {
    a = v.render();
    return {
      radice: a._e.tipo,
      ids: ids(a),
      suggerimenti: Object.fromEntries(["stato-macchina", "stato-ramo", "stato-agenti", "palette"]
        .map((id) => [id, chiamata(trovaElemento(a, id), "tooltip")?.[0] ?? null])),
      testi: testi(a),
      icone: ids(a).map((id) => svgDi(trovaElemento(a, id))).filter(Boolean),
      restringibili: restringibili(a),
      falliti: [...b.falliti],
    };
  };
  const larga = vedi();
  trovaElemento(a, "palette").click();
  trova(b.chrome, "sidebar").size = { px: 44 };
  const binario = vedi();
  trova(b.chrome, "sidebar").size = { px: 268 };
  b.agenti = [];
  b.tasti = [];
  b.spazi = [{ ...SPAZI[0], branch: null, machine: "server-1" }];
  const remoto = vedi();
  return { larga, binario, remoto, comandi: b.comandi };
}

const out = { salvaPrima: await scenario(true), senzaSalvare: await scenario(false), fileSenzaNeovim: await fileSenzaNeovim(),
  avvioNeovim: await avvioNeovim(),
  browser: await browser(), browserLinux: await browserLinux(), vista: await vista(), revisioni: await revisioni(), pallino: await pallino(),
  alberoOrizzontale: await alberoOrizzontale() };
if (verticaleFile) {
  out.verticale = await verticale();
  out.alberoVerticale = await alberoVerticale();
  out.statoLaterale = await statoLaterale();
}
if (verticale2File) out.piede = await piede();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(JSON.stringify(out, null, 1));
