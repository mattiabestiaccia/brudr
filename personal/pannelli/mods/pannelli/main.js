// pannelli: brudr's tab bar for the brudr-pannelli layout, and the keeper of
// the side panels' terminals.
//
// The bar is a copy of Herdr's `tabs` mod (defaults/mods/tabs, not changed),
// with eight panel buttons in place of Files and Changes. Like `tabs`, it remembers
// the shown panel per space, including the native Browser and the Revisioni mod.
// With props.verticale (the layout brudr-verticale) it draws the same bar as a column
// left of the work area (see verticale below); the keeper is the same. A layout has one
// pannelli block, always shown: two would be two keepers, a hidden one none.
// With props.piede (the layout brudr-verticale-2, 12 December 2026) it draws the sidebar's foot:
// the machine's icon and the one button of the panels (see piede below), which opens their menu,
// a popup of this mod (props.menu): the eight panels, then Settings, Commands, Search, and the
// panels' column: fixed beside the work area or a dropdown over it (props.tendina is the
// dropdown's title bar), on the right or at the bottom (blocchi.js COLONNA). The menu and the keys
// reach the keeper as mod commands (piede.js comandoDi). The tabs live in Spaces (mod spazi).
// That block is in the sidebar, which ctrl-shift-b hides: a copy keeps running while hidden once
// it has shown, so the keeper only waits when the window opens with the sidebar already hidden;
// and a mod command reaches only a shown copy, so the keys work while the sidebar shows.
//
// Browser is a regular web block with no core terminal, Revisioni a mod block (mod
// revisioni, with its web view revisioni-web): neither needs the core. On Linux a web block
// is a Chromium window that brudr's helper brudr-web keeps over the block with Hyprland: the
// Browser button shows the block when `brudr-web --controlla` says Hyprland, hyprctl and
// Chromium are there, else it toggles the side-by-side window of `brudr-pannello browser`.
// The other children of
// "panel-body" are terminal blocks by name, so a new address needs no layout change. This mod:
// - creates a panel's terminal the first time the panel is shown (D5), and again
//   after a restart, with `hc run --name brudr-<tipo>`; private panels carry the
//   core label brudr.private=1 from the start, which the agents' terminal reader refuses to read;
// - re-attaches the block: a block whose name did not exist yet stays dark and
//   never retries (src/terminal.rs attach), and only visible blocks get a view
//   (src/window.rs sync), so hiding and showing the panel makes a fresh one;
// - puts back a block whose terminal ended: brudr drops it from the layout in
//   memory and the next save writes the file without it (see blocchi.js), so
//   the mod writes the block back into the layout file, which brudr applies;
//   a click on a panel whose block is gone puts it back, then shows it;
// - refuses a terminal that took a panel's name without the panel's labels;
// - lets hunk follow the space like Changes did, through a folder file that
//   brudr-pannello watches. Superfile and Neovim stay where they are (D2, D3);
// - counts a view (blocchi.js VISTE: the Nushell table spf-apri shows in
//   Superfile's place) as its panel: the panel's button, the space's memory,
//   and a click on the button shows the view again while its terminal lives.
// Programs never exit on their own: brudr-pannello restarts them in a loop.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, HoverCard } from "gpui-base";
import { spaces, panes, focused, terminals, layout, theme, run, hc, exec, home, appHome, readTextFile, writeTextFile, watchFolder, shared, notify, openOverlay, closeOverlay, window, settings, nextCommand, setShared, props, machines, keys, updates } from "herdr";
import { PANNELLI, VISTE, ORDINE, STACK, ICONE, BARRA, BINARIO, LARGA, SOGLIA, stretta, SIDEBAR, binarioLaterale, nomeDi, pannelloDi, terminale, trova, ripara,
  ICONA_PANNELLI, COLONNA, TENDINA, colonnaDi, TENDINE, soloFissa, disponi } from "./blocchi.js";
import { tastoPalette, tastoDi, dove, breve, aspettoMacchina, comandoDi, disposizioneDi } from "./piede.js";
import { schedePer, ELENCO, COMANDO, schedaDi, apriScheda } from "./schede.js";
import { candidata, testaDi, leggiViste, nuove, conVista, testoViste, CHIAVE_VALIDA, argomentiRemoti, macchineRemote, chiaveDi } from "./nuove.js";

const PANEL = "brudr.panel", PRIVATE = "brudr.private";
// Between two repairs nobody asked for: a panel whose terminal keeps ending
// must not make the mod rewrite the layout file in a loop.
const RIPRISTINO_MS = 10000;
const TENTATIVI = 3; // the layout file changed under the mod: read it again
// The purple dot of the Revisioni button (nuove.js): the reviews' list is read again every
// POLL_MS and at once when the executor writes in its folder (the mods' shared keys are
// the channel with the revisioni mod: NUOVE goes out, APERTA comes in). The other connected
// machines' reviews count too: their lists are read there, on the same POLL_MS.
const POLL_MS = 30000;
const NUOVE = "revisioni.nuove", APERTA = "revisioni.aperta";
const CARTELLA_REVISIONI = () => `${home()}/.local/state/pr-revisione`;
const FILE_VISTE = () => `${appHome()}/data/pannelli/revisioni-viste.json`;
const binPannelli = (nome) => window()?.platform === "linux" ? `${home()}/.local/bin/${nome}` : `${home()}/bin/${nome}`;

// The space's folder, or its focused pane's: never a layout block's own folder,
// so a private panel's folder never reaches the hunk folder file.
function cartella() {
  const space = spaces().find((s) => s.active);
  if (!space || space.machine) return null; // panels stay on this Mac
  const f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  return pane?.cwd || space.folder || null;
}

const record = (p) => terminals().find((t) => t.name === nomeDi(p) && t.state === "live"
  && typeof t.address === "string" && !t.address.includes("/"));

// A terminal is the panel's only with the labels the panel gave it.
function nostro(rec, p) {
  const l = rec?.labels ?? {};
  return l[PANEL] === p.tipo && (!p.privato || l[PRIVATE] === "1");
}

function errore(r) {
  const testo = (r?.stderr || r?.stdout || String(r ?? "")).trim();
  return testo.slice(0, 200) || "hc failed";
}

