// test_spazi.mjs: the spazi mod (Spaces of brudr-verticale-2, the sidebar's one list since the agenti
// mod went: M86-S40..S43, 14 December 2026) against a fake brudr.
//
// Usage: node --test personal/pannelli/test_spazi.mjs
//
// macchine.js, scelte.js and tipi.js are plain modules; the mod runs with fake gpui-kit, gpui-base and
// herdr modules (in a temporary folder), whose elements record every call. No Herdr, no core, no
// /proc: exec, hc and readTextFile answer from the scenario.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MACCHINE, riconosci, aspetto, distroDi } from "./mods/spazi/macchine.js";
import {
  ICONE, COLORI, percorsoIcona, iconaSpazio, capofila, nomeScheda, aspettoScheda, conIcona, conScelta, soloPresenti, menuDi, pallini, vociStriscia,
} from "./mods/spazi/scelte.js";
import { sha256, MOTIVO } from "./mods/spazi/tipi.js";

const QUI = path.dirname(fileURLToPath(import.meta.url));
const CASA = "/casa";
const SPAZI = path.join(QUI, "mods", "spazi");

// ---- macchine.js

test("two machines, each with its color and logo, colors apart from the session kinds", () => {
  assert.deepEqual(Object.keys(MACCHINE), ["omarchy", "mac"]);
  assert.equal(MACCHINE.omarchy.colore, "#E5C07B");
  assert.equal(MACCHINE.mac.colore, "#C9CED6");
  const tipi = ["#c77dff", "#ff8c1a", "#3ec5ff", "#ff4d4d", "#40d97a", "#7b2cbf", "#d9480f", "#0077b6", "#c9184a", "#0f8a2f"];
  for (const m of Object.values(MACCHINE)) {
    assert.ok(!tipi.includes(m.colore.toLowerCase()), m.titolo);
    for (const f of [m.originale, m.logo]) {
      assert.match(f, /^mods\/spazi\/loghi\/[a-z-]+\.png$/, "a path in the app home, as image() wants it");
      assert.ok(fs.existsSync(path.join(QUI, f)), f);
    }
  }
});

test("os-release: its ID, without quotes", () => {
  assert.equal(distroDi('NAME="Omarchy"\nPRETTY_NAME="Omarchy"\nID=omarchy\nID_LIKE=arch\n'), "omarchy");
  assert.equal(distroDi('ID="arch"\n'), "arch");
  assert.equal(distroDi("NAME=x\n"), null);
  assert.equal(distroDi(null), null);
});

test("the system decides; only an unknown system falls back to the name", () => {
  assert.equal(riconosci({ kernel: "Darwin", distro: null }, null), "mac", "this computer, a Mac");
  assert.equal(riconosci({ kernel: "Linux", distro: "omarchy" }, null), "omarchy", "this computer, Omarchy");
  assert.equal(riconosci({ kernel: "Linux", distro: "omarchy" }, "portatile"), "omarchy", "any name");
  assert.equal(riconosci({ kernel: "Darwin", distro: null }, "server-1"), "mac");
  assert.equal(riconosci({ kernel: "Linux", distro: "ubuntu" }, "mac-mini"), null, "a known system that is neither");
  assert.equal(riconosci({ kernel: "Windows", distro: null }, null), null);
  assert.equal(riconosci(null, "mac"), "mac", "not asked yet: by name");
  assert.equal(riconosci(undefined, "MacBook-Pro"), "mac");
  assert.equal(riconosci(null, "omarchy"), "omarchy");
  assert.equal(riconosci(null, "vps"), null);
  assert.equal(riconosci(null, "macchina"), "mac", "a name starting with mac counts");
  assert.equal(riconosci(null, "tomacco"), null, "mac inside a word doesn't");
  assert.equal(riconosci(null, null), null, "this computer before it answers");
  assert.deepEqual(aspetto({ kernel: "Darwin" }, null), { id: "mac", ...MACCHINE.mac });
  assert.equal(aspetto(null, "vps"), null);
});

// ---- scelte.js

