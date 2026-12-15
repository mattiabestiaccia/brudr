// spazi: the Spaces list of brudr-verticale-2, a copy of the shipped `spaces` mod (which stays as
// it is). It is the sidebar's one list (the Schede section went on 12 December 2026, the Agents list
// on 14 December 2026, M86-S40..S43): machines, spaces, tabs, panes with an agent, sessions.
// - under each machine (always, with this computer's real name), Omarchy and the Mac with their
//   logo and their name in their color (macchine.js); the machine you work on (the active space's)
//   has a dot after its name, not a color of its own;
// - each space with an icon in its color (not its initial), and under it its tabs (the chevron at
//   the row's right folds them); a click on a tab shows it, the shown ones are marked;
// - a tab with one pane is one row; a tab with more panes has under it a row for each pane with an
//   agent (panes with only a shell get none);
// - an agent's row (a one-pane tab, or a pane) shows the icon of its family (Claude, Codex, Pi,
//   Antigravity: generic shapes) in its session kind's color (meta red, first mate violet, worker
//   orange, a plain session grey: tipi.js), its name, and at its right a state dot (waiting for you,
//   finished, working: Herdr's spinner; idle nothing); on the rail the dot sits in the icon's corner.
//   Family, kind, terminal, machine, state and since when are in its tooltip;
// - firstmate's workers sit under their first mate (tipi.js says whose they are), with Herdr's own
//   sub-agents (their parent), drawn with tree lines; a click on the first mate's icon folds them.
//   Their tabs are not listed again, and a space holding only such tabs is not listed;
// - a space's row shows the most urgent dot of its sessions when it is folded, and on the rail;
// - right-click on a space or a tab: its menu (a popup of this mod, props.menuSpazio): "Icona e
//   colore" opens the picker (props.selettore), then the shipped actions in one list (scelte.js
//   menuDi); on an agent's row: the agent's menu (props.menuAgente): rename,
//   copy its last lines, open its folder, pin, close the session (asks first);
// - the arrow in the header narrows the sidebar to its rail and widens it back; on the rail only
//   icons and colors, names in tooltips.
// It publishes each machine's name, logo and color (shared spazi.macchine) for the sidebar's foot,
// and the order of the agents it lists (setAgentOrder) for agent.next and agent.prev.
// The kind needs a few environment variables of each agent's process (tipi.js CHIAVI): they are read
// once per process with `grep -z` on /proc/<pid>/environ, only those keys. A worker's kind comes from
// its task's record in its first mate's home (tipi.js), read once.
//
// Workspace spaces: stable colored avatars, worktrees under their checkout,
// grouped by machine. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Click to
// switch, right-click for its menu, drag to reorder.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, machines, panes, agents, terminals, setAgentOrder, run, openOverlay, closeOverlay, props, exec, hc, home, settings, notify, theme, shared, setShared, watchFolder, window, layout, readTextFile, writeTextFile, strips, keys } from "herdr";
import { aspetto, distroDi } from "./macchine.js";
import { menuDi, pallini, tastoDi, vociStriscia, altezzaMenu, ELENCO_SCHEDE, ICONE, COLORI, percorsoIcona, iconaSpazio, coloreSpazio, aspettoScheda, conIcona, conColore, conScelta, soloPresenti, nomeScheda, CHIAVE_ICONE, CHIAVE_COLORI, CHIAVE_SCHEDE } from "./scelte.js";
import { classifica, coloreTipo, codiceDi, macchinaDi, cartellaDi, leggiAmbiente, leggiMeta, MOTIVO, etichettaTipo, iconaFamiglia, nomeFamiglia, ultimeRighe } from "./tipi.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const rowHeight = ({ tree }) => (tree ? 28 : 30);
const RAIL_CELL = 32;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

const RILEGGI_MS = 30000; // a task record not found yet is read again after this
const RIGHE = 60; // "Copia le ultime righe": how many
// The commands of the agent's menu: Mattia's own, a line each ("#": a comment).
const FILE_COMANDI = ".config/brudr/comandi-agente.txt";
const TESTA_COMANDI = "# Comandi del menu degli agenti: uno per riga. Un clic lo scrive nel prompt e preme Invio.\n/copy\n";
// The families whose prompt copies the last answer with /copy (their docs, 15 December 2026).
const CON_COPY = ["claude", "codex", "pi"];