export default class Pannelli extends View {
  init(_props, cx) {
    // The panels' menu and the dropdown's title bar are popups of this mod: no keeper there.
    if (props()?.menu || props()?.tendina) return;
    if (props()?.piede) this.chiudiTendina();
    this.creando = new Set();
    this.errori = {};
    this.ultima = null;
    this.ripristinato = 0;
    this.riparando = false;
    this.daMostrare = null; // a clicked panel whose block is being put back
    this.visti = null; // every child seen in the stack
    this.cartellaHunk = null;
    this.seguendo = null; // the folder being written, after the writes before it
    this.scrittura = Promise.resolve();
    // The purple dot (nuove.js)
    this.viste = {}; this.teste = {}; this.revisioni = []; this.nuove = null; // null: not computed yet
    this.perMacchina = new Map(); // "" (here) or machine -> its last list
    this.aggiornando = false; this.ripeti = false; this.segnando = Promise.resolve();
    this.aperta = shared(APERTA)?.n ?? null; // what was asked before this start is not asked again
    this.guardaRevisioni(cx);
    // tabs
    this.pressed = null;
    this.scroll = ScrollHandle.new();
    this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}");
    // New terminals (schede.js): the "+" menu and the keys send "pannelli.scheda-<id>".
    // The menu (mod nuova-scheda) reads the choices from here: one list, in schede.js.
    setShared(ELENCO, schedePer(window()?.platform).map(({ id, nome, programma }) => ({ id, nome, programma })));
    cx.spawn(async (cx) => {
      for (;;) {
        let comando;
        try { comando = await nextCommand(); } catch { return; } // the app is shutting down
        const c = comandoDi(comando);
        if (c) {
          this.comando(cx, c);
          continue;
        }
        const s = schedaDi(comando, window()?.platform);
        if (!s) continue;
        const attivo = spaces().find((x) => x.active);
        try { apriScheda(s, { run, space: attivo?.id, remoto: Boolean(attivo?.machine) }); }
        catch (e) { notify({ title: "pannelli", body: `Nuova scheda ${s.nome}: ${e?.message ?? e}`, level: "error" }); }
      }
    });
  }

  // ---- the purple dot of Revisioni (nuove.js)

  // The reviews are read again every POLL_MS and when the executor writes in its folder.
  guardaRevisioni(cx) {
    this.aggiorna(cx);
    cx.timer.every(POLL_MS, (cx) => this.aggiorna(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        try { await watchFolder(CARTELLA_REVISIONI()); } catch { return; } // the timer goes on
        await this.leggi();
        cx.notify();
      }
    });
  }

  aggiorna(cx) {
    cx.spawn(async (cx) => {
      await this.leggi();
      cx.notify();
    });
  }

  // One read at a time; a change that comes meanwhile asks for one more.
  async leggi() {
    if (this.aggiornando) { this.ripeti = true; return; }
    this.aggiornando = true;
    try {
      do {
        this.ripeti = false;
        await this.leggiUna();
      } while (this.ripeti);
    } finally {
      this.aggiornando = false;
    }
  }

  // One machine's reviews (null: this one), each with its machine; null when the list was not read
  // (a machine that fails keeps its last list), undefined when pr-revisione-ai is not there.
  async elencoDi(macchina) {
    let r;
    try {
      r = macchina ? await exec("sh", argomentiRemoti("pr-revisione-ai", ["elenco", "--json", "--limit", "50"]), { on: macchina, timeout: 30000 })
        : await exec(binPannelli("pr-revisione-ai"), ["elenco", "--json", "--limit", "50"], { timeout: 30000 });
    } catch { return null; }
    if (macchina && r?.code === 127) return undefined;
    if (!r || r.code !== 0) return null; // the dot stays as it is
    let d = null;
    try { d = JSON.parse(r.stdout); } catch { d = null; }
    if (!Array.isArray(d?.revisioni)) return null;
    return d.revisioni.map((rv) => (macchina ? { ...rv, macchina } : rv));
  }

  async leggiUna() {
    const altre = macchineRemote(machines());
    for (const k of [...this.perMacchina.keys()]) if (k && !altre.includes(k)) this.perMacchina.delete(k);
    const liste = await Promise.all([this.elencoDi(null), ...altre.map((m) => this.elencoDi(m))]);
    let letta = false;
    ["", ...altre].forEach((k, i) => {
      if (liste[i] === undefined) this.perMacchina.delete(k);
      else if (liste[i]) { this.perMacchina.set(k, liste[i]); letta = true; }
    });
    if (!letta) return;
    this.viste = leggiViste(await readTextFile(FILE_VISTE()).catch(() => null)); // another window may have written
    this.revisioni = ["", ...altre].flatMap((k) => this.perMacchina.get(k) ?? []);
    // The head is read from the page only for a review seen before, when the executor
    // has generated it again: a review never seen is new whatever its head.
    for (const rv of this.revisioni) {
      const k = chiaveDi(rv);
      if (!candidata(rv) || !this.viste[k] || this.teste[k]?.generata === rv.generata) continue;
      const testo = await this.paginaDi(rv);
      this.teste[k] = { generata: rv.generata, testa: testaDi(testo) };
    }
    this.pubblica();
  }

  paginaDi(rv) {
    return (rv.macchina ? readTextFile(rv.pagina_json, { on: rv.macchina }) : readTextFile(rv.pagina_json)).catch(() => null);
  }

  // The new reviews go to the other mods (the list in revisioni draws the same dot).
  pubblica() {
    const n = nuove(this.revisioni, this.viste, this.teste);
    if (this.nuove && n.join("\n") === this.nuove.join("\n")) return;
    this.nuove = n;
    setShared(NUOVE, n);
  }

  // The panel opened this review (or the executor redid the open page for a new head): seen.
  segna(cx, nome) {
    if (!CHIAVE_VALIDA.test(nome)) return;
    this.segnando = this.segnando.then(() => this.segnaUna(nome)).catch(() => null);
    cx.spawn(async (cx) => {
      await this.segnando;
      cx.notify();
    });
  }

  async segnaUna(nome) {
    const rv = this.revisioni.find((x) => chiaveDi(x) === nome);
    const testa = testaDi(rv?.pagina_json ? await this.paginaDi(rv)
      : nome.includes(":") ? null : await readTextFile(`${CARTELLA_REVISIONI()}/${nome}/pagina.json`).catch(() => null));
    for (let i = 1; ; i++) {
      const prima = await readTextFile(FILE_VISTE()).catch(() => null);
      const viste = leggiViste(prima);
      // Same head as the last time seen: nothing to write (the executor redoes pages often).
      if (viste[nome] && (!testa || viste[nome].testa === testa)) { this.viste = viste; break; }
      const nuovo = conVista(viste, nome, testa, Math.floor(Date.now() / 1000));
      try {
        await exec("mkdir", ["-p", `${appHome()}/data/pannelli`]);
        await writeTextFile(FILE_VISTE(), testoViste(nuovo), prima); // only over the text just read
        this.viste = nuovo;
        break;
      } catch (e) {
        if (i >= TENTATIVI) throw e;
      }
    }
    if (rv) this.teste[nome] = { generata: rv.generata, testa };
    this.pubblica();
  }

  // From tabs: the side panel is remembered per space: switching shows that
  // space's choice (closed if it never had one), and opening or closing it
  // records it. A panel whose block is gone is not asked for.
  syncPanel(space, panel, body) {
    if (!space || !panel || this.tendinaAttiva()) return; // the dropdown is not remembered per space
    const presenti = (body?.children ?? []).map((c) => c.id);
    // A view counts as its panel: the space remembers the panel, not the view.
    const now = panel.hidden || !body?.active ? null : pannelloDi(body.active)?.child ?? body.active;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = presenti.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: STACK, child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  // true: created, false: already available (or no terminal needed), null: unavailable.
  async garantisci(p) {
    if (!terminale(p)) return false;
    if (this.creando.has(p.tipo)) return null;
    const presente = record(p);
    if (presente) return this.controlla(presente, p);
    this.creando.add(p.tipo);
    try {
      const nome = nomeDi(p);
      // terminals() can lag behind the core: ask it, and clear a finished record
      // of ours, which would keep the name and end the block on attach.
      const g = await hc(["get", "--json", nome]).catch(() => null);
      if (g?.code === 0) {
        let rec = null;
        try { rec = JSON.parse(g.stdout); } catch { rec = null; }
        if (rec && typeof rec.terminal === "object") rec = rec.terminal;
        if (rec?.state === "live") return this.controlla(rec, p);
        if (rec && nostro(rec, p)) await hc(["rm", nome]).catch(() => null);
      }
      const dir = cartella() || home();
      if (p.segue) await this.scriviCartella(p, dir);
      const args = ["run", "--bg", "--json", "--no-parent", "--rm", "--name", nome, "--label", `${PANEL}=${p.tipo}`];
      if (p.privato) args.push("--label", `${PRIVATE}=1`);
      const prog = window()?.platform === "linux" ? `${home()}/.local/bin/brudr-pannello` : `${home()}/bin/brudr-pannello`;
      args.push("--cwd", dir, "--", prog, p.tipo);
      if (window()?.platform === "linux") args.push(appHome());
      const r = await hc(args).catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0) {
        this.errori[p.tipo] = errore(r);
        return null;
      }
      delete this.errori[p.tipo];
      return true;
    } finally {
      this.creando.delete(p.tipo);
    }
  }

  controlla(rec, p) {
    if (nostro(rec, p)) {
      delete this.errori[p.tipo];
      return false;
    }
    // Someone else's terminal under the panel's name: never show it as the panel.
    const msg = `${nomeDi(p)} is not this panel's terminal (missing labels): not shown`;
    if (this.errori[p.tipo] !== msg) {
      this.errori[p.tipo] = msg;
      notify({ title: "pannelli", body: msg, level: "error" });
    }
    run("layout.hide", { id: "panel" });
    return null;
  }

  attivo() {
    const root = layout(), panel = trova(root, "panel"), body = trova(root, STACK);
    const p = pannelloDi(body?.active);
    return { p, visibile: Boolean(p && panel && !panel.hidden), body };
  }

  haBlocco(p) {
    return (this.attivo().body?.children ?? []).some((c) => c.id === p.child);
  }

  // A view of the panel still open (its terminal live, labels ours), or null.
  vistaAperta(p) {
    const v = VISTE.find((x) => x.di === p.child);
    if (!v || !terminale(v) || !this.haBlocco(v)) return null;
    const rec = record(v);
    return rec && nostro(rec, v) ? v : null;
  }

  // Shows the panel (or `child`, a view of it); `nuovo`: its block needs a fresh view.
  mostra(cx, p, nuovo, child = p.child) {
    run("layout.select", { stack: STACK, child });
    run("layout.show", { id: "panel" });
    if (nuovo) this.riaggancia(cx);
  }

  // A fresh view for the shown block (see the top of the file).
  riaggancia(cx) {
    run("layout.hide", { id: "panel" });
    cx.timer.after(150, () => run("layout.show", { id: "panel" }));
  }

  // One write at a time: each waits for the one asked before it, and the same folder asked again
  // while waiting joins it.
  scriviCartella(p, dir) {
    if (dir === this.seguendo) return this.scrittura;
    this.seguendo = dir;
    this.scrittura = this.scrittura.then(async () => {
      const cartelle = `${appHome()}/data/pannelli`, file = `${cartelle}/${p.tipo}.dir`;
      try {
        if (this.cartellaHunk !== dir) {
          await exec("mkdir", ["-p", cartelle]);
          const prima = await readTextFile(file);
          if (prima !== dir) await writeTextFile(file, dir, prima);
          this.cartellaHunk = dir;
        }
      } catch (e) {
        this.errori[p.tipo] = String(e).slice(0, 200);
      }
      if (this.seguendo === dir) this.seguendo = null;
    });
    return this.scrittura;
  }

  // Puts back the blocks of `mancanti` that brudr dropped (see blocchi.js):
  // writes them into the layout file, which brudr then applies. `subito`: a
  // click asked for it, so the pause between repairs does not apply.
  ripristina(cx, mancanti, subito = false) {
    if (this.riparando) return;
    const ora = Date.now();
    if (!subito && ora - this.ripristinato < RIPRISTINO_MS) return;
    const nome = shared("layout");
    if (typeof nome !== "string" || !nome) return;
    this.ripristinato = ora;
    this.riparando = true;
    cx.spawn(async (cx) => {
      try {
        for (const p of mancanti) {
          if (!terminale(p)) continue;
          // A finished record of ours would keep the name and end the new block.
          const g = await hc(["get", "--json", nomeDi(p)]).catch(() => null);
          let rec = null;
          try { rec = g?.code === 0 ? JSON.parse(g.stdout) : null; } catch { rec = null; }
          if (rec && typeof rec.terminal === "object") rec = rec.terminal;
          if (rec && rec.state !== "live" && nostro(rec, p)) await hc(["rm", nomeDi(p)]).catch(() => null);
        }
        const file = `${appHome()}/layouts/${nome}.json`;
        for (let i = 1; ; i++) {
          const testo = await readTextFile(file);
          if (typeof testo !== "string") throw new Error(`layouts/${nome}.json not found`);
          const r = ripara(testo, mancanti.map((p) => p.child));
          if (r.errore) throw new Error(r.errore);
          try {
            await writeTextFile(file, r.testo, testo); // only over the text just read
            break;
          } catch (e) {
            if (i >= TENTATIVI) throw e;
          }
        }
        for (const p of mancanti) delete this.errori[p.tipo];
      } catch (e) {
        const motivo = String(e?.message ?? e).slice(0, 160);
        for (const p of mancanti) this.errori[p.tipo] = `${p.nome}: block not put back (${motivo})`;
        if (subito) notify({ title: "pannelli", body: this.errori[mancanti[0].tipo], level: "error" });
        if (mancanti.includes(this.daMostrare)) this.daMostrare = null;
      } finally {
        this.riparando = false;
        cx.notify();
      }
    });
  }

  // The keeper's part of a render: blocks to put back, a clicked panel to show,
  // the shown panel's terminal. Returns what render needs.
  custode(cx) {
    const stato = this.attivo();
    const { p: attuale, visibile, body } = stato;
    if (body) {
      const presenti = new Set((body.children ?? []).map((c) => c.id));
      if (!this.visti) this.visti = new Set(presenti);
      for (const id of presenti) this.visti.add(id);
      // Blocks seen in this layout and now gone: their terminal ended. A view's
      // block comes back too, for the next view (spf-apri selects it).
      const mancanti = ORDINE.filter((p) => this.visti.has(p.child) && !presenti.has(p.child));
      if (mancanti.length) this.ripristina(cx, mancanti);
      const p = this.daMostrare;
      if (p && presenti.has(p.child)) {
        this.daMostrare = null;
        cx.spawn(async (cx) => {
          this.mostra(cx, p, terminale(p));
          cx.notify();
        });
      }
    }
    // render runs on every data change: work only when the shown panel, its
    // terminal or (for hunk) the folder changes.
    if (visibile && terminale(attuale)) {
      const rec = record(attuale);
      const chiave = `${attuale.child}|${rec?.address ?? "-"}|${attuale.segue ? cartella() ?? "" : ""}`;
      if (chiave !== this.ultima) {
        this.ultima = chiave;
        cx.spawn(async (cx) => {
          const creato = await this.garantisci(attuale);
          if (attuale.segue && creato === false) {
            const dir = cartella();
            if (dir) await this.scriviCartella(attuale, dir);
          }
          const ora = this.attivo();
          if (creato && ora.visibile && ora.p === attuale) this.riaggancia(cx);
          cx.notify();
        });
      }
    } else {
      this.ultima = null;
    }
    const tendina = this.tendinaAttiva() ? this.tendinaAperta() : null;
    if (tendina?.p.segue) {
      const dir = cartella();
      if (dir && dir !== (this.seguendo ?? this.cartellaHunk)) cx.spawn(async () => { await this.scriviCartella(tendina.p, dir); });
    }
    return stato;
  }

  // Linux: brudr's web block works here (brudr-web --controlla). Asked at each click: cheap,
  // and it follows an install or a Hyprland session started after brudr.
  async webLinux() {
    try {
      const r = await exec(binPannelli("brudr-web"), ["--controlla"]);
      return Boolean(r && r.code === 0);
    } catch {
      return false;
    }
  }

  // A panel button: shows the panel (its terminal first), or hides it when shown.
  premi(cx, p) {
    if (this.tendinaAttiva() && !soloFissa(p)) {
      this.premiTendina(cx, p);
      return;
    }
    cx.spawn(async (cx) => {
      if (p.child === "browser" && window()?.platform === "linux" && !(await this.webLinux())) {
        // No web block here (no Hyprland, no Chromium or no brudr-web): a side-by-side window.
        try {
          const r = await exec(binPannelli("brudr-pannello"), ["browser", p.web?.url ?? "https://www.google.com/"]);
          if (r && r.code !== 0) throw new Error(errore(r));
          delete this.errori[p.tipo];
        } catch (e) {
          this.errori[p.tipo] = `Browser: ${String(e?.message ?? e).slice(0, 160)}`;
          notify({ title: "pannelli", body: this.errori[p.tipo], level: "error" });
        }
        cx.notify();
        return;
      }
      const ora = this.attivo();
      if (ora.visibile && ora.p === p) {
        run("layout.hide", { id: "panel" });
        cx.notify();
        return;
      }
      // Created before it shows, so the block attaches to a terminal that exists.
      const creato = await this.garantisci(p);
      if (creato === null) {
        cx.notify();
        return;
      }
      if (!this.haBlocco(p)) {
        // brudr dropped the block: put it back, render shows it once it is there.
        this.daMostrare = p;
        this.ripristina(cx, [p], true);
        cx.notify();
        return;
      }
      const prima = this.attivo();
      // A view left open under another panel takes the panel's place again.
      const vista = this.vistaAperta(p);
      this.mostra(cx, p, !vista && creato && prima.visibile && prima.p === p, vista?.child);
      cx.notify();
    });
  }

  // The vertical bar to its rail, or back to the width it had (like the sidebar's toggle).
  stringi() {
    const larghezza = trova(layout(), BARRA)?.size?.px;
    if (typeof larghezza !== "number") return;
    if (!stretta(larghezza)) localStorage.setItem("larghezza", String(larghezza));
    const tornata = Number(localStorage.getItem("larghezza"));
    run("layout.resize", { id: BARRA, px: stretta(larghezza) ? (tornata >= SOGLIA ? tornata : LARGA) : BINARIO });
  }

  // ---- the panels' column of brudr-verticale-2: fixed or a dropdown, right or bottom (blocchi.js)

  colonna() {
    return colonnaDi(shared(COLONNA));
  }

  // The dropdown applies only to the sidebar's foot (brudr-verticale-2); the other layouts keep
  // their fixed column as it was.
  tendinaAttiva() {
    return Boolean(props()?.piede) && this.colonna().variante === "tendina";
  }

  // A mod command from the panels' menu or a key (piede.js comandoDi).
  comando(cx, c) {
    if (c.tipo === "pannello") {
      const p = PANNELLI.find((x) => x.child === c.child);
      if (p) this.premi(cx, p);
    } else if (c.tipo === "variante" && props()?.piede) this.cambiaVariante(cx);
    else if (c.tipo === "posizione" && props()?.piede) this.cambiaPosizione(cx);
    else if (c.tipo === "disposizione" && props()?.piede) {
      // One key through the three arrangements: each step is the side's or the variant's own change.
      const { poi } = disposizioneDi(this.colonna());
      if (this.colonna().posizione !== poi.posizione) this.cambiaPosizione(cx);
      if (this.colonna().variante !== poi.variante) this.cambiaVariante(cx);
    }
    cx.notify();
  }

  // The dropdown open now, with its panel, or null. Its window closes by itself when its terminal
  // ends: a panel without a live terminal is not open.
  tendinaAperta() {
    const d = shared(TENDINA);
    const p = d && typeof d === "object" ? PANNELLI.find((x) => x.child === d.child) : null;
    return p && record(p) ? { ...d, p } : null;
  }

  // The dropdown: a window over the work area (a layout with a title bar of this mod and the panel's
  // terminal by name), a share of the window's size for its side; it remembers where it was dropped.
  apriTendina(cx, p, creato) {
    const { posizione } = this.colonna();
    const misure = TENDINE[posizione];
    const apri = () => {
      const overlay = openOverlay({ kind: "window", key: `pannelli-tendina-${posizione}`, width: misure.width, height: misure.height,
        layout: { id: "tendina", type: "column", children: [
          { id: "tendina-testa", type: "block", size: { px: 30 }, content: { mod: "pannelli", props: { tendina: p.child } } },
          { id: "tendina-corpo", type: "block", content: { terminal: nomeDi(p) } },
        ] } });
      setShared(TENDINA, { child: p.child, overlay });
    };
    // A block attached to a name that did not exist yet stays dark: a moment for the new terminal.
    if (creato) cx.timer.after(300, () => apri());
    else apri();
  }

  chiudiTendina() {
    const d = shared(TENDINA);
    if (d?.overlay) closeOverlay(d.overlay);
    if (d) setShared(TENDINA, null);
  }

  // A panel as a dropdown: a second click closes it; another panel takes its place.
  premiTendina(cx, p) {
    cx.spawn(async (cx) => {
      if (this.tendinaAperta()?.child === p.child) {
        this.chiudiTendina();
        cx.notify();
        return;
      }
      const creato = await this.garantisci(p);
      if (creato === null) {
        cx.notify();
        return;
      }
      if (p.segue) {
        const dir = cartella();
        if (dir) await this.scriviCartella(p, dir);
      }
      this.chiudiTendina(); // one dropdown at a time
      this.apriTendina(cx, p, creato);
      cx.notify();
    });
  }

  // Fixed <-> dropdown; the panel shown goes along.
  cambiaVariante(cx) {
    const c = this.colonna();
    const variante = c.variante === "fissa" ? "tendina" : "fissa";
    setShared(COLONNA, { ...c, variante });
    if (variante === "tendina") {
      const { p, visibile } = this.attivo();
      if (visibile && p && !soloFissa(p)) {
        run("layout.hide", { id: "panel" });
        this.premiTendina(cx, p);
      }
    } else {
      const d = this.tendinaAperta();
      this.chiudiTendina();
      // A fresh view: the block was not drawn while the dropdown showed its terminal.
      if (d && this.haBlocco(d.p)) this.mostra(cx, d.p, true);
    }
  }

  // Right <-> bottom: the fixed column moves in the layout file (in both variants: Browser and
  // Revisioni stay in it); an open dropdown opens again on the other side.
  cambiaPosizione(cx) {
    const c = this.colonna();
    const posizione = c.posizione === "destra" ? "basso" : "destra";
    setShared(COLONNA, { ...c, posizione });
    this.disponiFile(cx, posizione);
    const d = this.tendinaAperta();
    if (d) {
      this.chiudiTendina();
      this.apriTendina(cx, d.p, false);
    }
  }

  // Writes the column's side into the layout file, which brudr applies (as the repairs do).
  disponiFile(cx, posizione) {
    const nome = shared("layout");
    if (typeof nome !== "string" || !nome) return;
    cx.spawn(async (cx) => {
      const file = `${appHome()}/layouts/${nome}.json`;
      try {
        for (let i = 1; ; i++) {
          const testo = await readTextFile(file);
          if (typeof testo !== "string") throw new Error(`layouts/${nome}.json not found`);
          const r = disponi(testo, posizione);
          if (r.errore) throw new Error(r.errore);
          if (!r.cambiato) break;
          try {
            await writeTextFile(file, r.testo, testo); // only over the text just read
            break;
          } catch (e) {
            if (i >= TENTATIVI) throw e;
          }
        }
      } catch (e) {
        notify({ title: "pannelli", body: `Colonna dei pannelli non spostata: ${String(e?.message ?? e).slice(0, 160)}`, level: "error" });
      }
      cx.notify();
    });
  }

  // On the first render of the foot: the layout file (rewritten by an install) on the side chosen.
  allinea(cx) {
    if (this.allineata) return;
    this.allineata = true;
    const { posizione } = this.colonna();
    const padre = trova(layout(), "work-body");
    const voluto = posizione === "basso" ? "column" : "row";
    if (padre && padre.type !== voluto) this.disponiFile(cx, posizione);
  }

  render(cx) {
    if (props()?.menu) return this.menu();
    if (props()?.tendina) return this.testaTendina();
    // The revisioni mod asks (shared) to mark a review seen: opened in the panel.
    const apertura = shared(APERTA);
    if (apertura && apertura.n != null && apertura.n !== this.aperta) {
      this.aperta = apertura.n;
      if (typeof apertura.nome === "string") this.segna(cx, apertura.nome);
    }
    const { p: attuale, visibile } = this.custode(cx);
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    // The pieces both bars draw a tab with.
    const programma = (c) => panes().find(p => p.tab === c.id && p.program?.agent)?.program ?? panes().find(p => p.tab === c.id)?.program;
    const nome = (c, program) => /^tb\d+$/.test(c.name) ? program?.name ?? "Terminal" : c.name;
    const colori = (el, c) => el.border(1).border_color(c.active ? t.border : t.chrome).bg(c.active ? t.raised : t.chrome).text_color(c.active ? t.foreground : t.muted)
      .hover(s => s.bg(t.hover));
    // Drag to reorder, double click to rename, right click for the menu.
    const eventi = (el, c, i) => el
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
      .on_mouse_up("left", () => {
        const from = this.pressed; this.pressed = null;
        if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
        else run("tab.select", { id: c.id });
      })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); });
    // A rename or status dot on this or an earlier tab can push the active one out.
    const segui = (el, i) => el.when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }));
    const icona = (program, size) => program.tint ? svg(program.icon).size(size).text_color(t.muted) : image(program.icon).size(size);
    const gira = (size) => svg("mods/workspace-chrome/spinner.svg").size(size).flex_none().text_color(t.working).spin(900);
    const attende = (c) => c.status === "blocked" || c.status === "done";
    const chiudi = (c) => div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12));
    const item = (c, i) => {
      const program = programma(c), name = nome(c, program);
      return eventi(colori(segui(h_flex().id(`tab-${c.id}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8), i), c), c, i)
        .when(Boolean(program?.icon), el => el.child(icona(program, 14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(gira(12)))
        .when(attende(c), el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(chiudi(c)));
    };
    const root = layout(), sidebar = trova(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = trova(root, "panel"), body = trova(root, STACK);
    this.syncPanel(space, panel, body);
    // The panel buttons, in place of Files and Changes; a dot marks the private ones, and a
    // purple one (the review page's «viola», ansi5) the new reviews on Revisioni.
    const salvata = shared(NUOVE), daVedere = this.nuove ?? (Array.isArray(salvata) ? salvata : []);
    const acceso = (p) => visibile && attuale === p;
    const nuoveRevisioni = (p) => p.child === "revisioni" && daVedere.length > 0;
    const pallinoRevisioni = () => div().id("pallino-revisioni").size(6).rounded(3).flex_none().bg(t.ansi5)
      .tooltip(daVedere.length === 1 ? "Una revisione nuova" : `${daVedere.length} revisioni nuove`);
    const pallinoPrivato = (p) => div().size(5).rounded(3).bg(acceso(p) ? t.foreground : t.dim);
    const colorePulsante = (el, p) => el.bg(acceso(p) ? t.selected : t.chrome).text_color(acceso(p) ? t.foreground : t.muted)
      .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
      .on_click((_e, cx) => this.premi(cx, p));
    const pulsante = (p) => colorePulsante(h_flex().id(`pannello-${p.child}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6)
      .text_size(12), p)
      .child(p.nome)
      .when(nuoveRevisioni(p), el => el.child(pallinoRevisioni()))
      .when(Boolean(p.privato), el => el.child(pallinoPrivato(p)));
    const msg = (attuale && this.errori[attuale.tipo]) || Object.values(this.errori)[0];
    const scelte = schedePer(window()?.platform);
    // init() runs before the window says its platform, and the list it published
    // was the Mac's: the menus that read it (nuova-scheda, spazi) get this one.
    const elenco = scelte.map(({ id, nome, programma }) => ({ id, nome, programma }));
    if (window()?.platform && JSON.stringify(shared(ELENCO)) !== JSON.stringify(elenco)) setShared(ELENCO, elenco);
    const nuova = () => spaces().find((x) => x.active)?.machine
      // A remote space keeps Herdr's menu: the rain and the profiles are this Mac's.
      ? openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })
      // One choice is no menu: the "+" opens it.
      : scelte.length === 1 ? run(`pannelli.${COMANDO}${scelte[0].id}`)
      : openOverlay({ mod: "nuova-scheda", kind: "popup", width: 250, height: 340 });
    const finestra = (el) => el.when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
      .child(button("maximize", w.platform === "windows" ? svg(`mods/tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
      .child(button("close-window", w.platform === "windows" ? svg("mods/tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
    if (props()?.piede) {
      this.allinea(cx);
      return this.piede({ t, msg, daVedere, larghezza: trova(root, SIDEBAR)?.size?.px });
    }
    if (props()?.verticale) {
      return this.verticale({ t, shown, active, stop, button, programma, nome, colori, eventi, segui, icona, gira, attende, chiudi,
        acceso, nuoveRevisioni, pallinoRevisioni, pallinoPrivato, colorePulsante, msg, nuova, finestra, larghezza: trova(root, BARRA)?.size?.px });
    }
    return finestra(h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => { if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next"); })
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(shown.map(item)))
      .child(button("tab-new", "+", nuova))
      .when(Boolean(msg), el => el.child(div().id("pannelli-errore").max_w(220).flex_none().text_size(11).text_color(t.blocked).truncate().child(msg)))
      .children(PANNELLI.map(pulsante)));
  }

  // The bar of brudr-verticale (props.verticale), left of the work area: window buttons and the
  // rail toggle on top, the tabs (the wheel scrolls them), "+", then the panel buttons. Under
  // SOGLIA px it is a rail: tabs and panels as icons, names in tooltips.
  verticale(d) {
    const { t, shown, active, stop, button, programma, nome, colori, eventi, segui, icona, gira, attende, chiudi,
      acceso, nuoveRevisioni, pallinoRevisioni, pallinoPrivato, colorePulsante, msg, nuova, finestra } = d;
    const binario = stretta(d.larghezza);
    // Every icon of this bar is flex_none: a flex item shrinks to its min-content, which is 0 for an
    // svg, and gpui refuses to draw an svg at a zero size ("can't render at a zero size").
    const freccia = svg(`mods/workspace-chrome/chevron-${binario ? "right" : "left"}.svg`).size(15).flex_none();
    const toggle = () => button("barra-stringi", freccia, () => this.stringi());
    const testa = binario
      ? finestra(v_flex().id("barra-testa").flex_none().py(6).gap(2).items_center().child(toggle()))
      : finestra(h_flex().id("barra-testa").h(38).flex_none().px(8).gap(2).items_center().child(toggle()).child(div().flex_1()));
    const scheda = (c, i) => {
      const program = programma(c), name = nome(c, program), mostrato = c.zoomed ? `${name} Z` : name;
      if (binario) {
        // The program's icon, or the name's first letter; the status as a corner badge.
        const segno = program?.icon ? icona(program, 16).flex_none() : div().text_size(12).font_semibold().child((name.trim()[0] ?? "?").toUpperCase());
        return eventi(colori(segui(div().id(`tab-${c.id}`).relative().size(32).flex_none().flex().items_center().justify_center().rounded(7), i), c), c, i)
          .tooltip(mostrato)
          .child(segno)
          .when(c.status === "working", el => el.child(div().absolute().top(1).right(1).child(gira(9))))
          .when(attende(c), el => el.child(div().absolute().top(3).right(3).size(6).rounded(3).bg(t[c.status])));
      }
      return eventi(colori(segui(h_flex().id(`tab-${c.id}`).h(28).flex_none().px(8).gap(7).rounded(7).items_center().text_size(12.8), i), c), c, i)
        .tooltip(mostrato)
        .when(Boolean(program?.icon), el => el.child(icona(program, 14).flex_none()))
        .child(div().flex_1().min_w(0).truncate().child(mostrato))
        .when(c.status === "working", el => el.child(gira(12)))
        .when(attende(c), el => el.child(div().size(6).rounded(3).flex_none().bg(t[c.status])))
        .when(c.active, el => el.child(chiudi(c).flex_none()));
    };
    const piu = svg("mods/workspace-chrome/plus.svg").size(14).flex_none();
    const nuovaScheda = binario
      ? button("tab-new", piu, nuova).tooltip("Nuova scheda")
      : h_flex().id("tab-new").h(28).flex_none().px(9).gap(8).rounded(7).items_center().text_size(12.8).text_color(t.dim)
        .hover(s => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", stop).on_click(nuova)
        .child(piu).child("Nuova scheda");
    const schede = v_flex().id("tab-scroll").flex_1().min_h(0).py(2).gap(2).overflow_y_scrollbar().track_scroll(this.scroll)
      .when(binario, el => el.items_center()).when(!binario, el => el.px(6))
      .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
      .children(shown.map(scheda))
      .child(nuovaScheda);
    const pulsante = (p) => {
      const segno = svg(ICONE[p.child]).size(binario ? 16 : 14).flex_none();
      if (binario) {
        return colorePulsante(div().id(`pannello-${p.child}`).relative().size(32).flex_none().flex().items_center().justify_center().rounded(6), p)
          .tooltip(p.nome)
          .child(segno)
          .when(nuoveRevisioni(p), el => el.child(div().absolute().top(3).right(3).child(pallinoRevisioni())))
          .when(Boolean(p.privato), el => el.child(div().absolute().bottom(4).right(4).child(pallinoPrivato(p))));
      }
      return colorePulsante(h_flex().id(`pannello-${p.child}`).h(26).px(8).gap(8).flex_none().items_center().rounded(6).text_size(12), p)
        .child(segno)
        .child(div().flex_1().min_w(0).truncate().child(p.nome))
        .when(nuoveRevisioni(p), el => el.child(pallinoRevisioni()))
        .when(Boolean(p.privato), el => el.child(pallinoPrivato(p)));
    };
    const pannelli = v_flex().id("barra-pannelli").flex_none().py(6).gap(2).border_t(1).border_color(t.border)
      .when(binario, el => el.items_center()).when(!binario, el => el.px(6))
      .children(PANNELLI.map(pulsante));
    const errore = () => binario
      ? h_flex().id("pannelli-errore").flex_none().justify_center().mb(6).text_size(13).font_semibold().text_color(t.blocked).tooltip(msg).child("!")
      : div().id("pannelli-errore").flex_none().mx(10).mb(6).text_size(11).text_color(t.blocked).truncate().tooltip(msg).child(msg);
    return v_flex().size_full().min_w(0).min_h(0).bg(t.chrome)
      .on_mouse_up("left", () => { this.pressed = null; })
      .child(testa)
      .child(schede)
      .child(pannelli)
      .when(Boolean(msg), el => el.child(errore()));
  }

  // The sidebar's foot of brudr-verticale-2 (props.piede): the machine's icon (the one Spaces shows
  // for the machine of the focus) with its card (machine, folder, branch), and the one button of the
  // panels, which opens their menu; a purple dot for new reviews, the accent one for an update.
  // On the sidebar's rail (under RAIL px) both are smaller. Every icon is flex_none (see verticale).
  piede(d) {
    const { t, msg } = d;
    const binario = binarioLaterale(d.larghezza);
    const lato = binario ? 20 : 28;
    const qui = dove(spaces(), panes(), focused());
    const m = aspettoMacchina(shared("spazi.macchine"), qui.macchina);
    const pronto = Boolean(updates()?.app?.ready);
    const scheda = () => v_flex().id("scheda").min_w(200).max_w(360).p(6).gap(2).rounded(8).bg(t.popover).border(1).border_color(t.border)
      .text_size(12.5).text_color(t.foreground);
    const riga = (id, etichetta, valore) => h_flex().id(id).min_h(24).px(6).gap(10).items_center()
      .child(div().w(64).flex_none().text_size(11).text_color(t.dim).child(etichetta))
      .child(div().flex_1().min_w(0).truncate().child(valore));
    const segno = m.logo ? image(m.logo).w(14).h(14).flex_none() : svg(m.icona).size(14).flex_none();
    const cella = (id) => div().id(id).relative().size(lato).flex_none().flex().items_center().justify_center().rounded(binario ? 5 : 7)
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground));
    const pannelli = cella("piede-pannelli").text_color(t.muted).tooltip("Pannelli, impostazioni e comandi")
      .on_click(() => openOverlay({ mod: "pannelli", kind: "popup", width: 236, height: 318, props: { menu: true } }))
      .child(svg(ICONA_PANNELLI).size(14).flex_none())
      .when(d.daVedere.length > 0, (el) => el.child(div().absolute().top(binario ? 1 : 4).right(binario ? 1 : 4).size(6).rounded(3).bg(t.ansi5)))
      .when(pronto, (el) => el.child(div().absolute().bottom(binario ? 1 : 4).right(binario ? 1 : 4).size(6).rounded_full().bg(t.accent)));
    // The arrow that narrows the sidebar to its rail and widens it back (it was in the header
    // of Spaces until 15 December 2026, M121). The rail goes by the sidebar's width.
    const stringi = cella("sidebar-stringi").text_color(t.muted).tooltip(binario ? "Allarga la barra" : "Stringi la barra")
      .on_click(() => {
        if (!binario) setShared("sidebar.width", d.larghezza);
        setShared("sidebar.collapsed", !binario);
        run("layout.resize", { id: SIDEBAR, px: binario ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
      })
      .child(svg(`mods/workspace-chrome/chevron-${binario ? "right" : "left"}.svg`).size(14).flex_none());
    // The machine's icon is gone from the foot (M121): Spaces shows the machines.
    return h_flex().id("piede").size_full().min_w(0).bg(t.chrome).border_t(1).border_color(t.border).items_center()
      .when(binario, (el) => el.px(1).gap(1).justify_center())
      .when(!binario, (el) => el.px(8).gap(4))
      .child(pannelli)
      .when(Boolean(msg), (el) => el.child(div().id("pannelli-errore").flex_none().px(4).text_size(13).font_semibold().text_color(t.blocked).tooltip(msg).child("!")))
      .when(!binario, (el) => el.child(div().flex_1()))
      .child(stringi);
  }

  // The panels' menu (props.menu, a popup opened by the foot's button): the eight panels with their
  // names, then Settings, Commands and Search (from the gear of stato-icone), then the column's
  // variant and side, each with its key. A choice closes the menu and reaches the keeper as a mod
  // command: the keeper's copy is the one that creates terminals and remembers.
  menu() {
    const t = theme();
    const overlay = props()?.overlay;
    const { p: attuale, visibile } = this.attivo();
    const tendina = shared(TENDINA);
    const colonna = colonnaDi(shared(COLONNA));
    const salvata = shared(NUOVE), daVedere = Array.isArray(salvata) ? salvata : [];
    const piattaforma = window()?.platform, elenco = keys();
    const scegli = (azione) => () => {
      closeOverlay(overlay);
      azione();
    };
    // The menu in the sidebar's style (Mattia, 15 December 2026): bare icons two per row, the name
    // and the key bound to it (`comando`: the action as keys.json names it) on hover.
    const cella = (id, icona, testo, azione, { acceso = false, extra = null, comando = null } = {}) => div().id(id).relative().h(32).flex_1().flex().items_center().justify_center().rounded(6)
      .bg(acceso ? t.selected : t.raised).cursor_pointer().hover((x) => x.bg(t.hover))
      .tooltip([testo, comando ? tastoDi(elenco, comando, piattaforma) : null].filter(Boolean).join("  ·  "))
      .on_click(scegli(azione))
      .child(svg(icona).size(15).flex_none().text_color(acceso ? t.foreground : t.muted))
      .when(Boolean(extra), (el) => el.child(div().absolute().top(4).right(5).child(extra)));
    const griglia = (celle) => {
      const righe = [];
      for (let i = 0; i < celle.length; i += 2) righe.push(h_flex().h(32).gap(4).children(celle.slice(i, i + 2)));
      return v_flex().gap(4).px(3).children(righe);
    };
    const sezione = (testo) => div().px(8).pt(2).pb(4).text_size(11).text_color(t.dim).child(testo);
    const linea = () => div().h(1).mx(4).my(4).bg(t.border);
    const segni = (p) => h_flex().flex_none().gap(4).items_center()
      .when(p.child === "revisioni" && daVedere.length > 0, (el) => el.child(div().size(6).rounded(3).bg(t.ansi5)))
      .when(Boolean(p.privato), (el) => el.child(div().size(5).rounded(3).bg(t.dim)));
    const aperto = (p) => (tendina?.child === p.child && colonna.variante === "tendina") || (visibile && attuale === p);
    const { ora, poi } = disposizioneDi(colonna);
    const tastoDisposizione = tastoDi(elenco, "pannelli.disposizione", piattaforma);
    return v_flex().id("menu-pannelli").w_full().p(5).bg(t.popover).text_size(12.5)
      .child(sezione("Pannelli"))
      .child(griglia(PANNELLI.map((p) => cella(`menu-${p.child}`, ICONE[p.child], p.nome, () => run(`pannelli.pannello-${p.child}`), { acceso: aperto(p), extra: segni(p), comando: `pannelli.pannello-${p.child}` }))))
      .child(linea())
      .child(griglia([
        cella("menu-impostazioni", "mods/workspace-chrome/settings.svg", "Impostazioni", () => run("app.settings"), { comando: "app.settings" }),
        cella("menu-comandi", "mods/terminals-bar/command.svg", "Comandi", () => run("app.palette"), { comando: "app.palette" }),
        cella("menu-ricerca", "mods/workspace-chrome/search.svg", "Ricerca", () => run("mod.open", { name: "picker" }), { comando: "mod.open:picker" }),
        cella("menu-aiuto", "mods/workspace-chrome/file-text.svg", "Aiuto tasti", () => run("app.help"), { comando: "app.help" }),
      ]))
      .child(linea())
      // One key, three arrangements in turn: the row says the one now, the hover the next and the key.
      .child(h_flex().id("menu-disposizione").h(28).px(8).gap(8).items_center().rounded(6).text_color(t.foreground).cursor_pointer().hover((x) => x.bg(t.hover))
        .tooltip([`Passa a: ${poi.nome}`, tastoDisposizione].filter(Boolean).join("  ·  "))
        .on_click(scegli(() => run("pannelli.disposizione")))
        .child(svg(ora.variante === "tendina" ? "mods/workspace-chrome/layers.svg" : `mods/workspace-chrome/panel-${ora.posizione === "basso" ? "bottom" : "right"}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(ora.nome)));
  }

  // The dropdown's window closed by any way (its ×, a layout change): the dropdown is not open.
  async close(_cx) {
    if (!props()?.tendina) return;
    const d = shared(TENDINA);
    if (d?.overlay && d.overlay === props()?.overlay) setShared(TENDINA, null);
  }

  // The dropdown's title bar (props.tendina: the panel's child id), in its window: the panel's icon
  // and name, back to the fixed column, close. A press elsewhere on it drags the window.
  testaTendina() {
    const t = theme();
    const p = PANNELLI.find((x) => x.child === props()?.tendina) ?? null;
    const stop = (_e, cx) => cx.stop_propagation();
    const chiudi = () => {
      closeOverlay(props()?.overlay);
      setShared(TENDINA, null);
    };
    const pulsante = (id, segno, testo, azione) => div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(5)
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(testo)
      .on_mouse_down("left", stop).on_click(azione).child(segno);
    return h_flex().id("tendina-testa").size_full().min_w(0).px(8).gap(8).items_center().bg(t.chrome).border_b(1).border_color(t.border).text_size(12.5)
      .when(Boolean(p), (el) => el.child(svg(ICONE[p.child]).size(14).flex_none().text_color(t.muted)))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(p?.nome ?? ""))
      .child(pulsante("tendina-fissa", svg("mods/workspace-chrome/panel-right.svg").size(13).flex_none(), "Nella colonna fissa", () => run("pannelli.variante")))
      .child(pulsante("tendina-chiudi", svg("mods/pane/close.svg").size(12).flex_none(), "Chiudi", chiudi));
  }
}