test("the selector's icons and colors, all in the repository", () => {
  assert.equal(ICONE.length, 16);
  assert.equal(new Set(ICONE).size, ICONE.length);
  for (const n of [...ICONE, "famiglia-claude", "famiglia-codex", "famiglia-pi", "famiglia-antigravity", "famiglia-agente"]) {
    const f = path.join(QUI, percorsoIcona(n));
    assert.ok(fs.existsSync(f), f);
  }
  for (const c of COLORI) assert.match(c, /^#[0-9a-f]{6}$/);
});

test("a space's icon: the chosen one, else the folder", () => {
  assert.equal(iconaSpazio({ s1: "stella" }, "s1"), "mods/spazi/icone/stella.svg");
  assert.equal(iconaSpazio({ s1: "nessuna" }, "s1"), "mods/spazi/icone/cartella.svg", "a name not in the set");
  assert.equal(iconaSpazio(null, "s1"), "mods/spazi/icone/cartella.svg");
});

test("a tab's look: its agent's family colored by kind, else the chosen terminal icon", () => {
  const claude = { key: "claude", name: "Claude Code", agent: true };
  const riquadri = [
    { pane: "p1", terminal: "t1", tab: "a", program: { key: "shell", name: "fish", agent: false }, focused: true },
    { pane: "p2", terminal: "t2", tab: "a", program: claude },
    { pane: "p3", terminal: "t3", tab: "b", program: { key: "shell", name: "fish", agent: false } },
  ];
  assert.equal(capofila(riquadri, "a").pane, "p2", "the agent speaks for its tab");
  assert.equal(capofila(riquadri, "z"), null);
  assert.equal(nomeScheda({ id: "a", name: "lavoro", named: true }, riquadri[1]), "lavoro");
  assert.equal(nomeScheda({ id: "a", name: "2", named: false }, riquadri[1]), "Claude Code");
  assert.equal(nomeScheda({ id: "b", name: "1", named: false }, riquadri[2]), "fish");
  assert.equal(nomeScheda({ id: "c", name: "1", named: false }, null), "Terminal");
  assert.deepEqual(aspettoScheda({ id: "a", name: "2" }, riquadri, {}, { t2: "#ff8c1a" }),
    { icona: "mods/spazi/icone/famiglia-claude.svg", colore: "#ff8c1a", agente: "t2", nome: "Claude Code" });
  assert.deepEqual(aspettoScheda({ id: "a", name: "2" }, riquadri, {}, null).colore, null, "a plain session: the normal color");
  assert.deepEqual(aspettoScheda({ id: "b", name: "1" }, riquadri, { b: { icona: "fulmine", colore: "#3fb27f" } }, {}),
    { icona: "mods/spazi/icone/fulmine.svg", colore: "#3fb27f", agente: null, nome: "fish" });
  assert.equal(aspettoScheda({ id: "b", name: "1" }, riquadri, { b: { icona: "x", colore: "rosso" } }, {}).icona, "mods/spazi/icone/terminale.svg");
});

test("a choice updates the shared values; gone entries are dropped", () => {
  assert.deepEqual(conIcona({ s1: "stella" }, "s2", "foglia"), { s1: "stella", s2: "foglia" });
  assert.deepEqual(conIcona({ s1: "stella" }, "s2", "nessuna"), { s1: "stella" });
  assert.deepEqual(conScelta({ a: { icona: "stella" } }, "a", { colore: "#3fb27f" }), { a: { icona: "stella", colore: "#3fb27f" } });
  assert.deepEqual(conScelta(null, "b", { icona: "foglia" }), { b: { icona: "foglia" } });
  assert.deepEqual(soloPresenti({ a: 1, b: 2 }, new Set(["a"])), { valori: { a: 1 }, tolti: true });
  assert.deepEqual(soloPresenti({ a: 1 }, new Set(["a"])), { valori: { a: 1 }, tolti: false });
});

// ---- the mod, against a fake brudr

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "test-spazi-"));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const scrivi = (rel, testo) => {
  fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
  fs.writeFileSync(path.join(tmp, rel), testo);
};
for (const f of fs.readdirSync(SPAZI)) if (f.endsWith(".js")) scrivi(`spazi/${f}`, fs.readFileSync(path.join(SPAZI, f)));
scrivi("spazi/package.json", '{"type":"module"}');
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
export const v_flex = () => globalThis.ELEMENTO("v_flex");`);
const NOMI = ["spaces", "machines", "panes", "agents", "terminals", "setAgentOrder", "run", "openOverlay", "closeOverlay", "props", "exec", "hc",
  "home", "settings", "notify", "theme", "shared", "setShared", "watchFolder", "window", "layout", "readTextFile", "writeTextFile", "strips", "keys"];
pacchetto("herdr", NOMI.map((n) => `export const ${n} = (...a) => globalThis.FINTO.${n}(...a);`).join("\n"));
globalThis.localStorage = { mem: new Map(), getItem(k) { return this.mem.get(k) ?? null; }, setItem(k, v) { this.mem.set(k, String(v)); }, removeItem(k) { this.mem.delete(k); } };

globalThis.ELEMENTO = (tipo, arg = null) => {
  const e = { tipo, arg, id: null, figli: [], chiamate: [] };
  const p = new Proxy(e, {
    get(t, k) {
      if (k === "_e") return t;
      if (k === "then") return undefined;
      if (k === "id") return (x) => ((t.id = x), p);
      if (k === "child") return (c) => (t.figli.push(c), p);
      if (k === "children") return (cs) => (t.figli.push(...cs), p);
      if (k === "when") return (c, f) => (c ? f(p) : p);
      if (k === "hover") return (f) => (f(globalThis.ELEMENTO("stile")), t.chiamate.push(["hover"]), p);
      if (k === "tooltip") return (x) => {
        if (typeof x !== "string") throw new Error(`tooltip(${x}) on ${t.id}`);
        t.chiamate.push(["tooltip", x]);
        return p;
      };
      if (k === "on_click") return (f) => ((t.click = f), t.chiamate.push(["on_click"]), p);
      if (k === "on_mouse_down") return (b, f) => (((t.giu ??= {})[b] = f), t.chiamate.push(["on_mouse_down", b]), p);
      return (...a) => (t.chiamate.push([k, ...a.map((x) => (typeof x === "function" ? "f" : x?._e ? "el" : x))]), p);
    },
  });
  return p;
};
const el = (x) => x?._e ?? x;
function cerca(x, id) {
  const e = el(x);
  if (!e || typeof e !== "object") return null;
  if (e.id === id) return e;
  for (const f of e.figli) {
    const r = cerca(f, id);
    if (r) return r;
  }
  return null;
}
const chiamata = (e, nome) => e?.chiamate.find((c) => c[0] === nome)?.slice(1) ?? null;
const figli = (e) => e.figli.map(el).filter((f) => f && typeof f === "object");
// The header's icon: its first image or svg child; its name: the div holding the machine's name.
const icona = (testa) => figli(testa).find((f) => f.tipo === "image" || f.tipo === "svg");
function nome(testa, testo) {
  for (const f of figli(testa)) {
    if (f.tipo === "div" && f.figli.includes(testo)) return f;
    const r = f.tipo === "h_flex" ? nome(f, testo) : null;
    if (r) return r;
  }
  return null;
}
const ids = (x) => {
  const e = el(x);
  return e && typeof e === "object" ? [e.id, ...e.figli.flatMap(ids)].filter(Boolean) : [];
};
const testi = (x) => {
  const e = el(x);
  return e && typeof e === "object" ? e.figli.flatMap((f) => (typeof f === "string" ? [f] : testi(f))) : [];
};
const svgs = (x) => {
  const e = el(x);
  return e && typeof e === "object" ? [...(e.tipo === "svg" ? [e] : []), ...e.figli.flatMap(svgs)] : [];
};

const OMARCHY = 'NAME="Omarchy"\nID=omarchy\nID_LIKE=arch\n';
class Finto {
  constructor(d) {
    Object.assign(this, { piattaforma: "linux", locale: OMARCHY, remote: {}, collegate: [], esecuzioni: [], letture: [], sidebar: 268,
      schede: [], riquadri: [], condivisi: new Map(), comandi: [], overlay: [], chiusi: [], proprieta: null, host: null,
      agenti: [], terminali: [], ambienti: {}, file: {} }, d);
  }
  agents() { return structuredClone(this.agenti); }
  terminals() { return structuredClone(this.terminali); }
  setAgentOrder(a) { this.ordine = a; return null; }
  home() { return CASA; }
  settings() { return { dark: true }; }
  notify(n) { (this.notifiche ??= []).push(n); return null; }
  spaces() {
    if (this.spazi) return structuredClone(this.spazi);
    return [{ id: "s1", name: "casa", active: true, machine: null, tabs: this.schede },
      ...this.collegate.map((m, i) => ({ id: `${m}/s${i}`, name: `su ${m}`, active: false, machine: m, tabs: [] }))];
  }
  machines() { return this.collegate.map((name) => ({ name, layout: "ready" })); }
  strips() { return this.strisce ?? { current: "", strips: [] }; }
  keys() { return this.tasti ?? []; }
  async writeTextFile(p, testo) { this.scritti = [...(this.scritti ?? []), [p, testo]]; return null; }
  panes() { return structuredClone(this.riquadri); }
  run(n, a = {}) { this.comandi.push([n, a]); return null; }
  openOverlay(o) { this.overlay.push(o); return "ov"; }
  closeOverlay(id) { this.chiusi.push(id); return null; }
  props() { return this.proprieta; }
  async hc(args) {
    if (args[0] === "send") { (this.hcs ??= []).push(args); return { code: 0, stdout: "", stderr: "" }; }
    if (args[0] === "read") { (this.hcs ??= []).push(args); return this.lettura ?? { code: 1, stdout: "", stderr: "no" }; }
    if (args.join(" ") !== "machine ls --json") return { code: 1, stdout: "", stderr: "" };
    const machines = [...this.collegate.map((name) => ({ name, state: "connected", target: name })), ...(this.via ?? [])];
    return { code: 0, stdout: JSON.stringify({ machines }), stderr: "" };
  }
  async exec(cmd, args, opts = {}) {
    this.esecuzioni.push([cmd, args, opts.on ?? null]);
    if (cmd === "grep") {
      const pid = /\/proc\/(\d+)\/environ$/.exec(args.at(-1))?.[1];
      const env = this.ambienti[pid];
      if (env === undefined) return { code: 2, stdout: "", stderr: "No such file" };
      const righe = Object.entries(env).map(([k, v]) => `${k}=${v}\0`).join("");
      return { code: righe ? 0 : 1, stdout: righe, stderr: "" };
    }
    if (cmd === "uname" && args[0] === "-n" && !opts.on && this.host) return { code: 0, stdout: `${this.host}\n`, stderr: "" };
    if (cmd === "sh" && args.join(" ") === "-c cd && pwd" && opts.on) {
      const casa = this.remote[opts.on]?.casa;
      return casa ? { code: 0, stdout: `${casa}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "no home" };
    }
    if (cmd === "uname" && args[0] === "-s") {
      const r = this.remote[opts.on];
      if (!r) throw new Error("unreachable");
      return { code: 0, stdout: `${r.kernel}\n`, stderr: "" };
    }
    return { code: 128, stdout: "", stderr: "fatal: not a git repository" };
  }
  async readTextFile(p, opts = {}) {
    this.letture.push([p, opts.on ?? null]);
    if (p !== "/etc/os-release") return this.file[p] ?? null;
    return opts.on ? this.remote[opts.on]?.osRelease ?? null : this.locale;
  }
  theme() { return new Proxy({}, { get: (_t, k) => String(k) }); }
  shared(k) { return this.condivisi.get(k) ?? null; }
  setShared(k, v) { this.condivisi.set(k, v); return null; }
  watchFolder() { return new Promise(() => {}); }
  window() { return { platform: this.piattaforma, active: true }; }
  layout() { return { id: "root", type: "row", children: [{ id: "sidebar", type: "column", size: { px: this.sidebar }, children: [] }] }; }
}

function contesto() {
  const attese = new Set();
  const cx = {
    attese,
    spawn(f) { const p = Promise.resolve().then(() => f(cx)); attese.add(p); p.finally(() => attese.delete(p)); },
    write_to_clipboard(x) { cx.appunti = x; },
    notify() {},
    stop_propagation() {},
    timer: { every() {}, after() {} },
  };
  return cx;
}
// Renders until nothing is pending (the machines, the agents' environments and records).
async function disegna(v, cx) {
  for (let i = 0; i < 20; i++) {
    await Promise.allSettled([...cx.attese]);
    const albero = v.render(cx);
    if (!cx.attese.size) return albero;
  }
  throw new Error("never quiet");
}

const { default: Spazi } = await import(pathToFileURL(path.join(tmp, "spazi", "main.js")).href);
async function avvia(finto) {
  globalThis.FINTO = finto;
  localStorage.mem.clear();
  const cx = contesto();
  const v = new Spazi();
  v.init({}, cx);
  return { v, cx, albero: await disegna(v, cx) };
}

