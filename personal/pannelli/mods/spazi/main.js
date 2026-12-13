// spazi: the Spaces list of brudr-verticale-2, a copy of the shipped `spaces` mod (which stays as
// it is). It is the sidebar's one list of places (the Schede section is gone, 12 December 2026):
// - under each machine (always, with this computer's real name), Omarchy and the Mac with their
//   logo and their name in their color (macchine.js); the machine you work on (the active space's)
//   has a dot after its name, not a color of its own;
// - each space with an icon in its color (not its initial), and under it its tabs, each with the
//   icon of its agent's family colored by the session's kind (the agenti mod publishes the colors)
//   or a terminal icon (scelte.js); a click on a tab shows it, the shown ones are marked;
// - right-click on a space or a tab without an agent: its menu (a popup of this mod,
//   props.menuSpazio): "Icona e colore" opens the picker (props.selettore), then the shipped
//   actions in one list (scelte.js vociMenu); on an agent's tab: the agent's menu of the agenti mod;
// - the arrow in the header narrows the sidebar to its rail and widens it back; on the rail only
//   icons and colors, names in tooltips.
// It publishes each machine's name, logo and color (shared spazi.macchine) for the sidebar's foot.
//
// Workspace spaces: stable colored avatars, worktrees under their checkout,
// grouped by machine. After a space's name, the repo
// its first terminal is in now, only where unusual: branch, ahead/behind. Agent state lives in the agents list, not here. Click to
// switch, right-click for its menu, drag to reorder.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, machines, panes, run, openOverlay, closeOverlay, props, exec, hc, theme, shared, setShared, watchFolder, window, layout, readTextFile } from "herdr";
import { aspetto, distroDi } from "./macchine.js";
import { vociMenu, altezzaMenu, ELENCO_SCHEDE, ICONE, COLORI, percorsoIcona, iconaSpazio, coloreSpazio, aspettoScheda, conIcona, conColore, conScelta, soloPresenti, CHIAVE_ICONE, CHIAVE_COLORI, CHIAVE_SCHEDE, CHIAVE_COLORI_TIPO } from "./scelte.js";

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

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had: the
// agenti mod's toggle, moved to the top of the sidebar.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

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

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

