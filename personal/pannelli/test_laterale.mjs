// test_laterale.mjs: tipi.js (the session kinds, in the spazi mod since the agenti mod went, 14
// December 2026) and stato-icone, which stays in the repository, against a fake brudr. The spazi
// mod's rows of agents are tested in test_spazi.mjs.
//
// Usage: node --test personal/pannelli/test_laterale.mjs
//
// tipi.js and dati.js are plain modules; stato-icone runs with fake gpui-kit, gpui-base and herdr
// modules (in a temporary folder), whose elements record every call: what a test reads is what the
// mod asked brudr to draw. No Herdr, no core.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  CHIAVI, MOTIVO, leggiAmbiente, sha256, impronta, improntaCasa, nomeLavoro, tipoLavoro, tipoAmbiente, classifica, coloreTipo, COLORI, TIPI,
  taskDi, percorsoMeta, leggiMeta, tipoMeta, etichettaTipo, famiglia, iconaFamiglia, nomeFamiglia, ultimeRighe,
} from "./mods/spazi/tipi.js";
import { tastoPalette, dove, breve } from "./mods/stato-icone/dati.js";

const QUI = path.dirname(fileURLToPath(import.meta.url));
const CASA = "/casa";
const FM = `${CASA}/.local/share/firstmate`;
const HOME_TAG = `firstmate-${sha256(FM).slice(0, 8)}`;

// ---- tipi.js