test("spazi on Omarchy with a Mac connected: both headers with their logo and color", async () => {
  const finto = new Finto({ collegate: ["mac-mini"], remote: { "mac-mini": { kernel: "Darwin" } } });
  const { albero } = await avvia(finto);
  const qui = cerca(albero, "machine-local"), mac = cerca(albero, "machine-mac-mini");
  assert.deepEqual([icona(qui).tipo, icona(qui).arg], ["image", MACCHINE.omarchy.logo]);
  assert.deepEqual(chiamata(nome(qui, "This computer"), "text_color"), [MACCHINE.omarchy.colore]);
  assert.deepEqual([icona(mac).tipo, icona(mac).arg], ["image", MACCHINE.mac.logo]);
  assert.deepEqual(chiamata(icona(mac), "w"), [13]);
  assert.deepEqual(chiamata(nome(mac, "mac-mini"), "text_color"), [MACCHINE.mac.colore]);
  assert.ok(finto.esecuzioni.some(([c, a, on]) => c === "uname" && a[0] === "-s" && on === "mac-mini"), "the Mac is asked its system");
  assert.ok(!finto.esecuzioni.some(([c, a, on]) => c === "uname" && a[0] === "-s" && on === null), "this computer's from window().platform");
  assert.deepEqual(finto.letture.filter(([p]) => p === "/etc/os-release"), [["/etc/os-release", null]], "os-release only on Linux");
});

test("spazi on the Mac with Omarchy connected under any name: by its os-release", async () => {
  const finto = new Finto({ piattaforma: "macos", collegate: ["portatile"], remote: { portatile: { kernel: "Linux", osRelease: OMARCHY } } });
  const { albero } = await avvia(finto);
  assert.equal(icona(cerca(albero, "machine-local")).arg, MACCHINE.mac.logo);
  assert.equal(icona(cerca(albero, "machine-portatile")).arg, MACCHINE.omarchy.logo);
  assert.deepEqual(chiamata(nome(cerca(albero, "machine-portatile"), "portatile"), "text_color"), [MACCHINE.omarchy.colore]);
  assert.deepEqual(JSON.parse(localStorage.getItem("spazi.sistemi")), { "": { kernel: "Darwin", distro: null }, portatile: { kernel: "Linux", distro: "omarchy" } },
    "kept for when the machine is away");
});

test("spazi: another machine looks as in the shipped spaces mod", async () => {
  const finto = new Finto({ collegate: ["vps"], remote: { vps: { kernel: "Linux", osRelease: "ID=ubuntu\n" } } });
  const { albero } = await avvia(finto);
  const vps = cerca(albero, "machine-vps");
  assert.deepEqual([icona(vps).tipo, icona(vps).arg], ["svg", "mods/workspace-chrome/server.svg"]);
  assert.equal(chiamata(nome(vps, "vps"), "text_color"), null, "the name keeps the header's dim color");
  assert.deepEqual(chiamata(vps, "text_color"), ["dim"]);
});

test("spazi: a machine away goes by its name until it answers, and is asked again", async () => {
  const finto = new Finto({ collegate: ["mac"], remote: {} });
  const { v, cx, albero } = await avvia(finto);
  assert.equal(icona(cerca(albero, "machine-mac")).arg, MACCHINE.mac.logo, "by its name");
  assert.ok(!v.chiesti.has("mac"), "asked again at the next look");
  finto.remote.mac = { kernel: "Linux", osRelease: "ID=arch\n" };
  v.refreshMachines(cx);
  const dopo = await disegna(v, cx);
  assert.equal(icona(cerca(dopo, "machine-mac")).arg, "mods/workspace-chrome/server.svg", "its system says it isn't a Mac");
});

test("spazi: on the narrow rail the logo stays, with the connection dot", async () => {
  const finto = new Finto({ collegate: ["mac-mini"], remote: { "mac-mini": { kernel: "Darwin" } }, sidebar: 60 });
  const { albero } = await avvia(finto);
  const mac = cerca(albero, "machine-mac-mini");
  const cella = figli(mac).find((f) => f.tipo === "div");
  assert.deepEqual([icona(cella).tipo, icona(cella).arg], ["image", MACCHINE.mac.logo]);
});

test("spazi: this computer's header always, with its real name and the dot of the machine you work on", async () => {
  const finto = new Finto({ host: "portatile.local" });
  const { albero } = await avvia(finto);
  const qui = cerca(albero, "machine-local");
  assert.ok(nome(qui, "portatile"), "uname -n, without the domain");
  assert.ok(cerca(qui, "machine-qui-local"), "the dot: the active space is here");
  assert.equal(chiamata(cerca(qui, "machine-qui-local"), "tooltip")[0], "La macchina su cui lavori");
  assert.deepEqual(finto.condivisi.get("spazi.macchine"), { "": { nome: "portatile", logo: MACCHINE.omarchy.logo, colore: MACCHINE.omarchy.colore } },
    "for the sidebar's foot");
});

test("spazi: the dot follows the active space to another machine", async () => {
  const finto = new Finto({ collegate: ["mac-mini"], remote: { "mac-mini": { kernel: "Darwin" } } });
  finto.spaces = function () {
    return [{ id: "s1", name: "casa", active: false, machine: null, tabs: [] }, { id: "mac-mini/s0", name: "su mac", active: true, machine: "mac-mini", tabs: [] }];
  };
  const { albero } = await avvia(finto);
  assert.ok(!cerca(albero, "machine-qui-local"));
  assert.ok(cerca(albero, "machine-qui-mac-mini"));
});

// Tabs: an agent's (Claude, a worker), a plain terminal with a chosen icon and color.
function conSchede(d = {}) {
  return new Finto({
    schede: [{ id: "a", name: "2", named: false, active: true }, { id: "b", name: "note", named: true, active: false, status: "blocked" }],
    riquadri: [
      { pane: "p1", terminal: "t1", tab: "a", program: { key: "claude", name: "Claude Code", agent: true } },
      { pane: "p2", terminal: "t2", tab: "b", program: { key: "shell", name: "fish", agent: false } },
    ],
    // t1 is Claude on its default profile: meta, red.
    terminali: [{ address: "t1", state: "live", program: { key: "claude", name: "Claude Code", agent: true }, foreground: { pid: 201, cwd: "/x" }, labels: {} }],
    ambienti: { 201: {} },
    ...d,
  });
}

test("spazi: a space has an icon in its color, and its tabs under it", async () => {
  const finto = conSchede();
  finto.condivisi.set("space.colors", { s1: "#4f7be8" });
  finto.condivisi.set("spazi.icone", { s1: "stella" });
  finto.condivisi.set("spazi.schede", { b: { icona: "fulmine", colore: "#3fb27f" } });
  const { albero } = await avvia(finto);
  const tutti = ids(albero);
  assert.deepEqual(tutti.filter((i) => /^(space-s|scheda-)/.test(i)), ["space-s1", "scheda-a", "scheda-b"], "the tabs right under their space");
  const spazio = cerca(albero, "space-s1");
  assert.deepEqual(svgs(spazio).map((x) => x.arg), ["mods/spazi/icone/stella.svg", "mods/workspace-chrome/chevron-down.svg"],
    "an icon, not the initial; the chevron that folds its tabs");
  assert.ok(!testi(spazio).includes("C"), "no initial");
  const sfondi = (x) => {
    const e = el(x);
    return e && typeof e === "object" ? [...e.chiamate.filter((c) => c[0] === "bg").map((c) => c[1]), ...e.figli.flatMap(sfondi)] : [];
  };
  assert.ok(sfondi(spazio).includes("#4f7be8"), "the space's color");
  const [a, b] = ["scheda-a", "scheda-b"].map((i) => cerca(albero, i));
  assert.deepEqual(svgs(a).map((x) => [x.arg, chiamata(x, "text_color")[0]]), [["mods/spazi/icone/famiglia-claude.svg", "#ff4d4d"]], "meta red, from tipi.js");
  assert.deepEqual(svgs(b).map((x) => [x.arg, chiamata(x, "text_color")[0]]), [["mods/spazi/icone/fulmine.svg", "#3fb27f"]]);
  assert.deepEqual(testi(a), ["Claude Code"]);
  assert.deepEqual(testi(b), ["note"]);
  assert.deepEqual(chiamata(a, "bg"), ["raised"], "the tab shown");
  assert.equal(chiamata(b, "bg"), null);
  for (const icon of svgs(albero)) assert.ok(icon.chiamate.some((c) => c[0] === "flex_none"), `${icon.arg}: flex_none`);
});

