// agenti: the Agents list of the brudr-verticale-2 layout.
//
// A copy of Herdr's `agents` mod (defaults/mods/agents, not changed: the app replaces its
// shipped mods on start), with these changes:
// - firstmate's workers sit under their first mate, drawn as Herdr draws sub-agents (the tree
//   lines, the fold): tipi.js says which terminal is whose, from signs that exist today;
// - each row shows only an icon and a name (12 December 2026): the icon says the agent's family
//   (Claude, Codex, Pi, Antigravity: generic shapes), its color the session's kind (meta red, first
//   mate violet, worker orange, a plain session grey: tipi.js COLORI); the terminal's code, the
//   machine, since when and the state are in the tooltip; a dot at the row's right says the state at a
//   glance (pallino: waiting for you, finished, working; on the rail in the icon's corner);
// - right-click on a row: the agent's menu (a popup of this mod, props.menuAgente): go to its
//   terminal, rename, copy its last lines, open its folder, pin, close the session (asks first);
// - the kinds' colors go to the spazi mod (shared agenti.colori), which colors the tabs the same;
// - a third way to list them, Grouped by machine, beside Priority and Grouped by space.
// The kind needs a few environment variables of each agent's process (tipi.js CHIAVI): they
// are read once per process with `grep -z` on /proc/<pid>/environ, only those keys.
// A worker's kind comes from its task's record in its first mate's home (tipi.js), read once.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, layout, exec, hc, home, settings, readTextFile, notify, window } from "herdr";
import { classifica, coloreTipo, codiceDi, macchinaDi, cartellaDi, leggiAmbiente, leggiMeta, MOTIVO, etichettaTipo, iconaFamiglia, nomeFamiglia, ultimeRighe } from "./tipi.js";

const RILEGGI_MS = 30000; // a record not found yet is read again after this
const RIGHE = 60; // "Copy the last lines": how many

const SORT = "agenti.sort"; // not the shipped mod's key: brudr-verticale keeps its own choice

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

// The rail's toggle is at the top of the sidebar now, in the spazi mod.

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
const kidStatus = (k, listed) => {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
  { id: "machine", label: "Grouped by machine", icon: "server" },
];
const sortOf = () => SORTS.find((s) => s.id === shared(SORT)) ?? SORTS[0];
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