// Urgency of a state: the dot of a folded space is its sessions' most urgent.
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const stato = (s) => (s === "error" ? "blocked" : s);
export const piuUrgente = (stati) => stati.map(stato).reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
// A sub-agent without a pane isn't in agents(): its raw word, error counting as blocked. It's never
// done: it reports to its parent, and the parent's done is the news.
const kidStatus = (k, listed) => {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

export default class Spaces extends View {
  init(_props, cx) {
    if (props()?.selettore || props()?.menuSpazio || props()?.menuAgente) return; // a popup: no list to keep
    this.host = null; // this computer's name, for its header
    this.comandi = []; // Mattia's commands for the agent's menu (FILE_COMANDI)
    readTextFile(`${home()}/${FILE_COMANDI}`).then((testo) => {
      this.comandi = String(testo ?? "").split("\n").map((r) => r.trim()).filter((r) => r && !r.startsWith("#")).slice(0, 12);
    }).catch(() => null);
    cx.spawn(async (cx) => {
      const r = await exec("uname", ["-n"], { timeout: 5000 }).catch(() => null);
      const nome = r?.code === 0 ? r.stdout.trim() : "";
      if (nome) {
        this.host = nome.split(".")[0];
        cx.notify();
      }
    });
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Set(); // local repos' git folders
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.machines = [];
    this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
    for (const state of Object.values(this.reconnecting)) state.busy = false;
    this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]"));
    // Each machine's system, by name ("" for this computer): { kernel, distro }. Kept, so a
    // machine away still shows its logo; asked again once per start (`chiesti`).
    this.sistemi = JSON.parse(localStorage.getItem("spazi.sistemi") ?? "{}");
    this.chiesti = new Set();
    // Other machines whose new space waits for their home: one click, one space.
    this.creando = new Set();
    // Spaces whose tabs are folded, kept like the machines.
    this.piegati = new Set(JSON.parse(localStorage.getItem("spazi.piegati") ?? "[]"));
    // First mates whose workers are folded (a click on the icon), for this run only.
    this.piegatiAgenti = new Set();
    // Each agent's last state and when it changed (ms), kept across restarts: "da" in the tooltip.
    this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}");
    // The environment keys of each agent's process (tipi.js), by address: { pid, env }; env null
    // while being read or when it can't be (no /proc, another machine unreachable).
    this.ambienti = new Map();
    // Each worker's task record (tipi.js), by address: { path, meta, at }; meta null while being
    // read or when it couldn't be (read again after RILEGGI_MS).
    this.mete = new Map();
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      for (const m of [null, ...this.machines.filter((k) => k.state === "connected").map((k) => k.name)]) this.conosci(m, cx);
      cx.notify();
    });
  }

  // A new space on a machine (null: this computer). On another machine, in its home, asked at the
  // click: without a folder the app's terminal starts where that machine's core started, `/` on a
  // Mac under launchd. A machine that can't say it gets no folder.
  nuovoSpazio(m, cx) {
    if (!m) return run("space.new", { machine: "" });
    if (this.creando.has(m)) return;
    this.creando.add(m);
    cx.spawn(async () => {
      try {
        const r = await exec("sh", ["-c", "cd && pwd"], { on: m, timeout: 5000 }).catch(() => null);
        const casa = r?.code === 0 && r.stdout.trim().startsWith("/") ? r.stdout.trim() : null;
        run("space.new", casa ? { machine: m, folder: casa } : { machine: m });
      } finally {
        this.creando.delete(m);
      }
    });
  }

  // Asks a machine (null: this computer) for its system, once; again later if it couldn't answer.
  conosci(m, cx) {
    const chiave = m ?? "";
    if (this.chiesti.has(chiave)) return;
    this.chiesti.add(chiave);
    cx.spawn(async (cx) => {
      try {
        const piattaforma = m ? null : window().platform;
        let kernel = piattaforma === "macos" ? "Darwin" : piattaforma === "windows" ? "Windows" : piattaforma === "linux" ? "Linux" : null;
        if (!kernel) {
          const r = await exec("uname", ["-s"], { on: m, timeout: 5000 });
          if (r.code !== 0 || !r.stdout.trim()) throw new Error(r.stderr);
          kernel = r.stdout.trim();
        }
        const distro = kernel === "Linux" ? distroDi(await readTextFile("/etc/os-release", { on: m })) : null;
        const prima = JSON.stringify(this.sistemi[chiave] ?? null);
        this.sistemi[chiave] = { kernel, distro };
        if (JSON.stringify(this.sistemi[chiave]) !== prima) {
          localStorage.setItem("spazi.sistemi", JSON.stringify(this.sistemi));
          cx.notify();
        }
      } catch {
        this.chiesti.delete(chiave); // away or not answering: asked again at the next look
      }
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        await Promise.all(keys.map((key) => this.check(key, cx)));
      }
      const used = new Set(Object.values(this.git).filter(Boolean).map((g) => JSON.parse(g.repo)).filter(([on]) => !on).map(([, repo]) => repo));
      for (const repo of this.watching) if (!used.has(repo)) this.watching.delete(repo);
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await Promise.all([
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      ]);
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) this.unsure.add(key);
        this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await Promise.all([
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      ]);
      const name = repo.endsWith("/.git") ? base(repo.slice(0, -5)) : base(repo).replace(/\.git$/, "");
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    this.watching.add(repo);
    cx.spawn(async (cx) => {
      try {
        while (this.watching.has(repo)) {
          await watchFolder(repo);
          const mine = JSON.stringify([null, repo]);
          if (this.watching.has(repo)) this.refreshGit(Object.keys(this.git).filter((k) => this.git[k]?.repo === mine), cx);
        }
      } catch { this.watching.delete(repo); }
    });
  }

  // Right-click on a space: its menu (props.menuSpazio), the picker of icon and color first, then
  // the shipped actions, all in one list (Mattia, 13 December 2026).
  menu(w) {
    const g = this.git?.[where(w, panes())];
    const git = g ? (g.linked ? "linked" : "main") : null;
    this.apriMenu({ tipo: "spazio", id: w.id, nome: w.name, git, cartella: place(w, panes()) || null, remota: Boolean(w.machine) });
  }

  // Right-click on a tab without an agent's row of its own: the tab's menu.
  menuScheda(w, c, a) {
    this.apriMenu({ tipo: "scheda", id: c.id, space: w.id, nome: a.nome });
  }

  // Right-click on an agent's row: the agent's menu (props.menuAgente: { address, pane, tab }).
  apriMenuAgente(m) {
    const comandi = this.comandi ?? [];
    openOverlay({ mod: "spazi", kind: "popup", width: 236, height: altezzaMenu(this.menuDiAgente(m), 2 + comandi.length),
      props: { menuAgente: { address: m.address, pane: m.pane ?? null, tab: m.tab ?? null, ...(comandi.length ? { comandi } : {}) } } });
  }

  // The agent's menu as menuDi gives a tab's: the plain actions as icons, the strips as dots.
  menuDiAgente(m) {
    const address = m.address;
    const rec = terminals().find((x) => x.address === address) ?? null;
    const tab = m.tab ?? agents().find((x) => x.address === address)?.tab ?? null;
    const cartella = cartellaDi(rec), remota = macchinaDi({ address });
    const W = "mods/workspace-chrome/", QUI = "mods/spazi/icone/";
    const nascosta = !tab || !vociStriscia(tab, strips()).some((v) => v[0] === "nascondi");
    return {
      icone: [
        { id: "rinomina", testo: "Rinomina", comando: "tab.rename", args: { id: tab }, icona: `${W}square-pen.svg`, attiva: Boolean(tab) },
        { id: "copia-percorso", testo: "Copia il percorso", comando: "copia", args: { testo: cartella }, icona: `${W}files.svg`, attiva: Boolean(cartella) },
        // A folder here opens in the system's file manager; another machine's folder isn't on this screen.
        { id: "cartella", testo: "Apri la cartella", comando: "apri", args: { cartella }, icona: `${W}folder.svg`, attiva: Boolean(cartella) && !remota },
        ...(nascosta ? [] : [{ id: "nascondi", testo: "Nascondi dalla striscia", comando: "strip.hide", args: { tab }, icona: `${QUI}occhio-no.svg` }]),
        { id: "chiudi", testo: "Chiudi la sessione…", comando: "chiudi-sessione", args: {}, icona: `${W}x.svg`, rossa: true },
      ],
      strisce: tab ? pallini(tab, strips()) : [], voci: [],
    };
  }

  // The plain actions of a menu: bare icons two per row, name and key on hover (`fai(v)`: the click).
  griglia(t, icone, fai, prefisso) {
    const elenco = keys(), piattaforma = window()?.platform;
    const cella = (v) => div().id(`${prefisso}${v.id}`).h(32).flex_1().flex().items_center().justify_center().rounded(6).bg(t.raised)
      .tooltip([v.testo, tastoDi(elenco, v.comando, piattaforma)].filter(Boolean).join("  ·  "))
      .when(v.attiva !== false, (el) => el.cursor_pointer().hover((x) => x.bg(t.hover)).on_click(fai(v)))
      .when(v.attiva === false, (el) => el.opacity(0.35))
      .child(svg(v.icona).size(15).flex_none().text_color(v.rossa ? (t.ansi1 ?? t.foreground) : t.foreground));
    const righe = [];
    for (let i = 0; i < icone.length; i += 2) righe.push(h_flex().h(32).gap(4).children(icone.slice(i, i + 2).map(cella)));
    return v_flex().gap(4).px(3).children(righe);
  }

  // The strips of a menu: a dot of its color for each other strip, a "+" for a new one.
  puntini(t, strisce, fai, prefisso) {
    return h_flex().id(`${prefisso}strisce`).h(30).px(8).gap(8).items_center()
      .child(div().flex_none().text_size(11).text_color(t.dim).child("Sposta in"))
      .children(strisce.map((s) => (s.colore
        ? div().id(`${prefisso}${s.id}`).size(14).flex_none().rounded(7).bg(s.colore)
        : div().id(`${prefisso}${s.id}`).size(18).flex_none().flex().items_center().justify_center().rounded(5).bg(t.raised)
          .child(svg("mods/workspace-chrome/plus.svg").size(11).flex_none().text_color(t.foreground)))
        .cursor_pointer().tooltip(s.testo).on_click(fai(s))));
  }

  // ---- the sessions: kinds, workers, states (once per render)

  // Reads the environment keys of every agent process not read yet (a new process: its pid
  // changed). Only the keys in tipi.js CHIAVI come out of grep.
  leggiAmbienti(cx, all) {
    for (const t of all) {
      const pid = t?.foreground?.pid;
      if (t?.state === "finished" || !Number.isInteger(pid) || t.program?.agent === false) continue;
      if (this.ambienti.get(t.address)?.pid === pid) continue;
      this.ambienti.set(t.address, { pid, env: null });
      const on = macchinaDi(t);
      cx.spawn(async (cx) => {
        const r = await exec("grep", ["-a", "-z", "-E", MOTIVO, `/proc/${pid}/environ`], { timeout: 5000, ...(on ? { on } : {}) }).catch(() => null);
        if (this.ambienti.get(t.address)?.pid !== pid) return;
        // 1: none of the keys (a plain session); 2 or no answer: unknown.
        const env = r && (r.code === 0 || r.code === 1) ? leggiAmbiente(r.stdout) : null;
        this.ambienti.set(t.address, { pid, env });
        if (env) cx.notify();
      });
    }
  }

  // Reads the task record of every nested worker not read yet, on the first mate's machine.
  leggiMete(cx) {
    const ora = Date.now();
    for (const [address, path] of this.info?.percorsi ?? []) {
      const x = this.mete.get(address);
      if (x?.path === path && (x.meta || x.leggendo || ora - x.at < RILEGGI_MS)) continue;
      this.mete.set(address, { path, meta: null, at: ora, leggendo: true });
      const on = macchinaDi({ address });
      cx.spawn(async (cx) => {
        const testo = await readTextFile(path, on ? { on } : undefined).catch(() => null);
        if (this.mete.get(address)?.path !== path) return;
        const meta = leggiMeta(testo);
        this.mete.set(address, { path, meta, at: Date.now(), leggendo: false });
        if (meta) cx.notify();
      });
    }
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a finished agent
  // turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it: Herdr's
  // (their parent) and, under a first mate, its workers (tipi.js). `seen`: no session twice.
  tree(all, addr, lead = [], seen = new Set([addr])) {
    const capo = this.info?.capo ?? new Map();
    const kids = all.filter((k) => (k.parent === addr || capo.get(k.address) === addr) && k.state === "live" && !seen.has(k.address));
    kids.forEach((k) => seen.add(k.address));
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"], seen),
      ];
    });
  }

  // Everything the list needs to know of the sessions, read once per render: agents and terminals,
  // kinds and their colors, whose workers, each agent's tree and who sits in someone else's.
  sessioni(cx, sp, ps) {
    const lista = agents();
    this.perScheda = new Map();
    for (const p of ps) (this.perScheda.get(p.tab) ?? this.perScheda.set(p.tab, []).get(p.tab)).push(p);
    const all = terminals();
    this.agentiVivi = new Map(lista.map((a) => [a.address, a]));
    this.listed = new Map(lista.map((a) => [a.address, a.status]));
    this.leggiAmbienti(cx, all);
    const schede = new Map(sp.flatMap((s) => s.tabs ?? []).map((tab) => [tab.id, tab.name]));
    const env = new Map([...this.ambienti].map(([a, x]) => [a, x.env]));
    const mete = new Map([...this.mete].map(([a, x]) => [a, x.meta]));
    this.info = classifica(all, env, schede, home(), mete);
    this.leggiMete(cx);
    this.scuro = settings()?.dark !== false;
    this.colori = Object.fromEntries([...this.info.tipi].map(([a, tipo]) => [a, coloreTipo(null, tipo, this.scuro)]).filter(([, c]) => c));
    this.now = Date.now();
    this.track(lista, this.now);
    this.alberi = new Map(lista.map((a) => [a.address, this.tree(all, a.address)]));
    // A worker (or a sub-agent with a pane) is drawn in its first mate's (its parent's) tree: no row of its own.
    this.annidati = new Set([...this.alberi.values()].flatMap((s) => s.map((x) => x.t.address)));
    this.ordine = [];
  }

  // An agent's state: agents()'s word, else the pane's.
  statoDi(address, normale = null) {
    return this.listed?.get(address) ?? normale;
  }

  // A tab's panes, and those of them that get an agent's row here (not drawn in someone's tree).
  riquadri(c, ps) {
    const miei = this.perScheda?.get(c.id) ?? ps.filter((p) => p.tab === c.id);
    const agenti = miei.filter((p) => p.terminal && (p.program?.agent || this.listed?.has(p.terminal)));
    return { miei, agenti, visibili: agenti.filter((p) => !this.annidati?.has(p.terminal)) };
  }

  // A tab whose agents all sit in someone else's tree (a worker's tab): not listed again.
  nascosta(c, ps) {
    const { agenti, visibili } = this.riquadri(c, ps);
    return agenti.length > 0 && visibili.length === 0;
  }

  // The most urgent state among a space's sessions (its tabs' agents and the trees under them).
  urgenza(w, ps) {
    const stati = (w.tabs ?? []).flatMap((c) => this.riquadri(c, ps).visibili).flatMap((p) => [
      this.statoDi(p.terminal, p.status),
      ...(this.alberi?.get(p.terminal) ?? []).map((s) => kidStatus(s.t, this.listed)),
    ]);
    return piuUrgente(stati);
  }

  // Its machine: another machine by name, this one by its host name.
  macchinaAgente(address) {
    return macchinaDi({ address }) ?? this.host ?? "This computer";
  }

  // Everything an agent's row doesn't show: family and kind, terminal, machine, since when, state.
  suggerimento(nome, program, address, status) {
    const parola = { working: "al lavoro", blocked: "ti aspetta", error: "ti aspetta", done: "finito", idle: "fermo" }[status] ?? status ?? "";
    const quando = this.changed?.[address]?.at;
    return [
      nome,
      `${nomeFamiglia(program)} · ${etichettaTipo(this.info?.tipi.get(address))} · terminale ${codiceDi({ address })}`,
      [this.macchinaAgente(address), parola, quando ? `da ${duration((this.now ?? Date.now()) - quando)}` : ""].filter(Boolean).join(" · "),
    ].join("\n");
  }

  // The state at a glance (M86-S31, 13 December 2026): a dot at the right of the row, or in the
  // corner of the icon on the rail. Waiting for you: the blocked color; finished: the done color;
  // working: Herdr's spinner (mods have no pulse, and a timer would redraw the whole list);
  // idle: nothing. `id`: the agent's address (or spazio-<space id> for a space's row).
  pallino(t, status, id, rail = false) {
    const s = stato(status);
    if (s === "working") {
      const spin = svg("mods/workspace-chrome/spinner.svg").id(`stato-${id}`).size(rail ? 9 : 11).flex_none().text_color(t.working).spin(900);
      return rail ? div().absolute().right(-4).top(-3).rounded_full().bg(t.chrome).child(spin) : spin;
    }
    if (s !== "blocked" && s !== "done") return null;
    const dot = div().id(`stato-${id}`).flex_none().rounded_full().bg(t[s] ?? t.dim);
    return rail ? dot.absolute().right(-3).top(-2).size(7).border_1().border_color(t.chrome) : dot.size(7).mx(2);
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // An agent's row, and under it (unless folded) its tree. o: { id, address, program, nome, status,
  // pl (its indent), h, vista (the shown one), click, pane, tab, marca (the shown tab's mark) }.
  // A click on a first mate's icon folds its workers.
  agente(t, o, collapsed) {
    this.ordine.push(o.address);
    const subs = this.alberi?.get(o.address) ?? [];
    const piegato = this.piegatiAgenti.has(o.address);
    const tip = this.suggerimento(o.nome, o.program, o.address, o.status)
      + (subs.length ? `\n${piegato ? "Clic sull'icona: mostra" : "Clic sull'icona: nascondi"} ${subs.length} worker` : "");
    const pic = div().id(`agent-fold-${o.address}`).flex_none()
      .when(subs.length > 0, (el) => el.on_click((_e, cx) => {
        cx.stop_propagation();
        piegato ? this.piegatiAgenti.delete(o.address) : this.piegatiAgenti.add(o.address);
        cx.notify();
      }))
      .child(svg(iconaFamiglia(o.program)).size(collapsed ? 13 : 14).flex_none().text_color(this.colori?.[o.address] ?? t.dim));
    const dot = this.pallino(t, o.status, o.address, collapsed);
    const menu = () => this.apriMenuAgente({ address: o.address, pane: o.pane, tab: o.tab });
    const riga = collapsed
      ? railCell(h_flex().id(o.id).relative().w(RAIL_CELL).h(24).rounded(6).justify_center().items_center()
        .when(o.vista, (el) => el.bg(t.raised))
        .hover((s) => s.bg(t.hover))
        .tooltip(tip)
        .on_click(o.click)
        .on_mouse_down("right", menu)
        .child(div().relative().flex_none().child(pic).when(Boolean(dot), (el) => el.child(dot)))
        .when(Boolean(o.marca), (el) => el.child(o.marca)))
      : h_flex().id(o.id).h(o.h).flex_none().pl(o.pl).pr(8).gap(8).items_center().rounded(7)
        .text_size(12.5).text_color(o.vista ? t.foreground : t.muted)
        .when(o.vista && !o.sfondo, (el) => el.bg(t.raised))
        .when(Boolean(o.sfondo), (el) => el.bg(o.sfondo))
        .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(tip)
        .on_click(o.click)
        .on_mouse_down("right", menu)
        .child(pic)
        .child(div().flex_1().min_w(0).truncate().child(o.nome))
        .when(Boolean(dot), (el) => el.child(dot))
        .when((!dot || o.sempre) && Boolean(o.marca), (el) => el.child(o.marca));
    return [riga, ...(piegato ? [] : subs.map((s) => this.subRiga(t, s, o.pl, collapsed)))];
  }

  // A session in an agent's tree: a worker, or a sub-agent of Herdr (with a pane or without one).
  subRiga(t, s, pl, collapsed) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const a = this.agentiVivi?.get(k.address) ?? null;
    if (a) this.ordine.push(k.address);
    const nome = this.info?.nomi.get(k.address) || k.name || k.template || k.program?.name || k.address;
    const tip = this.suggerimento(nome, k.program, k.address, st);
    const click = () => (a ? run("pane.focus", { terminal: k.address }) : this.peek(k.address));
    const menu = () => this.apriMenuAgente({ address: k.address, pane: a?.pane, tab: a?.tab });
    const icona = svg(iconaFamiglia(k.program)).size(collapsed ? 13 : 14).flex_none().text_color(this.colori?.[k.address] ?? t.dim);
    const dot = this.pallino(t, st, k.address, collapsed);
    if (collapsed) {
      return railCell(h_flex().id(`sub-${k.address}`).relative().w(RAIL_CELL).h(22).rounded(6).justify_center().items_center()
        .when(Boolean(a?.focused), (el) => el.bg(t.raised))
        .hover((x) => x.bg(t.hover))
        .tooltip(tip)
        .on_click(click)
        .on_mouse_down("right", menu)
        .child(div().relative().flex_none().child(icona).when(Boolean(dot), (el) => el.child(dot))));
    }
    return h_flex().id(`sub-${k.address}`).pl(pl + 5).pr(8).h(24).flex_none().items_center().rounded(7)
      .text_size(12.5)
      .when(Boolean(a?.focused), (el) => el.bg(t.raised))
      .cursor_pointer().hover((x) => x.bg(t.hover))
      .tooltip(tip)
      .on_click(click)
      .on_mouse_down("right", menu)
      .children(s.lines.map((l) => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), (el) => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", (el) => el.border_b(1.5).rounded_bl(6))))
      .child(div().mr(8).flex_none().child(icona))
      .child(div().flex_1().min_w(0).truncate().text_color(a?.focused ? t.foreground : t.muted).child(nome))
      .when(Boolean(dot), (el) => el.child(dot));
  }

  // The agent's menu (props.menuAgente: { address, pane?, tab? }), opened by a right-click on an
  // agent's row. "Move to another tab" waits for a command of the app.
  menuAgente(t) {
    const { overlay, menuAgente: m } = props();
    const address = m.address;
    const rec = terminals().find((x) => x.address === address) ?? null;
    const remota = macchinaDi({ address });
    const chiudi = () => closeOverlay(overlay);
    const menu = this.menuDiAgente(m);
    const famiglia = rec?.program ? nomeFamiglia(rec.program) : null;
    const fai = (v) => (_e, cx) => {
      if (v.comando === "copia") cx?.write_to_clipboard(v.args.testo);
      chiudi();
      if (v.comando === "apri") exec(window()?.platform === "macos" ? "open" : "xdg-open", [v.args.cartella]).catch(() => null);
      else if (v.comando === "chiudi-sessione") openOverlay({ mod: "confirm", kind: "dialog", width: 380, height: 170, props: {
        title: "Chiudere la sessione?",
        detail: `Il terminale ${address} finisce, con l'agente che ci gira. Non si annulla.`,
        command: { name: "terminal.kill", args: { terminal: address } },
      } });
      else if (v.comando !== "copia") run(v.comando, v.args);
    };
    const riga = (id, icona, testo, azione) => h_flex().id(id).h(28).px(8).gap(8).items_center().rounded(6)
      .text_color(t.foreground).cursor_pointer().hover((x) => x.bg(t.hover)).on_click(azione)
      .child(svg(icona).size(13).flex_none().text_color(t.muted))
      .child(div().flex_1().min_w(0).truncate().child(testo));
    const linea = () => div().h(1).mx(4).my(4).bg(t.border);
    // Writes a line in the agent's prompt and presses Enter (hc send).
    const scrivi = (testo) => () => {
      chiudi();
      hc(["send", address, testo]).then((r) => {
        if (r?.code !== 0) notify({ title: "Agents", body: `Comando non scritto: ${(r?.stderr || "hc send failed").trim().slice(0, 160)}`, level: "error" });
      }).catch(() => null);
    };
    const titolo = [famiglia, `terminale ${codiceDi({ address })}`, remota].filter(Boolean).join(" · ");
    return v_flex().id("menu-agente").w_full().p(5).bg(t.popover).text_size(12.5)
      .child(div().px(8).pt(2).pb(4).text_size(11).text_color(t.dim).truncate().child(titolo))
      .child(this.griglia(t, menu.icone, fai, "agente-"))
      .when(menu.strisce.length > 0, (el) => el.child(linea()).child(this.puntini(t, menu.strisce, fai, "agente-")))
      .child(linea())
      // The agent's own /copy where its family has one; elsewhere the last lines of its screen.
      .child(CON_COPY.includes((famiglia ?? "").toLowerCase())
        ? riga("agente-copia", "mods/spazi/icone/risposta.svg", "Copia l'ultima risposta", scrivi("/copy"))
        : riga("agente-copia", "mods/spazi/icone/risposta.svg", "Copia le ultime righe", (_e, cx) => {
          // The popup stays open until the text is copied: closing it would stop this task.
          cx.spawn(async (cx) => {
            const r = await hc(["read", address, "--lines", String(RIGHE)]).catch((e) => ({ code: 1, stderr: String(e) }));
            if (r?.code === 0) {
              const testo = ultimeRighe(r.stdout, RIGHE);
              if (testo) cx.write_to_clipboard(testo);
              else notify({ title: "Agents", body: "Il terminale non ha righe da copiare.", level: "warn" });
            } else notify({ title: "Agents", body: `Righe non lette: ${(r?.stderr || "hc read failed").trim().slice(0, 160)}`, level: "error" });
            chiudi();
          });
        }))
      .children((m.comandi ?? []).map((c, i) => riga(`agente-comando-${i}`, "mods/terminals-bar/command.svg", c, scrivi(c))))
      // The list is a text file of Mattia's: the row makes it, if it isn't there, and opens it.
      .child(riga("agente-comandi", "mods/workspace-chrome/plus.svg", "Aggiungi un comando…", () => {
        chiudi();
        const file = `${home()}/${FILE_COMANDI}`;
        readTextFile(file).catch(() => null)
          .then((testo) => (testo == null ? writeTextFile(file, TESTA_COMANDI, null).catch(() => null) : null))
          .then(() => exec(window()?.platform === "macos" ? "open" : "xdg-open", [file])).catch(() => null);
      }));
  }

  apriMenu(m) {
    openOverlay({ mod: "spazi", kind: "popup", width: 236, height: altezzaMenu(menuDi(m, shared(ELENCO_SCHEDE), strips())), props: { menuSpazio: m } });
  }

  // The menu popup (props.menuSpazio): the plain actions as icons, the strips, then the rows.
  menuSpazio(t) {
    const { overlay, menuSpazio: m } = props();
    const chiudi = () => closeOverlay(overlay);
    const menu = menuDi(m, shared(ELENCO_SCHEDE), strips());
    const fai = (v) => (_e, cx) => {
      const { comando, args } = v;
      if (comando === "copia") cx?.write_to_clipboard(args.testo);
      chiudi();
      // A group opens its rows under it: the popup's height is set when it opens, so it opens again.
      if (comando === "gruppo") this.apriMenu({ ...m, aperto: v.aperto ? null : v.id });
      else if (comando === "picker") {
        const { git: _git, cartella: _c, remota: _r, aperto: _a, ...s } = m;
        openOverlay({ mod: "spazi", kind: "popup", width: 236, height: 244, props: { selettore: s } });
      } else if (comando === "worktree") openOverlay({ mod: "worktree", kind: "dialog", ...(args.action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }), props: args });
      else if (comando === "scheda") {
        // The pannelli mod opens the new tab in the active space.
        run("space.select", { id: args.space });
        run(`pannelli.scheda-${args.scheda}`);
      } else if (comando === "pannello") {
        // The panels follow the active space's folder.
        run("space.select", { id: args.space });
        run(`pannelli.pannello-${args.pannello}`);
      } else if (comando === "apri") exec(window()?.platform === "macos" ? "open" : "xdg-open", [args.cartella]).catch(() => null);
      else if (comando !== "copia") run(comando, args);
    };
    const linea = (i) => div().id(`menu-linea-${i}`).h(1).mx(4).my(4).bg(t.border);
    const riga = (v) => h_flex().id(`menu-${v.id}`).h(28).pl(v.figlio ? 29 : 8).pr(8).gap(8).items_center().rounded(6)
      .text_color(v.figlio ? t.muted : t.foreground).cursor_pointer().hover((x) => x.bg(t.hover)).on_click(fai(v))
      .when(Boolean(v.icona), (el) => el.child(svg(v.icona).size(13).flex_none().text_color(t.muted)))
      .child(div().flex_1().min_w(0).truncate().child(v.testo))
      .when(Boolean(v.gruppo), (el) => el.child(svg(`mods/workspace-chrome/chevron-${v.aperto ? "down" : "right"}.svg`).size(11).flex_none().text_color(t.dim)));
    return v_flex().id("menu-spazio").w_full().p(5).bg(t.popover).text_size(12.5)
      .child(div().px(8).pt(2).pb(4).text_size(11).text_color(t.dim).truncate().child(`${m.tipo === "spazio" ? "Spazio" : "Terminale"} ${m.nome ?? ""}`.trim()))
      .child(this.griglia(t, menu.icone, fai, "menu-"))
      .when(menu.strisce.length > 0, (el) => el.child(linea("s")).child(this.puntini(t, menu.strisce, fai, "menu-")))
      .when(menu.voci.length > 0, (el) => el.child(linea("v")).children(menu.voci.map((v, i) => (v === "-" ? linea(i) : riga(v)))));
  }

  // The picker popup (props.selettore): icons and colors of a space or a tab.
  selettore(t) {
    const { overlay, selettore: s } = props();
    const chiudi = () => closeOverlay(overlay);
    const spazio = s.tipo === "spazio";
    const scegli = (cambio) => {
      if (spazio) {
        if (cambio.icona) setShared(CHIAVE_ICONE, conIcona(shared(CHIAVE_ICONE), s.id, cambio.icona));
        if (cambio.colore) {
          setShared("space.colors", { ...(shared("space.colors") ?? {}), [s.id]: cambio.colore });
          setShared(CHIAVE_COLORI, conColore(shared(CHIAVE_COLORI), s.id, cambio.colore));
        }
      } else setShared(CHIAVE_SCHEDE, conScelta(shared(CHIAVE_SCHEDE), s.id, cambio));
      chiudi();
    };
    const cella = (id, el) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(5).bg(t.raised)
      .cursor_pointer().hover((x) => x.bg(t.hover)).child(el);
    const titolo = (testo) => div().px(6).pt(4).pb(2).text_size(11).text_color(t.dim).child(testo);
    return v_flex().id("selettore").w_full().p(5).bg(t.popover).text_size(12.5)
      .child(div().px(6).pb(2).truncate().text_color(t.foreground).font_medium().child(`${spazio ? "Spazio" : "Terminale"} ${s.nome ?? ""}`.trim()))
      .child(titolo("Icona"))
      .child(h_flex().id("selettore-icone").flex_wrap().gap(4).px(4)
        .children(ICONE.map((n) => cella(`icona-${n}`, svg(percorsoIcona(n)).size(14).flex_none().text_color(t.foreground))
          .on_click(() => scegli({ icona: n })))))
      .child(titolo("Colore"))
      .child(h_flex().id("selettore-colori").flex_wrap().gap(4).px(4)
        .children(COLORI.map((c) => cella(`colore-${c}`, div().size(16).rounded(8).bg(c)).on_click(() => scegli({ colore: c })))));
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered(ps) {
    const sp = spaces();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null }));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: null });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  // Each machine's name, logo and color ("" for this computer): its header here, and the sidebar's
  // foot (pannelli, props.piede) through shared spazi.macchine.
  macchina(m) {
    const marchio = aspetto(this.sistemi[m ?? ""], m);
    return { nome: m ?? this.host ?? "This computer", logo: marchio?.logo ?? null, colore: marchio?.colore ?? null };
  }

  pubblica(nomi) {
    const valore = Object.fromEntries(nomi.map((m) => [m ?? "", this.macchina(m)]));
    const testo = JSON.stringify(valore);
    if (testo === this.pubblicato) return;
    this.pubblicato = testo;
    setShared("spazi.macchine", valore);
  }

  // The rows, under a header per machine (this computer's too, with its real name).
  grouped(t, collapsed, ps) {
    // A space holding only tabs drawn in someone's tree (a first mate's workers) is not listed.
    const rows = this.ordered(ps).filter((r) => !(r.w.tabs?.length && r.w.tabs.every((c) => this.nascosta(c, ps))));
    const draw = (r) => (collapsed ? this.compact(r, t, ps) : this.row(r, t, ps));
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    const machineNames = [null, ...remote];
    this.pubblica(machineNames);
    // The machine you work on: the active space's.
    const qui = spaces().find((s) => s.active)?.machine ?? null;
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const { nome, logo, colore } = this.macchina(m);
      const lavori = qui === m;
      const icon = logo ? image(logo).w(13).h(13).flex_none() : svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const pallino = div().size(5).rounded(3).flex_none().bg(t.foreground);
      const stato = m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : nome;
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.relative().mt(4).w(RAIL_CELL).justify_center().rounded(6)
          .tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : lavori ? `${stato} · la macchina su cui lavori` : stato))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge)))
          .when(lavori, el => el.child(div().absolute().left(3).top(3).child(pallino))))
        .when(!collapsed, el => el.child(h_flex().flex_1().min_w(0).gap(6).items_center()
            .child(div().min_w(0).truncate().when(Boolean(colore), el => el.text_color(colore)).child(nome))
            .when(lavori, el => el.child(div().id(`machine-qui-${m ?? "local"}`).flex_none().tooltip("La macchina su cui lavori").child(pallino))))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); this.nuovoSpazio(m, cx); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => this.nuovoSpazio(m, cx))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      // On the wide sidebar a box for the machine, its spaces' boxes inside.
      const scatola = (righe) => [v_flex().id(`scatola-macchina-${m ?? "local"}`).flex_none().mb(6).p(3).rounded(10).border_1().border_color(t.border).children(righe)];
      if (!collapsed && rebuilt) return scatola([head]);
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const righe = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.flatMap(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
      return collapsed ? righe : scatola(righe);
    });
  }

  // Only what's unusual, after the name: "herdr \u00b7 spike \u21912 \u21931". The repo or
  // branch goes when the name already says it (a worktree is named after its branch),
  // and master/main go: nearly every space is on one.
  gitTail(g, tree, name, t) {
    const raw = g.branch ?? "detached";
    const same = (a) => a.toLowerCase() === name.toLowerCase();
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" \u00b7 ");
    return h_flex()
      .flex_1()
      .min_w(0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).truncate().child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`\u2191${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`\u2193${g.behind}`)));
  }

  // A space's fill color: the selector's (spazi.colori), else as every space avatar reads it (space.colors).
  fill(w, t) {
    const scelto = coloreSpazio(shared(CHIAVE_COLORI), w.id);
    if (scelto) return scelto;
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    return color.startsWith("#") ? color : (MARK[color] ?? t[color]);
  }

  // The space and, under it, its tabs.
  row({ w, i, g, tree }, t, ps) {
    const on = w.active;
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    const fill = this.fill(w, t);
    const icona = iconaSpazio(shared(CHIAVE_ICONE), w.id);
    const schede = (w.tabs ?? []).filter((c) => !this.nascosta(c, ps));
    const piegato = this.piegati.has(w.id);
    const dot = piegato ? this.pallino(t, this.urgenza(w, ps), `spazio-${w.id}`) : null;
    const riga = v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight({ tree }))
      .flex_none()
      .justify_center()
      .rounded(8)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree, el => el.child(h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center()
            .child(svg(icona).size(12).flex_none().text_color("#ffffff"))))
          .child(div().flex_shrink(0).max_w(150).truncate().text_color(t.foreground).child(w.name))
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1())
          // Folded, the most urgent of its sessions' states (M86-S42).
          .when(Boolean(dot), (el) => el.child(dot))
          // The space's "+": a new terminal in it.
          .child(div().id(`spazio-nuovo-${w.id}`).flex_none().px(4).rounded(4).text_size(11).text_color(t.dim)
            .hover((x) => x.bg(t.hover).text_color(t.foreground)).tooltip("Nuovo terminale in questo spazio")
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { cx.stop_propagation(); run("tab.new", { space: w.id }); })
            .child("+"))
          .when(schede.length > 0, (el) => el.child(div().id(`spazio-piega-${w.id}`).flex_none().px(2).rounded(4)
            .text_color(t.dim).hover((x) => x.text_color(t.foreground))
            .tooltip(piegato ? "Mostra le schede" : "Nascondi le schede")
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              cx.stop_propagation();
              piegato ? this.piegati.delete(w.id) : this.piegati.add(w.id);
              localStorage.setItem("spazi.piegati", JSON.stringify([...this.piegati]));
              cx.notify();
            })
            .child(svg(`mods/workspace-chrome/chevron-${piegato ? "right" : "down"}.svg`).size(11).flex_none()))),
      );
    // A box for the space, its terminals inside (the machine's box holds it).
    return [v_flex().id(`scatola-spazio-${w.id}`).flex_none().mb(4).p(2).gap(1).rounded(9).border_1().border_color(t.border)
      .children([riga, ...(piegato ? [] : schede.flatMap((c) => this.scheda(w, c, t, ps, tree, false)))])];
  }

  // A tab under its space. With one pane, one row: an agent's (see agente) or, without an agent, the
  // icon chosen with the selector or the terminal's. With more panes, the tab's row (the chosen icon:
  // its agents have rows of their own) and under it a row for each pane with an agent (M86-S40).
  // A click shows it. The shown tab of the shown space is highlighted; every space's shown tab has a
  // mark. On the rail the same rows as icons.
  scheda(w, c, t, ps, tree, collapsed) {
    const { miei, visibili } = this.riquadri(c, ps);
    // Under a scrolling layout (strips): every tab of the shown strip is lit, a click
    // hides it from the strip or shows it again, and the mark is its strip's color.
    const st = this.striscia(c);
    const fuoco = w.active && c.active;
    const vista = st.attive ? Boolean(st.qui) : fuoco;
    const pl = tree ? 48 : 34;
    const marca = st.attive
      ? this.segnoStriscia(t, w, c, st, fuoco, collapsed)
      : c.active
        ? collapsed
          ? div().absolute().left(2).top(9).w(2).h(6).rounded(1).bg(w.active ? t.ansi2 : t.dim)
          : div().size(5).rounded(3).flex_none().bg(w.active ? t.ansi2 : t.dim)
        : null;
    const click = () => (st.qui ? run("strip.hide", { tab: c.id }) : this.mostra(w, c));
    // The row's fill is its strip's color: full on the focused tab, lighter on the others of
    // the strip on screen, faint on a tab of another strip. A hidden tab has none.
    const sfondo = st.mia ? st.mia.color + (fuoco ? "80" : st.qui ? "47" : "1f") : null;
    const scelte = shared(CHIAVE_SCHEDE);
    if (miei.length <= 1 && visibili.length === 1) {
      const p = visibili[0];
      const a = aspettoScheda(c, ps, scelte, this.colori);
      return this.agente(t, { id: `scheda-${c.id}`, address: p.terminal, program: p.program, nome: c.zoomed ? `${a.nome} Z` : a.nome,
        status: this.statoDi(p.terminal, p.status), pl, h: 26, vista, click, sfondo, pane: p.pane, tab: c.id, marca, sempre: st.attive }, collapsed);
    }
    // The tab's own look: with more panes its agents have their rows, so the selector's icon.
    const a = miei.length > 1 ? { ...aspettoScheda(c, [], scelte, null), nome: aspettoScheda(c, ps, scelte, null).nome } : aspettoScheda(c, ps, scelte, this.colori);
    const fila = collapsed
      ? railCell(h_flex().id(`scheda-${c.id}`).relative().w(RAIL_CELL).h(24).rounded(6).justify_center().items_center()
        .when(vista, (el) => el.bg(t.raised))
        .hover((s) => s.bg(t.hover))
        .tooltip(a.nome)
        .on_click(click)
        .on_mouse_down("right", () => this.menuScheda(w, c, a))
        .child(svg(a.icona).size(13).flex_none().text_color(a.colore ?? t.dim))
        .when(Boolean(marca), (el) => el.child(marca)))
      : h_flex().id(`scheda-${c.id}`).h(26).flex_none().pl(pl).pr(8).gap(8).items_center().rounded(7)
        .text_size(12.5).text_color(vista ? t.foreground : t.muted)
        .when(vista && !sfondo, (el) => el.bg(t.raised))
        .when(Boolean(sfondo), (el) => el.bg(sfondo))
        .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(a.nome)
        .on_click(click)
        .on_mouse_down("right", () => this.menuScheda(w, c, a))
        .child(svg(a.icona).size(14).flex_none().text_color(a.colore ?? t.dim))
        .child(div().flex_1().min_w(0).truncate().child(c.zoomed ? `${a.nome} Z` : a.nome))
        .when(Boolean(marca), (el) => el.child(marca));
    if (miei.length <= 1) return [fila];
    // A row for each pane with an agent; panes with only a shell get none.
    return [fila, ...visibili.flatMap((p) => this.agente(t, { id: `riquadro-${p.pane}`, address: p.terminal, program: p.program,
      nome: nomeScheda({ named: false }, p), status: this.statoDi(p.terminal, p.status), pl: pl + 14, h: 24, vista: vista && p.focused,
      click: () => run("pane.focus", { pane: p.pane }), pane: p.pane, tab: c.id }, collapsed))];
  }

  // The strips of a scrolling layout, as this tab sees them: `mia` its strip (none: hidden),
  // `qui` when that is the strip on screen. `attive` false under any other layout.
  striscia(c) {
    const tutte = this.strisce?.strips ?? [];
    const mia = tutte.find((s) => s.tabs.includes(c.id)) ?? null;
    return { attive: tutte.length > 0, mia, qui: Boolean(mia?.current) };
  }

  // A tab's mark under strips: on the wide sidebar an arrow that goes to its column (the
  // row's fill says its strip), on the rail a bar in its strip's color. A hidden tab has none.
  segnoStriscia(t, w, c, st, fuoco, collapsed) {
    if (!st.mia) return null;
    if (collapsed) return div().absolute().left(2).top(9).w(2).h(6).rounded(1).bg(st.mia.color);
    const vai = div().id(`scheda-vai-${c.id}`).size(16).flex_none().flex().items_center().justify_center().rounded(4)
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip("Vai alla colonna")
      .on_click((_e, cx) => { cx.stop_propagation(); this.mostra(w, c); })
      .child(svg("mods/workspace-chrome/chevron-right.svg").size(12).flex_none());
    return vai;
  }

  // Shows a tab: its space first when another one shows.
  mostra(w, c) {
    if (!w.active) run("space.select", { id: w.id });
    run("tab.select", { id: c.id });
  }

  // On the rail: the space's icon in its color, the most urgent state of its sessions in a corner
  // (M86-S42); under it, unless folded, its rows as icons.
  compact({ w }, t, ps) {
    const icona = iconaSpazio(shared(CHIAVE_ICONE), w.id);
    const dot = this.pallino(t, this.urgenza(w, ps), `spazio-${w.id}`, true);
    const spazio = railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .tooltip(w.name)
      .on_click(() => run("space.select", { id: w.id }))
      .on_mouse_down("right", () => this.menu(w))
      .child(div().relative().flex_none()
        .child(h_flex().size(18).flex_none().rounded(5).bg(this.fill(w, t)).items_center().justify_center()
          .child(svg(icona).size(12).flex_none().text_color("#ffffff")))
        .when(Boolean(dot), (el) => el.child(dot))));
    if (this.piegati.has(w.id)) return [spazio];
    return [spazio, ...(w.tabs ?? []).filter((c) => !this.nascosta(c, ps)).flatMap((c) => this.scheda(w, c, t, ps, null, true))];
  }

  // Choices of spaces and tabs of this computer that are gone; another machine's stay while it is away.
  pota(sp) {
    const locali = (valori) => Object.fromEntries(Object.entries(valori ?? {}).filter(([k]) => !k.includes("/")));
    const spazi = new Set(sp.map((p) => p.id)), schede = new Set(sp.flatMap((p) => (p.tabs ?? []).map((c) => c.id)));
    for (const [chiave, presenti] of [[CHIAVE_ICONE, spazi], [CHIAVE_COLORI, spazi], [CHIAVE_SCHEDE, schede]]) {
      const tutti = shared(chiave) ?? {};
      const { tolti } = soloPresenti(locali(tutti), presenti);
      if (tolti) setShared(chiave, Object.fromEntries(Object.entries(tutti).filter(([k]) => k.includes("/") || presenti.has(k))));
    }
  }

  render(cx) {
    const t = theme();
    if (props()?.selettore) return this.selettore(t);
    if (props()?.menuSpazio) return this.menuSpazio(t);
    if (props()?.menuAgente) return this.menuAgente(t);
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    this.pota(sp);
    // The pane snapshot once: every host read copies the whole list into JS.
    const ps = panes();
    this.strisce = strips();
    this.sessioni(cx, sp, ps);
    const elenco = this.grouped(t, collapsed, ps);
    // agent.next and agent.prev follow the list as drawn; set only on a change.
    const ordine = JSON.stringify(this.ordine);
    if (ordine !== this.ordinePubblicato) {
      this.ordinePubblicato = ordine;
      setAgentOrder(this.ordine);
    }
    // Only the machines' boxes, gathered at the bottom (the arrow that narrows the sidebar is
    // in the foot, mod pannelli). No header, no list of strips (the rows' colors say them), no "+" of its own:
    // each box has the "+" that adds what it holds (M121, 15 December 2026).
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : 8).pt(6).overflow_y_scrollbar().mode("always")
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .child(div().id("spazi-vuoto").flex_1().min_h(0))
        .children(elenco));
  }
}