test("spazi: a space keeps the color chosen in the selector when space.colors gave it another", async () => {
  const finto = conSchede();
  finto.condivisi.set("space.colors", { s1: "ansi3" });
  finto.condivisi.set("spazi.colori", { s1: "#e5484d" });
  const { albero } = await avvia(finto);
  const sfondi = (x) => {
    const e = el(x);
    return e && typeof e === "object" ? [...e.chiamate.filter((c) => c[0] === "bg").map((c) => c[1]), ...e.figli.flatMap(sfondi)] : [];
  };
  const spazio = sfondi(cerca(albero, "space-s1"));
  assert.ok(spazio.includes("#e5484d"), "the chosen color");
  assert.ok(!spazio.includes("ansi3"), "not the palette's");
});

test("spazi: a click on a tab shows it; right-click opens the agent's menu or the menu with the picker", async () => {
  const finto = conSchede();
  finto.spaces = function () {
    return [{ id: "s1", name: "casa", active: false, machine: null, tabs: this.schede }, { id: "s2", name: "altro", active: true, machine: null, tabs: [] }];
  };
  const { albero } = await avvia(finto);
  cerca(albero, "scheda-b").click();
  assert.deepEqual(finto.comandi.filter(([n]) => n !== "space.move"), [["space.select", { id: "s1" }], ["tab.select", { id: "b" }]]);
  cerca(albero, "scheda-a").giu.right();
  assert.deepEqual(finto.overlay.at(-1), { mod: "spazi", kind: "popup", width: 236, height: 179, props: { menuAgente: { address: "t1", pane: "p1", tab: "a" } } },
    "the agent's menu is this mod's popup now");
  cerca(albero, "scheda-b").giu.right();
  assert.deepEqual(finto.overlay.at(-1).props, { menuSpazio: { tipo: "scheda", id: "b", space: "s1", nome: "note" } });
  cerca(albero, "space-s1").giu.right();
  assert.deepEqual(finto.overlay.at(-1).props, { menuSpazio: { tipo: "spazio", id: "s1", nome: "casa", git: null, cartella: null, remota: false } });
});

test("spazi: the menu of a space shows the picker as a row and every action in the same list", async () => {
  const finto = conSchede();
  globalThis.FINTO = finto;
  const fuori = (m) => ids(m).filter((i) => i.startsWith("menu-") && !i.startsWith("menu-linea-"));
  // The new-tab choices as the pannelli mod publishes them on Omarchy (shared pannelli.schede).
  finto.condivisi.set("pannelli.schede", [{ id: "terminale", nome: "Terminal" }, { id: "ccm", nome: "CCM" }, { id: "agm", nome: "AGM" }]);
  // A worktree space of this computer: every action of the shipped space menu (mod menu) is here.
  finto.proprieta = { overlay: "ov5", menuSpazio: { tipo: "spazio", id: "s1", nome: "casa", git: "linked", cartella: "/casa/x", remota: false } };
  const v = new Spazi();
  v.init({}, contesto());
  let m = v.render(contesto());
  // The plain actions are icons, two per row; the profiles and the worktrees are groups, closed.
  assert.deepEqual(fuori(m), ["menu-spazio", "menu-rinomina", "menu-picker", "menu-copia", "menu-apri", "menu-chiudi",
    "menu-terminale", "menu-agenti", "menu-worktree", "menu-superfile", "menu-neovim"]);
  finto.tasti = [{ section: "global", action: "space.rename", keys: "shift-f2" }];
  m = v.render(contesto());
  assert.equal(cerca(m, "menu-rinomina").chiamate.find((c) => c[0] === "tooltip")[1], "Rinomina  ·  Shift+F2", "name and key on hover");
  assert.equal(ids(m).filter((i) => i.startsWith("icona-")).length, 0, "the picker is closed until its icon is clicked");
  cerca(m, "menu-terminale").click();
  assert.deepEqual(finto.comandi.at(-1), ["tab.new", { space: "s1" }]);
  cerca(m, "menu-rinomina").click();
  assert.deepEqual(finto.comandi.at(-1), ["space.rename", { id: "s1" }]);
  cerca(m, "menu-neovim").click();
  assert.deepEqual(finto.comandi.slice(-2), [["space.select", { id: "s1" }], ["pannelli.pannello-neovim", {}]]);
  cerca(m, "menu-picker").click();
  assert.deepEqual(finto.overlay.at(-1).props, { selettore: { tipo: "spazio", id: "s1", nome: "casa" } });
  // A group opens the same menu again, taller, with its rows.
  cerca(m, "menu-agenti").click();
  assert.equal(finto.overlay.at(-1).props.menuSpazio.aperto, "agenti");
  finto.proprieta = { overlay: "ov5", menuSpazio: finto.overlay.at(-1).props.menuSpazio };
  m = v.render(contesto());
  assert.deepEqual(fuori(m).slice(6, 10), ["menu-terminale", "menu-agenti", "menu-agente-ccm", "menu-agente-agm"]);
  assert.ok(finto.overlay.at(-1).height >= altezza(cerca(m, "menu-spazio"), 16, 236), "nothing clipped");
  cerca(m, "menu-agente-agm").click();
  assert.deepEqual(finto.comandi.slice(-2), [["space.select", { id: "s1" }], ["pannelli.scheda-agm", {}]]);
  finto.proprieta = { overlay: "ov5", menuSpazio: { ...finto.proprieta.menuSpazio, aperto: "worktree" } };
  m = v.render(contesto());
  assert.deepEqual(fuori(m).slice(8, 12), ["menu-worktree", "menu-worktree-nuovo", "menu-worktree-apri", "menu-worktree-togli"]);
  cerca(m, "menu-worktree-apri").click();
  assert.deepEqual(finto.overlay.at(-1), { mod: "worktree", kind: "dialog", width: 560, height: 480, props: { space: "s1", action: "open" } });
  // A space on another machine: its folder can be copied, not opened here. Not a repository: no worktrees.
  finto.proprieta = { overlay: "ov6", menuSpazio: { tipo: "spazio", id: "s1", nome: "casa", git: null, cartella: "/srv/x", remota: true } };
  m = v.render(contesto());
  assert.deepEqual(fuori(m), ["menu-spazio", "menu-rinomina", "menu-picker", "menu-copia", "menu-chiudi", "menu-terminale"],
    "the profiles run on this machine: a remote space gets only a plain terminal");
  finto.proprieta = { overlay: "ov7", menuSpazio: { tipo: "scheda", id: "b", space: "s1", nome: "note" } };
  m = v.render(contesto());
  assert.deepEqual(fuori(m), ["menu-spazio", "menu-rinomina", "menu-picker", "menu-chiudi"]);
  cerca(m, "menu-chiudi").click();
  assert.deepEqual(finto.comandi.at(-1), ["tab.close", { id: "b" }]);
});

// The height a drawn tree asks for in a popup `largo` px wide: fixed heights, paddings and margins
// as the elements set them, wrapped rows of square cells; a line of text is its size times gpui's
// default line height (phi, TextStyle::default).
function altezza(x, testo, largo) {
  const e = el(x);
  if (typeof e === "string") return testo * 1.618;
  if (!e || typeof e !== "object") return 0;
  const n = (k) => chiamata(e, k)?.[0] ?? 0;
  const size = chiamata(e, "text_size")?.[0] ?? testo;
  const dentroLargo = largo - 2 * n("p") - 2 * n("px");
  const figli = e.figli.map((f) => altezza(f, size, dentroLargo));
  let contenuto = e.tipo === "h_flex" ? Math.max(0, ...figli) : figli.reduce((s, h) => s + h, 0);
  if (e.tipo === "h_flex" && chiamata(e, "flex_wrap") && figli.length) {
    const lato = chiamata(el(e.figli[0]), "size")[0], gap = n("gap");
    const righe = Math.ceil(figli.length / Math.floor((dentroLargo + gap) / (lato + gap)));
    contenuto = righe * lato + (righe - 1) * gap;
  }
  const fisso = chiamata(e, "h")?.[0] ?? chiamata(e, "size")?.[0];
  const dentro = fisso ?? contenuto + 2 * n("p") + 2 * n("py") + n("pt") + n("pb");
  return dentro + 2 * n("my") + n("mt") + n("mb");
}

test("spazi: the menu's popup is tall enough for every row it shows", () => {
  const finto = conSchede();
  globalThis.FINTO = finto;
  finto.condivisi.set("pannelli.schede", ["ccm", "gptm", "pim", "agm", "ccf", "pif", "agf"].map((id) => ({ id, nome: id.toUpperCase() })));
  const v = new Spazi();
  v.init({}, contesto());
  const m = { tipo: "spazio", id: "s1", nome: "casa", git: "linked", cartella: "/casa/x", remota: false };
  v.apriMenu(m);
  const { height, width, props } = finto.overlay.at(-1);
  finto.proprieta = { overlay: "ov9", ...props };
  const menu = cerca(v.render(contesto()), "menu-spazio");
  assert.ok(cerca(menu, "menu-chiudi"), "the last row is drawn");
  assert.ok(height >= altezza(menu, 16, width), `popup ${height} px, menu ${altezza(menu, 16, width)} px: nothing clipped`);
  // Its first row opens the picker, a popup of its own: every icon and color row fits too.
  cerca(menu, "menu-picker").click();
  const selettore = finto.overlay.at(-1);
  finto.proprieta = { overlay: "ov10", ...selettore.props };
  const albero = cerca(v.render(contesto()), "selettore");
  assert.ok(cerca(albero, `colore-${COLORI.at(-1)}`), "the last color is drawn");
  const serve = altezza(albero, 16, selettore.width);
  assert.ok(selettore.height >= serve, `popup ${selettore.height} px, picker ${serve} px: nothing clipped`);
});