export default class Agents extends View {
  init(_props, cx) {
    if (props()?.sortMenu || props()?.menuAgente) return;
    this.folded = new Set();
    // Each agent's last state and when it changed (ms), kept across restarts.
    this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}");
    this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]");
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    // The environment keys of each agent's process (tipi.js), by address: { pid, env }; env null
    // while being read or when it can't be (no /proc, another machine unreachable).
    this.ambienti = new Map();
    // Each worker's task record (tipi.js), by address: { path, meta, at }; meta null while being
    // read or when it couldn't be (read again after RILEGGI_MS).
    this.mete = new Map();
    this.host = null; // this computer's name, for its sessions' machine
    cx.spawn(async (cx) => {
      const r = await exec("uname", ["-n"], { timeout: 5000 }).catch(() => null);
      const nome = r?.code === 0 ? r.stdout.trim() : "";
      if (nome) {
        this.host = nome.split(".")[0];
        cx.notify();
      }
    });
    cx.timer.every(30000, (cx) => cx.notify());
  }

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

  // This copy's own kinds and nesting (tipi.js), once per render.
  classifica(all) {
    const schede = new Map(spaces().flatMap((s) => s.tabs).map((tab) => [tab.id, tab.name]));
    const env = new Map([...this.ambienti].map(([a, x]) => [a, x.env]));
    const mete = new Map([...this.mete].map(([a, x]) => [a, x.meta]));
    this.info = classifica(all, env, schede, home(), mete);
    this.scuro = settings()?.dark !== false;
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

  // The color of a session's kind, or the normal one (a plain session: grey).
  colore(t, address, normale) {
    return coloreTipo(t, this.info?.tipi.get(address), this.scuro) ?? normale;
  }

  // Every kind's color, for the tabs in the spazi mod (shared agenti.colori); set only on a change.
  pubblicaColori(t) {
    const valore = Object.fromEntries([...(this.info?.tipi ?? new Map())].map(([a, tipo]) => [a, coloreTipo(t, tipo, this.scuro)]).filter(([, c]) => c));
    const testo = JSON.stringify(valore);
    if (testo === this.colori) return;
    this.colori = testo;
    setShared("agenti.colori", valore);
  }

  // Its machine: another machine by name, this one by its host name.
  macchina(address) {
    return macchinaDi({ address }) ?? this.host ?? "This computer";
  }

  // The row's icon: the family's shape in the kind's color.
  icona(t, program, address, size) {
    return svg(iconaFamiglia(program)).size(size).flex_none().text_color(this.colore(t, address, t.dim));
  }

  // Everything a row no longer shows: family and kind, terminal, machine, since when, state.
  suggerimento(nome, program, address, status, quando, now) {
    const stato = { working: "al lavoro", blocked: "ti aspetta", done: "finito", idle: "fermo" }[status] ?? status ?? "";
    return [
      nome,
      `${nomeFamiglia(program)} · ${etichettaTipo(this.info?.tipi.get(address))} · terminale ${codiceDi({ address })}`,
      [this.macchina(address), stato, quando ? `da ${duration(now - quando)}` : ""].filter(Boolean).join(" · "),
    ].join("\n");
  }

  // Right-click on a row: this mod's menu for that agent.
  menu(a) {
    openOverlay({ mod: "agenti", kind: "popup", width: 250, height: 250, props: { menuAgente: { address: a.address, pane: a.pane ?? null, tab: a.tab ?? null } } });
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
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

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  rank(a) {
    return RANK[a.status] ?? 0;
  }

  sortMenu(t) {
    const on = sortOf().id;
    return v_flex()
      .w_full()
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("Sort agents"))
      .children(SORTS.map((s) => h_flex()
        .id(`sort-${s.id}`)
        .h(31)
        .px(8)
        .gap(9)
        .rounded(7)
        .items_center()
        .text_color(t.foreground)
        .hover((el) => el.bg(t.hover))
        .on_click(() => {
          setShared(SORT, s.id);
          closeOverlay(props().overlay);
        })
        .child(svg(`mods/workspace-chrome/${s.icon}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(s.label))
        .when(s.id === on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.foreground)))));
  }

  // The agent's menu (props.menuAgente: { address, pane?, tab? }), opened by a right-click on its
  // row here or on its tab in Spaces. "Move to another tab" waits for a command of the app.
  menuAgente(t) {
    const { overlay, menuAgente: m } = props();
    const address = m.address;
    const rec = terminals().find((x) => x.address === address) ?? null;
    const agente = agents().find((x) => x.address === address) ?? null;
    const pane = m.pane ?? agente?.pane ?? null, tab = m.tab ?? agente?.tab ?? null;
    const remota = macchinaDi({ address });
    const cartella = cartellaDi(rec);
    const pinned = Boolean(agente?.pinned ?? rec?.labels?.["herdr.pinned"]);
    const chiudi = () => closeOverlay(overlay);
    const voce = (id, testo, azione, { attiva = true, colore = t.foreground } = {}) => h_flex().id(id).h(28).px(8).gap(8).items_center().rounded(6)
      .text_color(attiva ? colore : t.dim)
      .when(attiva, (el) => el.cursor_pointer().hover((x) => x.bg(t.hover)).on_click(azione))
      .child(div().flex_1().min_w(0).truncate().child(testo));
    const titolo = [rec?.program ? nomeFamiglia(rec.program) : null, `terminale ${codiceDi({ address })}`, remota].filter(Boolean).join(" · ");
    return v_flex().id("menu-agente").w_full().p(5).bg(t.popover).text_size(12.8)
      .child(div().px(8).pt(2).pb(4).text_size(11).text_color(t.dim).truncate().child(titolo))
      .child(voce("agente-vai", "Vai al terminale", () => { chiudi(); run("pane.focus", pane ? { pane } : { terminal: address }); }))
      .child(voce("agente-rinomina", "Rinomina", () => { chiudi(); run("tab.rename", { id: tab }); }, { attiva: Boolean(tab) }))
      .child(voce("agente-copia", "Copia le ultime righe", (_e, cx) => {
        // The popup stays open until the text is copied: closing it would stop this task.
        cx.spawn(async (cx) => {
          const r = await hc(["read", address, "--lines", String(RIGHE)]).catch((e) => ({ code: 1, stderr: String(e) }));
          if (r?.code === 0) {
            const testo = ultimeRighe(r.stdout, RIGHE);
            cx.write_to_clipboard(testo);
            notify({ title: "Agents", body: `Copiate ${testo ? testo.split("\n").length : 0} righe di ${codiceDi({ address })}`, level: "success", timeout: 3000 });
          } else notify({ title: "Agents", body: `Righe non lette: ${(r?.stderr || "hc read failed").trim().slice(0, 160)}`, level: "error" });
          chiudi();
        });
      }))
      // A folder here opens in the system's file manager; another machine's folder isn't on this screen.
      .child(voce("agente-cartella", "Apri la cartella", () => {
        chiudi();
        exec(window()?.platform === "macos" ? "open" : "xdg-open", [cartella]).catch(() => null);
      }, { attiva: Boolean(cartella) && !remota }))
      .child(voce("agente-fissa", pinned ? "Togli da in cima" : "Fissa in cima", () => { chiudi(); run("terminal.pin", { terminal: address, pinned: !pinned }); }))
      .child(div().h(1).mx(4).my(4).bg(t.border))
      .child(voce("agente-chiudi", "Chiudi la sessione…", () => {
        chiudi();
        openOverlay({ mod: "confirm", kind: "dialog", width: 380, height: 170, props: {
          title: "Chiudere la sessione?",
          detail: `Il terminale ${address} finisce, con l'agente che ci gira. Non si annulla.`,
          command: { name: "terminal.kill", args: { terminal: address } },
        } });
      }, { colore: t.blocked }));
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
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

  subRow(t, s, shown, compact) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const on = k.address === shown;
    const dot = this.pallino(t, st, k.address);
    const nome = this.info?.nomi.get(k.address) || k.name || k.template || k.program?.name || k.address;
    return h_flex()
      .id(`sub-${k.address}`)
      .pl(39)
      .pr(8)
      .rounded(8)
      .h(26)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .tooltip(this.suggerimento(nome, k.program, k.address, st, this.changed[k.address]?.at, Date.now()))
      .on_click(() => (this.listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .on_mouse_down("right", () => this.menu({ address: k.address }))
      .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", el => el.border_b(1.5).rounded_bl(6))))
      .child(div().mr(8).child(this.icona(t, k.program, k.address, 14)))
      .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(nome))
      .when(Boolean(dot), (el) => el.child(dot));
  }

  // The state at a glance (M86-S31, 13 December 2026): a dot at the right of the row, or in the
  // corner of the icon on the rail. Waiting for you: the blocked color; finished: the done color;
  // working: Herdr's spinner (mods have no pulse, and a timer would redraw the whole list);
  // idle: nothing. Since when is in the tooltip. `id`: the agent's address.
  pallino(t, status, id, rail = false) {
    const s = status === "error" ? "blocked" : status;
    if (s === "working") {
      const spin = svg("mods/workspace-chrome/spinner.svg").id(`stato-${id}`).size(rail ? 9 : 11).flex_none().text_color(t.working).spin(900);
      return rail ? div().absolute().right(-4).top(-3).rounded_full().bg(t.chrome).child(spin) : spin;
    }
    if (s !== "blocked" && s !== "done") return null;
    const dot = div().id(`stato-${id}`).flex_none().rounded_full().bg(t[s] ?? t.dim);
    return rail ? dot.absolute().right(-3).top(-2).size(7).border_1().border_color(t.chrome) : dot.size(7).mx(2);
  }

  // compact: a ! for blocked where a header already says "Needs you".
  status(t, a, compact = false) {
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    // Idle: a ring; done: a dot.
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? color : t.dim + "00");
  }

  render(cx) {
    const t = theme();
    if (props()?.sortMenu) return this.sortMenu(t);
    if (props()?.menuAgente) return this.menuAgente(t);
    const collapsed = narrow();
    const sort = sortOf();
    let list = agents();
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    this.leggiAmbienti(cx, all);
    this.classifica(all);
    this.pubblicaColori(t);
    this.leggiMete(cx);
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    this.track(list, now);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const byPriority = sort.id === "priority";
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => RANK[kidStatus(s.t, this.listed)] ?? 0))]));
    const rankOf = (a) => urgency.get(a.address);
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    // By machine: this computer first, then the others by name; the order within each stays.
    const byMachine = sort.id === "machine";
    if (byMachine) list = [...list].sort((x, y) => (macchinaDi(x) ?? "").localeCompare(macchinaDi(y) ?? ""));
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);
    list = [...pinned, ...rest];
    setAgentOrder(list.map((a) => a.address));

    const withKids = (a, i) => {
      const subs = collapsed ? [] : this.tree(all, a.address);
      const r = row(a, i, subs);
      if (this.folded.has(a.address)) return [r];
      return [r, ...subs.map((s) => this.subRow(t, s, shown, byPriority))];
    };

    // A row reads "space \u00b7 detail": the detail is a tab someone named or the
    // agent's own title, never an automatic tab number unless two rows would
    // otherwise read the same.
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const leads = leadPanes(panes());
    const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    const labels = new Map(list.map(a => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }

    // A row: the icon (the family's shape in the kind's color) and the name, nothing else; the rest
    // is in the tooltip. A click on the icon of a first mate folds its workers.
    const row = (a, i, subs = []) => {
      const more = detail.get(a.address);
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      // Under a space header the space goes without saying; an automatic tab number says nothing.
      // Without a space header above (priority, machine, pinned) the row names its space.
      // The row shows the session's name only; the space, when no space header says it, is in the tooltip.
      const full = byPriority || byMachine || a.pinned;
      const name = more ?? (/^\d+$/.test(label(a)) ? a.program?.name || label(a) : label(a));
      const where = full && a.space_name ? `${a.space_name} \u00b7 ${name}` : name;
      const folded = this.folded.has(a.address);
      const tip = this.suggerimento(where, a.program, a.address, a.status, when, now)
        + (subs.length ? `\n${folded ? "Clic sull'icona: mostra" : "Clic sull'icona: nascondi"} ${subs.length} worker` : "");
      const pic = div().id(`agent-fold-${a.address}`).flex_none()
        .when(subs.length > 0, el => el.on_click((_e, cx) => {
          cx.stop_propagation();
          folded ? this.folded.delete(a.address) : this.folded.add(a.address);
          cx.notify();
        }))
        .child(this.icona(t, a.program, a.address, collapsed ? 16 : 15));
      const dot = this.pallino(t, a.status, a.address, collapsed);
      if (collapsed) {
        return h_flex()
          .id(`ag-${a.address}`)
          .h(26)
          .flex_none()
          .justify_center()
          .items_center()
          .rounded(6)
          .when(a.focused, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .tooltip(tip)
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .on_mouse_down("right", () => this.menu(a))
          .child(div().relative().flex_none().child(pic).when(Boolean(dot), (el) => el.child(dot)));
      }
      return h_flex()
        .id(`ag-${a.address}`)
        .px(8)
        .h(28)
        .flex_none()
        .rounded(8)
        .items_center()
        .gap(9)
        .when(a.focused, (el) => el.bg(t.selected))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .tooltip(tip)
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .on_mouse_down("right", () => this.menu(a))
        .child(pic)
        .child(div().flex_1().min_w(0).truncate().text_color(idle ? t.muted : t.foreground).child(name))
        .when(Boolean(dot), (el) => el.child(dot));
    };

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    for (const a of rest) {
      const r = rankOf(a) || RANK.idle;
      const id = byPriority ? `sec-${r}` : byMachine ? `mc-${macchinaDi(a) ?? ""}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: byPriority ? SECTION[r] : byMachine ? this.macchina(a.address) : a.space_name || "", status: byPriority ? SECTION_STATUS[r] : null, members: [a] });
    }

    // A group's header; it folds the group. Folded, it says how many and the most urgent state.
    const header = (g) => {
      const open = !this.folded.has(g.id);
      const top = g.members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
      return h_flex()
        .id(g.id)
        .px(8)
        .pt(8)
        .h(30)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
        .when(byPriority || !open, (el) => el.child(div().text_color(t.dim).child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(!byPriority && top && top !== "idle", (el) => el.child(this.status(t, { status: top }, true)))
          .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };
    const rows = collapsed
      ? list.flatMap(withKids)
      : groups.flatMap((g) => [header(g), ...(this.folded.has(g.id) ? [] : g.members.flatMap(withKids))]);

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .when(!collapsed, (el) =>
        el.child(
          h_flex()
            .px(16)
            .h(41)
            .pt(14)
            .pb(5)
            .flex_none()
            .items_center()
            .justify_between()
            .child(div().text_size(11.5).font_medium().text_color(t.dim).child("Agents"))
            .child(
              div()
                .id("ag-sort")
                .text_size(11)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(() => openOverlay({ mod: "agenti", kind: "popup", width: 210, height: 172, props: { sortMenu: true } }))
                .tooltip(`Sort agents: ${sort.label}`)
                .child(svg(`mods/workspace-chrome/${sort.icon}.svg`).size(14)),
            ),
        ),
      )
      .when(list.length === 0 && !collapsed, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(v_flex().id("ag-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scrollbar().mode("always").children(rows));
  }
}