test("sha256 as sha256sum, and the 8 digits firstmate puts in firstmate.home", () => {
  assert.equal(sha256(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(sha256("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(sha256("è€😀"), "4e3957f97376e8b6dcde01075f7fb0f068cbce4adb8658c48623080bdb2156c2", "UTF-8, up to four bytes");
  assert.equal(impronta("/abc/"), impronta("/abc"));
  assert.equal(impronta(""), null);
  assert.equal(improntaCasa("firstmate-0123abcd"), "0123abcd");
  assert.equal(improntaCasa("2ndmate-x-0123abcd"), "0123abcd");
  assert.equal(improntaCasa("firstmate"), null);
});

test("only the keys in CHIAVI come out of the environment", () => {
  assert.equal(MOTIVO, `^(${CHIAVI.join("|")})=`);
  assert.ok(!CHIAVI.some((k) => /TOKEN|KEY|SECRET|PASS/.test(k)));
  const env = leggiAmbiente("CC_LAUNCHER=ccf\0CLAUDE_CONFIG_DIR=/casa/.config/firstmate/claude\0ALTRO=x\0\0");
  assert.deepEqual(env, { CC_LAUNCHER: "ccf", CLAUDE_CONFIG_DIR: "/casa/.config/firstmate/claude" });
  assert.deepEqual(leggiAmbiente(""), {});
});

test("a worker's name: --name in what runs in it, else its tab; ship or scout from it", () => {
  assert.equal(nomeLavoro({ foreground: { argv: ["claude", "--resume", "x", "--name", "cm 🟧 t4t-lavoro"] } }), "cm 🟧 t4t-lavoro");
  assert.equal(nomeLavoro({ foreground: { argv: ["pi", "--name=sc 🟦 t9-giro"] } }), "sc 🟦 t9-giro");
  assert.equal(nomeLavoro({ foreground: { argv: ["bash"] } }, "cm 🟥 t2-fix"), "cm 🟥 t2-fix");
  assert.equal(nomeLavoro({ foreground: { argv: ["bash"] } }, "1"), null, "a tab nobody renamed says nothing");
  assert.equal(nomeLavoro({}, ""), null);
  assert.equal(tipoLavoro("cm 🟧 t4t-lavoro"), "ship");
  assert.equal(tipoLavoro("cm 🟥 t2-fix"), "ship", "a correction ship is a ship");
  assert.equal(tipoLavoro("sc 🟦 t9-giro"), "scout");
  assert.equal(tipoLavoro("1"), null);
  assert.equal(tipoLavoro(null), null);
});

test("the kind an environment names", () => {
  const t = (env, prog) => tipoAmbiente(env, prog, CASA);
  assert.equal(t({ CC_LAUNCHER: "ccf", CLAUDE_CONFIG_DIR: `${CASA}/.config/firstmate/claude` }, "claude"), "firstmate");
  assert.equal(t({ AGF_LAUNCHER: "agf" }, "antigravity"), "firstmate");
  assert.equal(t({ PI_CODING_AGENT_DIR: `${CASA}/.config/firstmate/pi/` }, "pi"), "firstmate", "pif's profile");
  assert.equal(t({}, "claude"), "meta", "Claude on the default profile");
  assert.equal(t({ CLAUDE_CONFIG_DIR: `${CASA}/.claude` }, "claude"), "meta");
  assert.equal(t({}, "codex"), "meta", "Codex on the default profile");
  assert.equal(t({ CODEX_HOME: `${CASA}/.codex` }, "codex"), "meta");
  assert.equal(t({ CC_LAUNCHER: "cco" }, "claude"), "meta");
  assert.equal(t({ CLAUDE_CONFIG_DIR: `${CASA}/.config/firstmate/claude` }, "claude"), null, "office's profile without its launcher");
  assert.equal(t({ CODEX_HOME: `${CASA}/.codex-fm` }, "codex"), null);
  assert.equal(t({}, "pi"), "meta", "pim: Pi on the default profile");
  assert.equal(t({ PI_CODING_AGENT_DIR: `${CASA}/.pi/agent` }, "pi"), "meta");
  assert.equal(t({ PI_CODING_AGENT_DIR: `${CASA}/.pi-altro` }, "pi"), null);
  assert.equal(t({}, "antigravity"), "meta", "agm: agy without agf's mark");
  assert.equal(t({}, null), null);
  assert.equal(t({ FM_TASK_ID: "x", CC_LAUNCHER: "ccf" }, "claude"), null, "a worker inherits ccf: its labels say what it is");
  assert.equal(t(null, "claude"), null, "not read: unknown");
});

test("the task's record: its path in the first mate's home, and ship or scout from it", () => {
  assert.equal(taskDi({ labels: { "firstmate.task": "fm-brudr-verticale-v2" } }), "brudr-verticale-v2");
  assert.equal(taskDi({ labels: { "firstmate.task": "fm-../x" } }), null);
  assert.equal(taskDi({ labels: { "firstmate.task": "fm-a/b" } }), null);
  assert.equal(taskDi({ labels: { "firstmate.task": "altro" } }), null);
  assert.equal(taskDi({}), null);
  assert.equal(percorsoMeta(`${FM}/`, "lavoro"), `${FM}/state/lavoro.meta`);
  assert.equal(percorsoMeta("relativa", "lavoro"), null);
  assert.equal(percorsoMeta(FM, null), null);
  const m = leggiMeta("window=default:t4t\nkind=ship\nrole=correzione\nhc_terminal=t4t\n");
  assert.deepEqual(m, { window: "default:t4t", kind: "ship", role: "correzione", hc_terminal: "t4t" });
  assert.equal(leggiMeta(null), null);
  assert.equal(tipoMeta(m, "t4t"), "ship", "a correction ship is a ship");
  assert.equal(tipoMeta(m, "t9"), null, "a record of another terminal");
  assert.equal(tipoMeta({ kind: "scout", window: "default:t9" }, "t9"), "scout", "older records: the window");
  assert.equal(tipoMeta({ kind: "scout" }, "t9"), "scout");
  assert.equal(tipoMeta({ kind: "secondmate", hc_terminal: "t9" }, "t9"), null);
  assert.equal(tipoMeta(null, "t9"), null);
});

// The scenario's terminals: a first mate (ccf, in the firstmate home), a ship and a scout of its
// home, a meta Claude, a plain Pi, and on vps a Codex on its default profile.
function scenario() {
  const lab = (task, tab) => ({ "firstmate.task": task, "firstmate.home": HOME_TAG, "herdr.space": `fm-${HOME_TAG}`, "herdr.tab": tab });
  const agente = (key, name) => ({ key, name, icon: `icons/${key}.svg`, tint: true, agent: true });
  const terminali = [
    { address: "t1", state: "live", program: agente("claude", "Claude Code"), foreground: { pid: 101, cwd: FM, argv: ["node"] }, labels: {} },
    { address: "t2", state: "live", program: agente("claude", "Claude Code"), foreground: { pid: 102, cwd: "/w/a", argv: ["node", "srt"] }, labels: lab("fm-lavoro", "tab-t2") },
    { address: "t3", state: "live", program: agente("pi", "Pi"), foreground: { pid: 103, cwd: "/w/b", argv: ["pi"] }, labels: lab("fm-giro", "tab-t3") },
    { address: "t4", state: "live", program: agente("claude", "Claude Code"), foreground: { pid: 104, cwd: `${CASA}/vibes`, argv: ["claude"] }, labels: {} },
    { address: "t5", state: "live", program: agente("pi", "Pi"), foreground: { pid: 105, cwd: `${CASA}/x`, argv: ["pi"] }, labels: {} },
    { address: "vps/t7", state: "live", program: agente("codex", "Codex"), foreground: { pid: 107, cwd: "/srv", argv: ["codex"] }, labels: {} },
    { address: "t8", state: "live", program: { key: "fish", name: "fish", agent: false }, foreground: { pid: 108, cwd: FM, argv: ["fish"] }, labels: {} },
  ];
  const ambienti = new Map([
    ["t1", { CC_LAUNCHER: "ccf", CLAUDE_CONFIG_DIR: `${CASA}/.config/firstmate/claude` }],
    ["t2", { CC_LAUNCHER: "ccf", FM_TASK_ID: "lavoro" }],
    ["t3", {}],
    ["t4", {}],
    ["t5", { PI_CODING_AGENT_DIR: `${CASA}/.pi-prova` }],
    ["vps/t7", {}],
    ["t8", {}],
  ]);
  // t2's tab was never renamed (as on the screen): its kind is in its record only.
  const schede = new Map([["tab-t2", "1"], ["tab-t3", "sc 🟦 t3-giro"]]);
  const mete = new Map([["t2", { kind: "ship", hc_terminal: "t2" }]]);
  return { terminali, ambienti, schede, mete };
}

test("classifica: kinds, and the workers under the first mate of their home", () => {
  const { terminali, ambienti, schede, mete } = scenario();
  let c = classifica(terminali, ambienti, schede, CASA);
  assert.deepEqual(Object.fromEntries(c.sotto), { t1: ["t2", "t3"] });
  assert.deepEqual(Object.fromEntries(c.capo), { t2: "t1", t3: "t1" });
  assert.deepEqual(Object.fromEntries(c.percorsi), { t2: `${FM}/state/lavoro.meta`, t3: `${FM}/state/giro.meta` },
    "the records to read, in the first mate's home");
  assert.equal(c.tipi.get("t2"), undefined, "before its record is read");
  c = classifica(terminali, ambienti, schede, CASA, mete);
  assert.deepEqual(Object.fromEntries(c.tipi), { t1: "firstmate", t2: "ship", t3: "scout", t4: "meta", "vps/t7": "meta" });
  assert.deepEqual(Object.fromEntries(c.nomi), { t2: "lavoro", t3: "sc 🟦 t3-giro" }, "the task id when firstmate's name can't be seen");
});

test("classifica: the first mate by its folder alone when its environment can't be read", () => {
  const { terminali, schede } = scenario();
  const c = classifica(terminali, new Map(), schede, CASA);
  assert.equal(c.tipi.get("t1"), "firstmate");
  assert.deepEqual(c.sotto.get("t1"), ["t2", "t3"]);
  assert.equal(c.tipi.get("t4"), undefined, "unknown: the normal color");
});

test("classifica: two agents in the firstmate home: the launcher decides, else none", () => {
  const { terminali, ambienti, schede } = scenario();
  const altro = { ...terminali[0], address: "t9", foreground: { ...terminali[0].foreground, pid: 109 } };
  const con = [...terminali, altro];
  // t9 is a meta Claude that went into the firstmate home: not a candidate.
  let c = classifica(con, new Map([...ambienti, ["t9", {}]]), schede, CASA);
  assert.deepEqual(c.sotto.get("t1"), ["t2", "t3"]);
  assert.equal(c.tipi.get("t9"), "meta");
  // Neither environment read: two candidates, nobody is sure: the workers stay on top.
  c = classifica(con, new Map(), schede, CASA);
  assert.equal(c.sotto.size, 0);
  assert.equal(c.capo.size, 0);
  assert.equal(c.tipi.get("t3"), "scout", "still colored, by firstmate's name");
});

test("classifica: a first mate on another machine only takes that machine's workers", () => {
  const { terminali, ambienti, schede } = scenario();
  const remoti = terminali.map((t) => (["t2", "t3"].includes(t.address) ? { ...t, address: `vps/${t.address}` } : t));
  const c = classifica(remoti, ambienti, schede, CASA);
  assert.equal(c.sotto.size, 0, "the local first mate is not theirs");
  assert.equal(c.tipi.get("vps/t3"), "scout", "its tab's name, under its machine");
});

test("classifica: finished terminals don't count", () => {
  const { terminali, ambienti, schede } = scenario();
  const c = classifica(terminali.map((t) => (t.address === "t1" ? { ...t, state: "finished" } : t)), ambienti, schede, CASA);
  assert.equal(c.tipi.get("t1"), undefined);
  assert.equal(c.sotto.size, 0);
});

test("the kinds' colors: meta red, first mate violet, worker orange (ship and scout), lounge green", () => {
  assert.deepEqual(Object.keys(COLORI), TIPI);
  const tema = new Proxy({}, { get: (_t, k) => String(k) });
  const scuri = TIPI.map((x) => coloreTipo(tema, x, true));
  const chiari = TIPI.map((x) => coloreTipo(tema, x, false));
  assert.deepEqual(scuri, ["#c77dff", "#ff8c1a", "#ff8c1a", "#ff4d4d", "#40d97a"]);
  assert.deepEqual(chiari, ["#7b2cbf", "#d9480f", "#d9480f", "#c9184a", "#0f8a2f"]);
  assert.equal(new Set(scuri).size, 4, "the two workers alike");
  assert.equal(new Set(chiari).size, 4);
  // Saturated: the strongest and weakest channels far apart.
  for (const c of [...scuri, ...chiari]) {
    const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    assert.ok(Math.max(...v) - Math.min(...v) >= 120, c);
  }
  assert.equal(coloreTipo(tema, "altro", true), null, "a plain session: the caller's grey");
  assert.equal(coloreTipo(tema, undefined, true), null);
  assert.equal(etichettaTipo("ship"), "worker ship");
  assert.equal(etichettaTipo(undefined), "sessione classica");
});

test("an agent's family: a generic shape per family, a generic one for any other agent", () => {
  assert.equal(famiglia({ key: "claude" }), "claude");
  assert.equal(famiglia({ key: "antigravity" }), "antigravity");
  assert.equal(famiglia({ key: "opencode", name: "OpenCode" }), "agente");
  assert.equal(famiglia(null), "agente");
  assert.equal(iconaFamiglia({ key: "codex" }), "mods/spazi/icone/famiglia-codex.svg");
  assert.equal(nomeFamiglia({ key: "pi" }), "Pi");
  assert.equal(nomeFamiglia({ key: "opencode", name: "OpenCode" }), "OpenCode");
  for (const f of ["claude", "codex", "pi", "antigravity", "agente"]) {
    assert.ok(fs.existsSync(path.join(QUI, "mods", "spazi", "icone", `famiglia-${f}.svg`)), f);
  }
});

test("ultimeRighe: the last lines, without the empty ones at the end", () => {
  assert.equal(ultimeRighe("a\nb\nc\n\n\n", 2), "b\nc");
  assert.equal(ultimeRighe("a\nb", 5), "a\nb");
  assert.equal(ultimeRighe(null, 3), "");
});

// ---- stato-icone/dati.js

test("dove: machine, folder and branch of the focused pane", () => {
  const spazi = [{ id: "s1", active: true, machine: null, folder: "/p", branch: "main" }];
  const riquadri = [{ pane: "p1", cwd: "/p/sub", branch: "feat" }, { pane: "vps/p2", cwd: "/srv", branch: null }];
  assert.deepEqual(dove(spazi, riquadri, { pane: "p1", terminal: "t1" }), { macchina: null, percorso: "/p/sub", ramo: "feat" });
  assert.deepEqual(dove(spazi, riquadri, { pane: "vps/p2", terminal: "vps/t2" }), { macchina: "vps", percorso: "/srv", ramo: null });
  assert.deepEqual(dove(spazi, riquadri, { pane: null, terminal: "t9", cwd: "/blocco" }), { macchina: null, percorso: "/blocco", ramo: null },
    "a layout terminal block: its folder, no branch to tell");
  assert.deepEqual(dove(spazi, riquadri, null), { macchina: null, percorso: "/p", ramo: "main" });
  assert.deepEqual(dove([], [], null), { macchina: null, percorso: null, ramo: null });
  assert.equal(breve("/casa/x", "/casa"), "~/x");
  assert.equal(breve("/casa", "/casa"), "~");
  assert.equal(breve("/casalinga", "/casa"), "/casalinga");
  assert.equal(tastoPalette([{ section: "global", action: "app.palette", keys: "ctrl-shift-p" }], "linux"), "Ctrl+Shift+P");
  assert.equal(tastoPalette([{ section: "global", action: "app.palette", keys: "cmd-shift-p" }], "macos"), "⌘⇧P");
  assert.equal(tastoPalette([], "linux"), null);
});

// ---- the mods, against a fake brudr

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "test-laterale-"));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const scrivi = (rel, testo) => {
  fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
  fs.writeFileSync(path.join(tmp, rel), testo);
};
for (const mod of ["stato-icone"]) {
  const dir = path.join(QUI, "mods", mod);
  for (const f of fs.readdirSync(dir)) if (f.endsWith(".js")) scrivi(`${mod}/${f}`, fs.readFileSync(path.join(dir, f)));
  scrivi(`${mod}/package.json`, '{"type":"module"}');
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
export const HoverCard = { new: (id) => globalThis.ELEMENTO("HoverCard", id) };`);
const NOMI = ["agents", "terminals", "panes", "focused", "spaces", "run", "theme", "shared", "setShared", "setAgentOrder", "openOverlay",
  "closeOverlay", "props", "window", "layout", "exec", "hc", "home", "settings", "keys", "updates", "readTextFile", "notify"];
pacchetto("herdr", NOMI.map((n) => `export const ${n} = (...a) => globalThis.FINTO.${n}(...a);`).join("\n"));
globalThis.localStorage = { mem: new Map(), getItem(k) { return this.mem.get(k) ?? null; }, setItem(k, v) { this.mem.set(k, String(v)); }, removeItem(k) { this.mem.delete(k); } };

// An element records its kind (with the svg's path or the HoverCard's id), its calls in order, its
// children, and the HoverCard's slots (trigger, content) as children too.
globalThis.ELEMENTO = (tipo, arg = null) => {
  const e = { tipo, arg, id: tipo === "HoverCard" ? arg : null, click: null, figli: [], slot: {}, chiamate: [] };
  const p = new Proxy(e, {
    get(t, k) {
      if (k === "_e") return t;
      if (k === "then") return undefined; // not a promise: an async function may return it
      if (k === "id") return (x) => ((t.id = x), p);
      if (k === "on_click") return (f) => ((t.click = f), t.chiamate.push(["on_click"]), p);
      if (k === "child") return (c) => (t.figli.push(c), p);
      if (k === "children") return (cs) => (t.figli.push(...cs), p);
      if (k === "when") return (c, f) => (c ? f(p) : p);
      if (k === "trigger" || k === "content") return (c) => ((t.slot[k] = c?._e), t.figli.push(c), p);
      if (k === "hover") return (f) => (f(globalThis.ELEMENTO("stile")), t.chiamate.push(["hover"]), p);
      if (k === "tooltip") return (x) => {
        if (typeof x !== "string") throw new Error(`tooltip(${x}) on ${t.id}`);
        t.chiamate.push(["tooltip", x]);
        return p;
      };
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
const ids = (x) => {
  const e = el(x);
  return e && typeof e === "object" ? [e.id, ...e.figli.flatMap(ids)].filter(Boolean) : [];
};
const testi = (x) => {
  const e = el(x);
  return e && typeof e === "object" ? e.figli.flatMap((f) => (typeof f === "string" ? [f] : testi(f))) : [];
};
const chiamata = (e, nome) => e?.chiamate.find((c) => c[0] === nome)?.slice(1) ?? null;

class Finto {
  constructor(d) {
    Object.assign(this, { agenti: [], terminali: [], spazi: [], riquadri: [], fuoco: null, condivisi: new Map(), comandi: [], esecuzioni: [],
      sidebar: 268, proprieta: null, ambienti: {}, tasti: [], pronto: null, overlay: [] }, d);
  }
  agents() { return structuredClone(this.agenti); }
  terminals() { return structuredClone(this.terminali); }
  panes() { return structuredClone(this.riquadri); }
  focused() { return structuredClone(this.fuoco); }
  spaces() { return structuredClone(this.spazi); }
  run(n, a = {}) { this.comandi.push([n, a]); return null; }
  theme() { return new Proxy({}, { get: (_t, k) => String(k) }); }
  shared(k) { return this.condivisi.get(k) ?? null; }
  setShared(k, v) { this.condivisi.set(k, v); return null; }
  setAgentOrder(a) { this.ordine = a; return null; }
  openOverlay(o) { this.overlay.push(o); return "ov1"; }
  closeOverlay(id) { (this.chiusi ??= []).push(id); return null; }
  props() { return this.proprieta; }
  async hc(args) { (this.hcs ??= []).push(args); return this.lettura ?? { code: 1, stdout: "", stderr: "no" }; }
  notify(n) { (this.notifiche ??= []).push(n); return null; }
  window() { return { platform: "linux", titlebar: "none", buttons: false }; }
  layout() { return { id: "root", type: "row", children: [{ id: "sidebar", type: "column", size: { px: this.sidebar }, children: [] }] }; }
  async exec(cmd, args, opts = {}) {
    this.esecuzioni.push([cmd, args, opts]);
    if (cmd === "uname") return { code: 0, stdout: "portatile.local\n", stderr: "" };
    if (cmd === "grep") {
      const pid = /\/proc\/(\d+)\/environ$/.exec(args.at(-1))?.[1];
      const env = this.ambienti[pid];
      if (env === undefined) return { code: 2, stdout: "", stderr: "No such file" };
      const righe = Object.entries(env).map(([k, v]) => `${k}=${v}\0`).join("");
      return { code: righe ? 0 : 1, stdout: righe, stderr: "" };
    }
    return { code: 127, stdout: "", stderr: "" };
  }
  home() { return CASA; }
  async readTextFile(p, opts) { (this.letture ??= []).push([p, opts?.on ?? null]); return this.file?.[p] ?? null; }
  settings() { return { dark: true, zoom: 1 }; }
  keys() { return this.tasti; }
  updates() { return { app: { ready: this.pronto } }; }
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
async function disegna(v, cx) {
  for (let i = 0; i < 20; i++) {
    const albero = v.render(cx);
    if (!cx.attese.size) return albero;
    await Promise.allSettled([...cx.attese]);
  }
  throw new Error("never quiet");
}

const { default: StatoIcone } = await import(pathToFileURL(path.join(tmp, "stato-icone", "main.js")).href);

test("stato-icone: two icons, each with its card", async () => {
  const b = new Finto({
    spazi: [{ id: "s1", active: true, machine: null, folder: `${CASA}/p`, branch: "main", tabs: [] }],
    riquadri: [{ pane: "p1", cwd: `${CASA}/p/sub`, branch: "feat" }],
    fuoco: { pane: "p1", terminal: "t1" },
    tasti: [{ section: "global", action: "app.palette", keys: "ctrl-shift-p" }],
  });
  globalThis.FINTO = b;
  const v = new StatoIcone();
  const cx = contesto();
  v.init(null, cx);
  let a = await disegna(v, cx);
  const carte = el(a).figli.map(el);
  assert.deepEqual(carte.map((c) => [c.tipo, c.id, chiamata(c, "anchor")?.[0]]),
    [["HoverCard", "stato-dove", "bottom_left"], ["HoverCard", "stato-comandi", "bottom_left"]], "above the icons");
  const [posto, comandi] = carte;
  assert.equal(posto.slot.trigger.id, "stato-macchina");
  assert.equal(posto.slot.trigger.figli.map(el)[0].arg, "mods/workspace-chrome/monitor.svg");
  assert.deepEqual(testi(posto.slot.content), ["Macchina", "Questo computer (portatile)", "Percorso", "~/p/sub", "Ramo", "feat"]);
  assert.equal(comandi.slot.trigger.id, "stato-impostazioni");
  assert.equal(comandi.slot.trigger.figli.map(el)[0].arg, "mods/workspace-chrome/settings.svg");
  assert.deepEqual(testi(comandi.slot.content), ["Impostazioni", "Comandi", "Ctrl+Shift+P", "Cerca"]);
  for (const id of ["voce-impostazioni", "voce-comandi", "voce-cerca", "stato-impostazioni"]) cerca(a, id).click();
  assert.deepEqual(b.comandi, [["app.settings", {}], ["app.palette", {}], ["mod.open", { name: "picker" }], ["app.settings", {}]]);
  assert.equal(posto.slot.trigger.click, null, "the machine icon only shows its card");
  assert.ok(!ids(a).some((i) => /agent/.test(i)), "no agents count");
  // Another machine's pane, an update ready, the sidebar's rail.
  b.riquadri = [{ pane: "vps/p2", cwd: "/srv", branch: null }];
  b.fuoco = { pane: "vps/p2", terminal: "vps/t2" };
  b.pronto = "1.2.3";
  b.sidebar = 44;
  a = await disegna(v, cx);
  const [posto2, comandi2] = el(a).figli.map(el);
  assert.equal(posto2.slot.trigger.figli.map(el)[0].arg, "mods/workspace-chrome/server.svg");
  assert.deepEqual(testi(posto2.slot.content), ["Macchina", "vps", "Percorso", "/srv", "Ramo", "—"]);
  assert.equal(chiamata(posto2.slot.trigger, "size")[0], 20, "smaller on the rail");
  assert.equal(comandi2.slot.trigger.figli.length, 2, "the update dot");
});