test("spazi: the picker saves the icon and the color in shared values, and has no other row", async () => {
  const finto = conSchede();
  globalThis.FINTO = finto;
  finto.proprieta = { overlay: "ov7", selettore: { tipo: "spazio", id: "s1", nome: "casa" } };
  const v = new Spazi();
  v.init({}, contesto());
  let m = v.render(contesto());
  assert.deepEqual(ids(m).filter((i) => i.startsWith("icona-")).length, ICONE.length);
  assert.deepEqual(ids(m).filter((i) => i.startsWith("colore-")).length, COLORI.length);
  cerca(m, "icona-stella").click();
  cerca(m, "colore-#3fb27f").click();
  assert.deepEqual(finto.condivisi.get("spazi.icone"), { s1: "stella" });
  assert.deepEqual(finto.condivisi.get("space.colors"), { s1: "#3fb27f" });
  assert.deepEqual(finto.condivisi.get("spazi.colori"), { s1: "#3fb27f" }, "kept by spazi too, for a machine that goes away");
  assert.deepEqual(finto.chiusi, ["ov7", "ov7"]);
  assert.equal(cerca(m, "selettore-menu"), null, "the actions are in the menu, not under the picker");
  // A terminal without an agent.
  finto.proprieta = { overlay: "ov8", selettore: { tipo: "scheda", id: "b", space: "s1", nome: "note" } };
  m = v.render(contesto());
  cerca(m, "icona-fulmine").click();
  cerca(m, "colore-#e5484d").click();
  assert.deepEqual(finto.condivisi.get("spazi.schede"), { b: { icona: "fulmine", colore: "#e5484d" } });
});

test("spazi: choices of spaces and tabs that are gone are dropped; another machine's stay", async () => {
  const finto = conSchede();
  finto.condivisi.set("spazi.icone", { s1: "stella", s9: "foglia", "vps/s1": "libro" });
  finto.condivisi.set("spazi.schede", { b: { icona: "fulmine" }, z: { icona: "foglia" } });
  finto.condivisi.set("spazi.colori", { s1: "#e5484d", s9: "#3fb27f", "vps/s1": "#4f7be8" });
  finto.condivisi.set("space.colors", { s1: "#e5484d", s9: "#3fb27f", "vps/s1": "#4f7be8" });
  await avvia(finto);
  assert.deepEqual(finto.condivisi.get("spazi.icone"), { s1: "stella", "vps/s1": "libro" });
  assert.deepEqual(finto.condivisi.get("spazi.colori"), { s1: "#e5484d", "vps/s1": "#4f7be8" }, "an absent machine's color stays");
  assert.equal(finto.condivisi.get("space.colors")["vps/s1"], undefined, "the shipped key drops it");
  assert.deepEqual(finto.condivisi.get("spazi.schede"), { b: { icona: "fulmine" } });
});

test("spazi: on the rail only icons, names in tooltips (the arrow that narrows is in the foot, mod pannelli)", async () => {
  const finto = conSchede();
  finto.sidebar = 44;
  const { albero } = await avvia(finto);
  for (const id of ["space-s1", "scheda-a", "scheda-b"]) {
    const e = cerca(albero, id);
    assert.deepEqual(testi(e).filter((x) => x.length > 1), [], `${id}: no names on the rail`);
    assert.ok(chiamata(e, "tooltip"), `${id}: its name in a tooltip`);
  }
  assert.equal(chiamata(cerca(albero, "scheda-a"), "tooltip")[0].split("\n")[0], "Claude Code");
});

test("an agent's tab is named by the session's own title, the program only when the title says nothing", () => {
  const capo = (title) => ({ tab: "a", terminal: "t1", title, program: { agent: true, name: "Claude Code", key: "claude" } });
  assert.equal(nomeScheda({ id: "a", name: "1", named: false }, capo("✳ brudr")), "brudr");
  assert.equal(nomeScheda({ id: "a", name: "1", named: false }, capo("Claude Code")), "Claude Code");
  assert.equal(nomeScheda({ id: "a", name: "1", named: false }, capo("~/Projects")), "Claude Code");
  assert.equal(nomeScheda({ id: "a", name: "lavoro", named: true }, capo("✳ brudr")), "lavoro");
});

// ---- the agents in Spaces (M86-S40..S43, 14 December 2026: the Agents list is gone)

const FM = `${CASA}/.local/share/firstmate`;
const HOME_TAG = `firstmate-${sha256(FM).slice(0, 8)}`;
const FM_SPAZIO = `fm-${HOME_TAG}`;

// The scenario: in "casa" a first mate (ccf, in the firstmate home, one pane), a meta Claude (one
// pane), and a tab of three panes: rain (fish), a plain Pi, rain (fish); in the firstmate space a
// ship and a scout, one tab each; on vps a Codex on its default profile.
function sessioni(d = {}) {
  const lab = (task, tab) => ({ "firstmate.task": task, "firstmate.home": HOME_TAG, "herdr.space": FM_SPAZIO, "herdr.tab": tab });
  const agente = (key, name) => ({ key, name, icon: `icons/${key}.svg`, tint: true, agent: true });
  const fish = { key: "shell", name: "fish", agent: false, shell: true };
  const terminali = [
    { address: "t1", state: "live", program: agente("claude", "Claude Code"), foreground: { pid: 101, cwd: FM, argv: ["node"] }, labels: {} },
    { address: "t2", state: "live", program: agente("claude", "Claude Code"), foreground: { pid: 102, cwd: "/w/a", argv: ["node", "srt"] }, labels: lab("fm-lavoro", "tab-t2") },
    { address: "t3", state: "live", program: agente("pi", "Pi"), foreground: { pid: 103, cwd: "/w/b", argv: ["pi"] }, labels: lab("fm-giro", "tab-t3") },
    { address: "t4", state: "live", program: agente("claude", "Claude Code"), foreground: { pid: 104, cwd: `${CASA}/vibes`, argv: ["claude"] }, labels: {} },
    { address: "t5", state: "live", program: agente("pi", "Pi"), foreground: { pid: 105, cwd: `${CASA}/x`, argv: ["pi"] }, labels: {} },
    { address: "t6", state: "live", program: fish, foreground: { pid: 106, cwd: `${CASA}/x`, argv: ["fish"] }, labels: {} },
    { address: "vps/t7", state: "live", program: agente("codex", "Codex"), foreground: { pid: 107, cwd: "/srv", argv: ["codex"] }, labels: {} },
    { address: "t8", state: "live", program: fish, foreground: { pid: 108, cwd: `${CASA}/x`, argv: ["fish"] }, labels: {} },
  ];
  const spazi = [
    { id: "s1", name: "casa", active: true, machine: null, tabs: [
      { id: "tab-t1", name: "fm", named: true, active: true }, { id: "tab-t4", name: "vibes", named: true, active: false },
      { id: "tab-t5", name: "pioggia", named: true, active: false }] },
    { id: FM_SPAZIO, name: "fm", active: false, machine: null, tabs: [
      { id: "tab-t2", name: "1", named: false, active: true }, { id: "tab-t3", name: "sc 🟦 t3-giro", named: true, active: false }] },
    { id: "vps/s9", name: "server", active: false, machine: "vps", tabs: [{ id: "vps/tab-t7", name: "codex", named: true, active: true }] },
  ];
  const stati = { t1: "working", t2: "working", t3: "blocked", t4: "idle", t5: "idle", "vps/t7": "idle" };
  const tabDi = { t1: "tab-t1", t2: "tab-t2", t3: "tab-t3", t4: "tab-t4", t5: "tab-t5", "vps/t7": "vps/tab-t7" };
  const spazioDi = (tab) => spazi.find((s) => s.tabs.some((c) => c.id === tab));
  const riquadro = (address, tab, extra = {}) => {
    const t = terminali.find((x) => x.address === address);
    return { pane: `p-${address}`, terminal: address, tab, title: "", cwd: t.foreground.cwd, branch: null, status: stati[address] ?? null, app: null,
      program: t.program, focused: false, zoomed: false, movable: false, ...extra };
  };
  const riquadri = [
    riquadro("t1", "tab-t1", { focused: true }), riquadro("t4", "tab-t4"),
    riquadro("t6", "tab-t5"), riquadro("t5", "tab-t5", { focused: true }), riquadro("t8", "tab-t5"),
    riquadro("t2", "tab-t2"), riquadro("t3", "tab-t3"), riquadro("vps/t7", "vps/tab-t7"),
  ];
  const agenti = Object.keys(stati).map((address, seq) => {
    const s = spazioDi(tabDi[address]);
    return { address, pane: `p-${address}`, tab: tabDi[address], space: s.id, space_name: s.name, tab_name: "", tab_index: 1, status: stati[address],
      app: null, program: terminali.find((x) => x.address === address).program, title: "", seq, pinned: false, focused: address === "t1" };
  });
  return new Finto({
    spazi, terminali, riquadri, agenti,
    collegate: ["vps"], remote: { vps: { kernel: "Linux", osRelease: "ID=ubuntu\n" } }, host: "portatile.local",
    file: { [`${FM}/state/lavoro.meta`]: "endpoint_task_id=lavoro\nkind=ship\nhc_terminal=t2\n" },
    ambienti: {
      101: { CC_LAUNCHER: "ccf", CLAUDE_CONFIG_DIR: `${CASA}/.config/firstmate/claude` },
      102: { CC_LAUNCHER: "ccf", FM_TASK_ID: "lavoro" },
      103: {}, 104: {}, 105: { PI_CODING_AGENT_DIR: `${CASA}/.pi-prova` }, 107: {},
    },
    ...d,
  });
}

