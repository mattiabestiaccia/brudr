// test_spazi.mjs: the spazi mod (Spaces of brudr-verticale-2) against a fake brudr.
//
// Usage: node --test personal/pannelli/test_spazi.mjs
//
// macchine.js is a plain module; the mod runs with fake gpui-kit, gpui-base and herdr modules
// (in a temporary folder), whose elements record every call. No Herdr, no core: exec, hc and
// readTextFile answer from the scenario.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MACCHINE, riconosci, aspetto, distroDi } from "./mods/spazi/macchine.js";

const QUI = path.dirname(fileURLToPath(import.meta.url));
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
const NOMI = ["spaces", "machines", "panes", "run", "openOverlay", "exec", "hc", "theme", "shared", "setShared", "watchFolder",
  "window", "layout", "readTextFile"];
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
const nome = (testa, testo) => figli(testa).find((f) => f.tipo === "div" && f.figli.includes(testo));

const OMARCHY = 'NAME="Omarchy"\nID=omarchy\nID_LIKE=arch\n';
class Finto {
  constructor(d) {
    Object.assign(this, { piattaforma: "linux", locale: OMARCHY, remote: {}, collegate: [], esecuzioni: [], letture: [], sidebar: 268 }, d);
  }
  spaces() {
    return [{ id: "s1", name: "casa", active: true, machine: null, tabs: [] },
      ...this.collegate.map((m, i) => ({ id: `${m}/s${i}`, name: `su ${m}`, active: false, machine: m, tabs: [] }))];
  }
  machines() { return this.collegate.map((name) => ({ name, layout: "ready" })); }
  panes() { return []; }
  run() { return null; }
  openOverlay() { return "ov"; }
  async hc(args) {
    if (args.join(" ") !== "machine ls --json") return { code: 1, stdout: "", stderr: "" };
    const machines = [...this.collegate.map((name) => ({ name, state: "connected", target: name })), ...(this.via ?? [])];
    return { code: 0, stdout: JSON.stringify({ machines }), stderr: "" };
  }
  async exec(cmd, args, opts = {}) {
    this.esecuzioni.push([cmd, args, opts.on ?? null]);
    if (cmd === "uname" && args[0] === "-s") {
      const r = this.remote[opts.on];
      if (!r) throw new Error("unreachable");
      return { code: 0, stdout: `${r.kernel}\n`, stderr: "" };
    }
    return { code: 128, stdout: "", stderr: "fatal: not a git repository" };
  }
  async readTextFile(p, opts = {}) {
    this.letture.push([p, opts.on ?? null]);
    if (p !== "/etc/os-release") return null;
    return opts.on ? this.remote[opts.on]?.osRelease ?? null : this.locale;
  }
  theme() { return new Proxy({}, { get: (_t, k) => String(k) }); }
  shared() { return null; }
  setShared() { return null; }
  watchFolder() { return new Promise(() => {}); }
  window() { return { platform: this.piattaforma, active: true }; }
  layout() { return { id: "root", type: "row", children: [{ id: "sidebar", type: "column", size: { px: this.sidebar }, children: [] }] }; }
}

function contesto() {
  const attese = new Set();
  const cx = {
    attese,
    spawn(f) { const p = Promise.resolve().then(() => f(cx)); attese.add(p); p.finally(() => attese.delete(p)); },
    notify() {},
    stop_propagation() {},
    timer: { every() {}, after() {} },
  };
  return cx;
}
async function disegna(v, cx) {
  for (let i = 0; i < 20; i++) {
    await Promise.allSettled([...cx.attese]);
    if (!cx.attese.size) return v.render(cx);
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
  assert.ok(!finto.esecuzioni.some(([c, , on]) => c === "uname" && on === null), "this computer's from window().platform");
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

test("spazi differs from the shipped spaces mod only in the machine logo and color", () => {
  const spedita = fs.readFileSync(path.join(QUI, "..", "..", "defaults", "mods", "spaces", "main.js"), "utf8").split("\n");
  const copia = fs.readFileSync(path.join(SPAZI, "main.js"), "utf8").split("\n");
  const solo = (a, b) => a.filter((r) => !b.includes(r));
  const tolte = solo(spedita, copia);
  assert.deepEqual(tolte.map((r) => r.trim().slice(0, 40)), [
    'import { View, div, svg } from "gpui-kit',
    "import { spaces, machines, panes, run, o",
    "const icon = svg(`mods/workspace-chrome/",
    ".when(!collapsed, el => el.child(div().f",
  ]);
});