export default class Spaces extends View {
  init(_props, cx) {
    if (props()?.selettore || props()?.menuSpazio) return; // a popup: no list to keep
    this.host = null; // this computer's name, for its header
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

  // Right-click on a tab: an agent's tab gets the agent's menu (agenti), any other the tab's menu.
  menuScheda(w, c, a) {
    if (a.agente) {
      openOverlay({ mod: "agenti", kind: "popup", width: 250, height: 250, props: { menuAgente: { address: a.agente, tab: c.id } } });
      return;
    }
    this.apriMenu({ tipo: "scheda", id: c.id, space: w.id, nome: a.nome });
  }

  apriMenu(m) {
    openOverlay({ mod: "spazi", kind: "popup", width: 236, height: altezzaMenu(vociMenu(m, shared(ELENCO_SCHEDE))), props: { menuSpazio: m } });
  }

  // The menu popup (props.menuSpazio): a row that opens the picker, then the actions.
  menuSpazio(t) {
    const { overlay, menuSpazio: m } = props();
    const chiudi = () => closeOverlay(overlay);
    const voce = (id, testo, azione, colore = t.foreground) => h_flex().id(id).h(28).px(8).gap(8).items_center().rounded(6)
      .text_color(colore).cursor_pointer().hover((x) => x.bg(t.hover)).on_click(azione)
      .child(div().flex_1().min_w(0).truncate().child(testo));
    const picker = voce("menu-picker", "Icona e colore", () => {
      chiudi();
      const { git: _git, cartella: _c, remota: _r, ...s } = m;
      openOverlay({ mod: "spazi", kind: "popup", width: 236, height: 220, props: { selettore: s } });
    }).child(div().text_color(t.dim).child("\u203a"));
    const linea = (i) => div().id(`menu-linea-${i}`).h(1).mx(4).my(4).bg(t.border);
    const azioni = vociMenu(m, shared(ELENCO_SCHEDE)).map((v, i) => v === "-" ? linea(i) : voce(`menu-${v[0]}`, v[1], (_e, cx) => {
      const [, , comando, argomenti] = v;
      if (comando === "copia") cx?.write_to_clipboard(argomenti.testo);
      chiudi();
      if (comando === "worktree") openOverlay({ mod: "worktree", kind: "dialog", ...(argomenti.action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }), props: argomenti });
      else if (comando === "scheda") {
        // The pannelli mod opens the new tab in the active space.
        run("space.select", { id: argomenti.space });
        run(`pannelli.scheda-${argomenti.scheda}`);
      } else if (comando === "apri") exec(window()?.platform === "macos" ? "open" : "xdg-open", [argomenti.cartella]).catch(() => null);
      else if (comando !== "copia") run(comando, argomenti);
    }, v[0] === "chiudi" ? (t.ansi1 ?? t.foreground) : t.foreground));
    return v_flex().id("menu-spazio").w_full().p(5).bg(t.popover).text_size(12.5)
      .child(div().px(8).pt(2).pb(4).text_size(11).text_color(t.dim).truncate().child(`${m.tipo === "spazio" ? "Spazio" : "Terminale"} ${m.nome ?? ""}`.trim()))
      .child(picker)
      .child(div().h(1).mx(4).my(4).bg(t.border))
      .children(azioni);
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
  ordered() {
    const sp = spaces(), ps = panes();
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
  grouped(t, collapsed) {
    const rows = this.ordered();
    const ps = panes();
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
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) return [head];
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      return [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.flatMap(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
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
          .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1()),
      );
    return [riga, ...(w.tabs ?? []).map((c) => this.scheda(w, c, t, ps, tree))];
  }

  // A tab under its space: its agent's family icon in the session kind's color, or the terminal
  // icon (chosen with the selector); a click shows it. The shown tab of the shown space is
  // highlighted; every space's shown tab has a dot.
  scheda(w, c, t, ps, tree) {
    const a = aspettoScheda(c, ps, shared(CHIAVE_SCHEDE), shared(CHIAVE_COLORI_TIPO));
    const vista = w.active && c.active;
    const attende = c.status === "blocked" || c.status === "done";
    return h_flex().id(`scheda-${c.id}`).h(26).flex_none().pl(tree ? 48 : 34).pr(8).gap(8).items_center().rounded(7)
      .text_size(12.5).text_color(vista ? t.foreground : t.muted)
      .when(vista, (el) => el.bg(t.raised))
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(a.nome)
      .on_click(() => this.mostra(w, c))
      .on_mouse_down("right", () => this.menuScheda(w, c, a))
      .child(svg(a.icona).size(14).flex_none().text_color(a.colore ?? t.dim))
      .child(div().flex_1().min_w(0).truncate().child(c.zoomed ? `${a.nome} Z` : a.nome))
      .when(attende, (el) => el.child(div().size(6).rounded(3).flex_none().bg(t[c.status] ?? t.dim)))
      .when(c.active && !attende, (el) => el.child(div().size(5).rounded(3).flex_none().bg(w.active ? t.ansi2 : t.dim)));
  }

  // Shows a tab: its space first when another one shows.
  mostra(w, c) {
    if (!w.active) run("space.select", { id: w.id });
    run("tab.select", { id: c.id });
  }

  // On the rail: the space's icon in its color, its status in a corner; under it its tabs' icons.
  compact({ w, i }, t, ps) {
    const icona = iconaSpazio(shared(CHIAVE_ICONE), w.id);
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
      .child(h_flex().size(18).flex_none().rounded(5).bg(this.fill(w, t)).items_center().justify_center()
        .child(svg(icona).size(12).flex_none().text_color("#ffffff")))
      .child(div().absolute().right(1).top(-3).text_color(tone(t, w.status)).child(glyph(w.status))));
    const schede = (w.tabs ?? []).map((c) => {
      const a = aspettoScheda(c, ps, shared(CHIAVE_SCHEDE), shared(CHIAVE_COLORI_TIPO));
      const vista = w.active && c.active;
      return railCell(h_flex().id(`scheda-${c.id}`).relative().w(RAIL_CELL).h(24).rounded(6).justify_center().items_center()
        .when(vista, (el) => el.bg(t.raised))
        .hover((s) => s.bg(t.hover))
        .tooltip(a.nome)
        .on_click(() => this.mostra(w, c))
        .on_mouse_down("right", () => this.menuScheda(w, c, a))
        .child(svg(a.icona).size(13).flex_none().text_color(a.colore ?? t.dim))
        .when(c.active, (el) => el.child(div().absolute().left(2).top(9).w(2).h(6).rounded(1).bg(w.active ? t.ansi2 : t.dim))));
    });
    return [spazio, ...schede];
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

  render() {
    const t = theme();
    if (props()?.selettore) return this.selettore(t);
    if (props()?.menuSpazio) return this.menuSpazio(t);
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
    // The arrow narrows the sidebar to its rail and widens it back.
    const stringi = div().id("sidebar-stringi").size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .hover(s => s.bg(t.hover).text_color(t.foreground))
      .tooltip(collapsed ? "Allarga la barra" : "Stringi la barra")
      .on_click(toggleSidebar)
      .child(svg(`mods/workspace-chrome/chevron-${collapsed ? "right" : "left"}.svg`).size(14).flex_none());
    const nuovo = div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
      .tooltip("New space").on_click(() => run("space.new")).child(svg("mods/workspace-chrome/plus.svg").size(14).flex_none());
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(collapsed
        ? v_flex().id("spazi-testa").flex_none().py(4).gap(2).items_center().text_color(t.dim).child(stringi).child(nuovo)
        : h_flex().id("spazi-testa").h(31).pl(16).pr(6).gap(2).items_center().text_size(11.5).text_color(t.dim)
          .child(div().flex_1().child("Spaces")).child(nuovo).child(stringi))
      .child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : 8).pb(14).overflow_y_scrollbar().mode("always")
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children(this.grouped(t, collapsed)));
  }
}