// The rows of agents and tabs, in order.
const RIGHE = /^(space-(?!new$)|scheda-|riquadro-|sub-)/; // not the header's "+" (space-new)
const righe = (albero) => ids(albero).filter((i) => RIGHE.test(i));
// A row's family icon and its color (the session's kind).
const iconaRiga = (riga) => {
  const s = svgs(riga).find((x) => String(x.arg).startsWith("mods/spazi/icone/famiglia-"));
  return s ? { icona: s.arg.replace(/.*famiglia-|\.svg/g, ""), colore: chiamata(s, "text_color")[0] } : null;
};
const tip = (albero, id) => chiamata(cerca(albero, id), "tooltip")?.[0];

test("spazi: agents in their tabs, workers under their first mate, the firstmate space not listed (M86-S41)", async () => {
  const finto = sessioni();
  const { albero } = await avvia(finto);
  assert.deepEqual(righe(albero), ["space-s1", "scheda-tab-t1", "sub-t2", "sub-t3", "scheda-tab-t4", "scheda-tab-t5", "riquadro-p-t5",
    "space-vps/s9", "scheda-vps/tab-t7"], "the ship and the scout under the first mate; their space, with nothing else, not listed");
  const colori = Object.fromEntries(righe(albero).filter((i) => iconaRiga(cerca(albero, i))).map((i) => [i, iconaRiga(cerca(albero, i)).colore]));
  assert.deepEqual(colori, { "scheda-tab-t1": "#c77dff", "sub-t2": "#ff8c1a", "sub-t3": "#ff8c1a", "scheda-tab-t4": "#ff4d4d",
    "riquadro-p-t5": "dim", "scheda-vps/tab-t7": "#ff4d4d" }, "first mate violet, workers orange, meta red, a plain session grey");
  assert.deepEqual(testi(cerca(albero, "sub-t2")), ["lavoro"], "a worker's task id, not its program's name or its tab number");
  assert.deepEqual(testi(cerca(albero, "sub-t3")), ["sc 🟦 t3-giro"]);
  assert.deepEqual(finto.letture.filter(([p]) => p.endsWith(".meta")).sort(), [[`${FM}/state/giro.meta`, null], [`${FM}/state/lavoro.meta`, null]],
    "each record read once, in the first mate's home");
  // The tooltips: everything a row doesn't show.
  assert.deepEqual(tip(albero, "scheda-tab-t1").split("\n").slice(0, 2), ["fm", "Claude · first mate · terminale t1"]);
  assert.match(tip(albero, "scheda-tab-t1").split("\n")[2], /^portatile · al lavoro · da <1m$/);
  assert.match(tip(albero, "scheda-tab-t1"), /nascondi 2 worker/);
  assert.equal(tip(albero, "sub-t2").split("\n")[1], "Claude · worker ship · terminale t2");
  assert.equal(tip(albero, "riquadro-p-t5").split("\n")[1], "Pi · sessione classica · terminale t5");
  assert.match(tip(albero, "scheda-vps/tab-t7").split("\n")[2], /^vps · fermo/);
  // Only the listed keys are read, from each agent's foreground process; the remote one on its machine.
  const grep = finto.esecuzioni.filter(([c]) => c === "grep");
  assert.deepEqual(grep.map(([, a]) => a.slice(0, 4)), Array(grep.length).fill(["-a", "-z", "-E", MOTIVO]));
  assert.deepEqual(grep.map(([, a, on]) => [a[4], on]).sort(),
    [["/proc/101/environ", null], ["/proc/102/environ", null], ["/proc/103/environ", null], ["/proc/104/environ", null],
      ["/proc/105/environ", null], ["/proc/107/environ", "vps"]], "never a shell, the remote one on vps");
  assert.deepEqual(finto.ordine, ["t1", "t2", "t3", "t4", "t5", "vps/t7"], "agent.next follows the list");
  assert.equal(finto.condivisi.get("agenti.colori"), undefined, "nothing published for a mod that is gone");
});

test("spazi: an agent that reports its state without its app keeps its row and its workers", async () => {
  const finto = sessioni();
  finto.riquadri[0].program = { key: "node", name: "node", agent: false };
  const { albero } = await avvia(finto);
  assert.deepEqual(righe(albero), ["space-s1", "scheda-tab-t1", "sub-t2", "sub-t3", "scheda-tab-t4", "scheda-tab-t5", "riquadro-p-t5",
    "space-vps/s9", "scheda-vps/tab-t7"], "listed by agents(): an agent's row, its workers under it");
  assert.deepEqual(finto.ordine, ["t1", "t2", "t3", "t4", "t5", "vps/t7"]);
});

test("spazi: the firstmate space stays when it holds something besides the workers, without their tabs", async () => {
  const finto = sessioni();
  finto.spazi[1].tabs.push({ id: "tab-x", name: "note", named: true, active: false });
  finto.riquadri.push({ pane: "p-x", terminal: "t9", tab: "tab-x", program: { key: "shell", name: "fish", agent: false } });
  const { albero } = await avvia(finto);
  const tutte = righe(albero);
  assert.deepEqual(tutte.slice(tutte.indexOf(`space-${FM_SPAZIO}`)), [`space-${FM_SPAZIO}`, "scheda-tab-x", "space-vps/s9", "scheda-vps/tab-t7"]);
});

test("spazi: a tab with more panes has a row for each pane with an agent, none for the shells (M86-S40)", async () => {
  const finto = sessioni();
  const { albero } = await avvia(finto);
  const scheda = cerca(albero, "scheda-tab-t5"), riquadro = cerca(albero, "riquadro-p-t5");
  assert.ok(!cerca(albero, "riquadro-p-t6") && !cerca(albero, "riquadro-p-t8"), "the rain panes get no row");
  assert.deepEqual(testi(scheda), ["pioggia"], "the tab's name");
  assert.deepEqual(svgs(scheda).map((x) => x.arg), ["mods/spazi/icone/terminale.svg"], "the tab's own icon: its agent has a row of its own");
  assert.deepEqual(testi(riquadro), ["Pi"]);
  assert.ok(chiamata(riquadro, "pl")[0] > chiamata(scheda, "pl")[0], "under its tab");
  riquadro.click();
  assert.deepEqual(finto.comandi.at(-1), ["pane.focus", { pane: "p-t5" }], "a click goes to that pane");
  scheda.click();
  assert.deepEqual(finto.comandi.at(-1), ["tab.select", { id: "tab-t5" }]);
  riquadro.giu.right();
  assert.deepEqual(finto.overlay.at(-1).props, { menuAgente: { address: "t5", pane: "p-t5", tab: "tab-t5" } });
  scheda.giu.right();
  assert.deepEqual(finto.overlay.at(-1).props, { menuSpazio: { tipo: "scheda", id: "tab-t5", space: "s1", nome: "pioggia" } }, "the tab's own menu");
  // A tab with one pane is one row.
  assert.deepEqual(righe(cerca(albero, "scheda-tab-t4")), ["scheda-tab-t4"]);
});

test("spazi: a state dot at each agent's right, in the icon's corner on the rail", async () => {
  for (const rail of [false, true]) {
    const finto = sessioni(rail ? { sidebar: 44 } : {});
    finto.agenti.find((a) => a.address === "t5").status = "done";
    const { albero } = await avvia(finto);
    const pallino = (riga, address) => cerca(cerca(albero, riga), `stato-${address}`);
    const lavoro = pallino("scheda-tab-t1", "t1");
    assert.deepEqual([lavoro.tipo, lavoro.arg, chiamata(lavoro, "spin")], ["svg", "mods/workspace-chrome/spinner.svg", [900]], `${rail}: working, Herdr's spinner`);
    assert.deepEqual(chiamata(pallino("sub-t3", "t3"), "bg"), ["blocked"], `${rail}: waiting for you`);
    assert.deepEqual(chiamata(pallino("riquadro-p-t5", "t5"), "bg"), ["done"], `${rail}: finished`);
    assert.equal(pallino("scheda-tab-t4", "t4"), null, `${rail}: idle has no dot`);
    assert.equal(chiamata(pallino("riquadro-p-t5", "t5"), "absolute") !== null, rail, "absolute only on the rail, in the icon's corner");
  }
});

test("spazi: on the rail every row is an icon, the workers right after their first mate", async () => {
  const finto = sessioni({ sidebar: 44 });
  const { albero } = await avvia(finto);
  const tutte = righe(albero);
  assert.deepEqual(tutte, ["space-s1", "scheda-tab-t1", "sub-t2", "sub-t3", "scheda-tab-t4", "scheda-tab-t5", "riquadro-p-t5",
    "space-vps/s9", "scheda-vps/tab-t7"]);
  for (const i of tutte) assert.deepEqual(testi(cerca(albero, i)).filter((x) => x.length > 1), [], `${i}: no name`);
  assert.match(tip(albero, "sub-t2"), /worker ship/);
});

test("spazi: a click on the first mate's icon folds its workers", async () => {
  const finto = sessioni();
  const { v, cx, albero } = await avvia(finto);
  cerca(albero, "agent-fold-t1").click(null, cx);
  const dopo = await disegna(v, cx);
  assert.ok(!cerca(dopo, "sub-t2") && !cerca(dopo, "sub-t3"));
  assert.match(tip(dopo, "scheda-tab-t1"), /mostra 2 worker/, "folded: how many, in the tooltip");
  assert.equal(cerca(dopo, "agent-fold-t4").click ?? null, null, "a session without workers has nothing to fold");
});

test("spazi: a space's dot, the most urgent of its sessions, only folded or on the rail (M86-S42)", async () => {
  const finto = sessioni();
  const { v, cx, albero } = await avvia(finto);
  assert.equal(cerca(albero, "stato-spazio-s1"), null, "open: its sessions show their own");
  cerca(albero, "spazio-piega-s1").click(null, cx);
  const piegato = await disegna(v, cx);
  assert.deepEqual(righe(piegato), ["space-s1", "space-vps/s9", "scheda-vps/tab-t7"], "folded: its tabs hidden");
  assert.deepEqual(chiamata(cerca(piegato, "stato-spazio-s1"), "bg"), ["blocked"], "the scout under the first mate waits for you");
  assert.equal(cerca(piegato, "stato-spazio-vps/s9"), null, "a space whose sessions are idle: no dot");
  assert.deepEqual(JSON.parse(localStorage.getItem("spazi.piegati")), ["s1"], "kept");
  // Working beats nothing, done beats working.
  finto.agenti.find((a) => a.address === "t3").status = "idle";
  assert.equal(cerca(await disegna(v, cx), "stato-spazio-s1").tipo, "svg", "working: the spinner");
  finto.agenti.find((a) => a.address === "t4").status = "done";
  assert.deepEqual(chiamata(cerca(await disegna(v, cx), "stato-spazio-s1"), "bg"), ["done"]);
  // On the rail, open or folded.
  finto.sidebar = 44;
  localStorage.mem.clear();
  const { albero: rail } = await avvia(finto);
  assert.deepEqual(chiamata(cerca(rail, "stato-spazio-s1"), "bg"), ["done"]);
  assert.ok(chiamata(cerca(rail, "stato-spazio-s1"), "absolute"), "in the corner of the space's icon");
});

test("spazi: without readable environments the first mate is found by its folder, meta stays plain", async () => {
  const finto = sessioni({ ambienti: {} });
  const { albero } = await avvia(finto);
  assert.deepEqual(righe(albero).slice(0, 4), ["space-s1", "scheda-tab-t1", "sub-t2", "sub-t3"]);
  assert.equal(iconaRiga(cerca(albero, "scheda-tab-t4")).colore, "dim", "unknown: a plain session's grey");
  assert.equal(iconaRiga(cerca(albero, "scheda-tab-t1")).colore, "#c77dff");
  assert.equal(iconaRiga(cerca(albero, "sub-t2")).colore, "#ff8c1a", "the worker's record, read from its first mate's home");
});

test("spazi: on another machine (the Mac's first mate and workers) the records are read there", async () => {
  const finto = sessioni({ ambienti: {} });
  const mac = (a) => (a.startsWith("vps/") ? a : `mac/${a}`);
  finto.terminali = finto.terminali.map((t) => ({ ...t, address: mac(t.address) }));
  finto.agenti = finto.agenti.map((a) => ({ ...a, address: mac(a.address), pane: mac(a.pane), tab: mac(a.tab) }));
  finto.riquadri = finto.riquadri.map((p) => ({ ...p, pane: mac(p.pane), terminal: mac(p.terminal), tab: mac(p.tab) }));
  finto.spazi = finto.spazi.map((s) => (s.machine ? s : { ...s, id: mac(s.id), machine: "mac", tabs: s.tabs.map((x) => ({ ...x, id: mac(x.id) })) }));
  finto.collegate = ["mac", "vps"];
  const { albero } = await avvia(finto);
  const tutte = righe(albero);
  assert.deepEqual(tutte.slice(tutte.indexOf("scheda-mac/tab-t1"), tutte.indexOf("scheda-mac/tab-t1") + 3), ["scheda-mac/tab-t1", "sub-mac/t2", "sub-mac/t3"]);
  assert.ok(!tutte.includes(`space-mac/${FM_SPAZIO}`));
  assert.deepEqual(finto.letture.filter(([p]) => p.endsWith(".meta")).sort(), [[`${FM}/state/giro.meta`, "mac"], [`${FM}/state/lavoro.meta`, "mac"]]);
  assert.equal(iconaRiga(cerca(albero, "sub-mac/t2")).colore, "#ff8c1a");
  assert.equal(iconaRiga(cerca(albero, "sub-mac/t3")).colore, "#ff8c1a", "the remote tab's name");
});

test("spazi: Herdr's sub-agents without a pane sit under their parent; a click peeks", async () => {
  const finto = sessioni();
  finto.terminali.push({ address: "t10", state: "live", parent: "t4", name: "ricerca", status: "working", program: { key: "claude", name: "Claude Code", agent: true }, labels: {} });
  const { albero } = await avvia(finto);
  const tutte = righe(albero);
  assert.equal(tutte[tutte.indexOf("scheda-tab-t4") + 1], "sub-t10");
  assert.deepEqual(testi(cerca(albero, "sub-t10")), ["ricerca"]);
  assert.equal(cerca(cerca(albero, "sub-t10"), "stato-t10").arg, "mods/workspace-chrome/spinner.svg");
  cerca(albero, "sub-t10").click();
  assert.deepEqual(finto.comandi.at(-1), ["terminal.peek", { terminal: "t10" }]);
  cerca(albero, "sub-t2").click();
  assert.deepEqual(finto.comandi.at(-1), ["pane.focus", { terminal: "t2" }], "a worker with a pane: its terminal");
});

test("spazi: the agent's menu, a popup of this mod; its entries", async () => {
  const finto = sessioni();
  const { albero } = await avvia(finto);
  cerca(albero, "scheda-tab-t4").giu.right();
  const o = finto.overlay.at(-1);
  assert.deepEqual([o.mod, o.kind, o.props], ["spazi", "popup", { menuAgente: { address: "t4", pane: "p-t4", tab: "tab-t4" } }]);
  cerca(albero, "sub-t3").giu.right();
  assert.deepEqual(finto.overlay.at(-1).props, { menuAgente: { address: "t3", pane: "p-t3", tab: "tab-t3" } }, "a worker's too");

  finto.proprieta = { overlay: "ov9", menuAgente: o.props.menuAgente };
  const menu = new Spazi();
  menu.init({}, contesto());
  const c2 = contesto();
  let m = menu.render(c2);
  assert.deepEqual(ids(m), ["menu-agente", "agente-rinomina", "agente-copia-percorso", "agente-cartella", "agente-chiudi", "agente-copia", "agente-comandi"]);
  assert.equal(testi(m)[0], "Claude · terminale t4");
  cerca(m, "agente-rinomina").click();
  assert.deepEqual(finto.comandi.at(-1), ["tab.rename", { id: "tab-t4" }]);
  cerca(m, "agente-cartella").click();
  assert.deepEqual(finto.esecuzioni.at(-1).slice(0, 2), ["xdg-open", [`${CASA}/vibes`]], "the folder opens on this computer");
  cerca(m, "agente-copia-percorso").click(null, c2);
  assert.equal(c2.appunti, `${CASA}/vibes`);
  cerca(m, "agente-chiudi").click();
  assert.deepEqual([finto.overlay.at(-1).mod, finto.overlay.at(-1).props.command], ["confirm", { name: "terminal.kill", args: { terminal: "t4" } }], "close asks first");
  // Claude copies its last answer itself: /copy goes in its prompt.
  finto.lettura = { code: 0, stdout: "", stderr: "" };
  cerca(m, "agente-copia").click(null, c2);
  assert.deepEqual(finto.hcs.at(-1), ["send", "t4", "/copy"]);
  // Mattia's commands, from his file, are rows that write themselves in the prompt.
  finto.proprieta = { overlay: "ov9", menuAgente: { ...o.props.menuAgente, comandi: ["/compact"] } };
  m = menu.render(contesto());
  cerca(m, "agente-comando-0").click();
  assert.deepEqual(finto.hcs.at(-1), ["send", "t4", "/compact"]);
  finto.proprieta = { overlay: "ov9", menuAgente: o.props.menuAgente };
  // Another machine's agent: no folder to open here.
  finto.proprieta = { overlay: "ov9", menuAgente: { address: "vps/t7" } };
  m = menu.render(contesto());
  assert.equal(cerca(m, "agente-cartella").click ?? null, null);
  cerca(m, "agente-copia").click();
  assert.deepEqual(finto.hcs.at(-1), ["send", "vps/t7", "/copy"], "on its machine, through hc");
  // The popup is tall enough for every row.
  assert.ok(o.height >= altezza(cerca(menu.render(contesto()), "menu-agente"), 16, o.width), "nothing clipped");
});

// Clicks a machine's "+" (or its empty row's "New space") and returns the space.new it ran.
async function nuovo(finto, v, cx, id) {
  cerca(await disegna(v, cx), id).click({ stop_propagation() {} }, cx);
  await disegna(v, cx);
  return finto.comandi.filter(([n]) => n === "space.new").at(-1)?.[1] ?? null;
}

test("spazi: the + of another machine makes the space in that machine's home, not where its core started", async () => {
  const finto = new Finto({ collegate: ["mac-mini"], remote: { "mac-mini": { kernel: "Darwin", casa: "/Users/qualcuno" } } });
  const { v, cx } = await avvia(finto);
  assert.deepEqual(await nuovo(finto, v, cx, "machine-add-mac-mini"), { machine: "mac-mini", folder: "/Users/qualcuno" }, "the Mac's home");
  assert.deepEqual(await nuovo(finto, v, cx, "machine-add-local"), { machine: "" }, "this computer keeps brudr's own choice");
  assert.ok(!finto.esecuzioni.some(([c, , on]) => c === "sh" && on === null), "this computer is not asked");
  finto.spazi = [{ id: "s1", name: "casa", active: true, machine: null, tabs: [] }];
  assert.deepEqual(await nuovo(finto, v, cx, "machine-new-mac-mini"), { machine: "mac-mini", folder: "/Users/qualcuno" }, "its empty row too");
});

test("spazi: the home is asked at each click, so a machine whose home changed gets the new one", async () => {
  const finto = new Finto({ collegate: ["mac-mini"], remote: { "mac-mini": { kernel: "Darwin", casa: "/Users/a" } } });
  const { v, cx } = await avvia(finto);
  assert.deepEqual(await nuovo(finto, v, cx, "machine-add-mac-mini"), { machine: "mac-mini", folder: "/Users/a" });
  finto.remote["mac-mini"] = { kernel: "Linux", osRelease: "ID=arch\n", casa: "/home/b" };
  assert.deepEqual(await nuovo(finto, v, cx, "machine-add-mac-mini"), { machine: "mac-mini", folder: "/home/b" }, "rebuilt under the same name");
  delete finto.remote["mac-mini"].casa;
  assert.deepEqual(await nuovo(finto, v, cx, "machine-add-mac-mini"), { machine: "mac-mini" }, "no old home when it can't say it now");
  finto.remote["mac-mini"].casa = "/home/b";
  assert.deepEqual(await nuovo(finto, v, cx, "machine-add-mac-mini"), { machine: "mac-mini", folder: "/home/b" }, "a failure once is not kept");
});

test("spazi: two clicks on the + before the home answers open one space, and the next click another", async () => {
  const finto = new Finto({ collegate: ["mac-mini"], remote: { "mac-mini": { kernel: "Darwin", casa: "/Users/a" } } });
  const { v, cx } = await avvia(finto);
  const albero = await disegna(v, cx);
  const piu = cerca(albero, "machine-add-mac-mini");
  piu.click({ stop_propagation() {} }, cx);
  piu.click({ stop_propagation() {} }, cx);
  await disegna(v, cx);
  const nuovi = () => finto.comandi.filter(([n]) => n === "space.new");
  assert.deepEqual(nuovi(), [["space.new", { machine: "mac-mini", folder: "/Users/a" }]]);
  assert.deepEqual(await nuovo(finto, v, cx, "machine-add-mac-mini"), { machine: "mac-mini", folder: "/Users/a" });
  assert.equal(nuovi().length, 2, "once answered, a click opens a space again");
});

test("spazi: a machine that can't say its home gets no folder, so brudr chooses as before", async () => {
  const finto = new Finto({ collegate: ["mac-mini"], remote: { "mac-mini": { kernel: "Darwin" } } });
  const { v, cx } = await avvia(finto);
  assert.deepEqual(await nuovo(finto, v, cx, "machine-add-mac-mini"), { machine: "mac-mini" });
  assert.deepEqual(finto.comandi.filter(([n]) => n === "space.new").length, 1, "one space, not one per try");
});

test("spazi: under strips a click hides a shown tab and shows a hidden one; a strip is born from a tab's menu", async () => {
  // Tab a is in the strip on screen, tab b is hidden.
  const strisce = { current: "k1", strips: [
    { id: "k1", name: "Strip 1", color: "#4fc3f7", current: true, tabs: ["a"] },
    { id: "k2", name: "Strip 2", color: "#ffb74d", current: false, tabs: [] },
  ] };
  const finto = conSchede({ strisce });
  const { albero } = await avvia(finto);
  const tutti = ids(albero);
  assert.equal(tutti.filter((i) => i.startsWith("striscia-")).length, 0, "no list of strips: the rows' colors say them");
  assert.ok(!tutti.includes("space-new") && tutti.includes("spazio-nuovo-s1") && !tutti.includes("sidebar-stringi"));
  assert.ok(tutti.includes("scheda-vai-a") && !tutti.includes("scheda-vai-b"), "only a tab in a strip has the arrow to its column");
  cerca(albero, "scheda-a").click();
  assert.deepEqual(finto.comandi.at(-1), ["strip.hide", { tab: "a" }]);
  cerca(albero, "scheda-b").click();
  assert.deepEqual(finto.comandi.at(-1), ["tab.select", { id: "b" }]);
  // The menu of a tab: to the other strip, to a new one, out of its own.
  const menu = menuDi({ tipo: "scheda", id: "a", space: "s1" }, [], strisce);
  assert.deepEqual(menu.strisce.map((v) => [v.id, v.comando, v.args, v.colore]), [["striscia-k2", "strip.move", { tab: "a", id: "k2" }, strisce.strips[1].color],
    ["striscia-nuova", "strip.new", { tab: "a" }, null]], "the strips are dots of their colors, then a new one");
  assert.deepEqual(menu.icone.map((v) => [v.id, v.comando]), [["rinomina", "tab.rename"], ["picker", "picker"], ["nascondi", "strip.hide"], ["chiudi", "tab.close"]]);
  assert.deepEqual(pallini("a", null), []);
  // An agent's row has its own menu: the same rows about strips are there.
  assert.deepEqual(vociStriscia("b", strisce).map((v) => v[0]), ["striscia-k1", "striscia-k2", "striscia-nuova"]);
  assert.deepEqual(vociStriscia("a", null), []);
});
