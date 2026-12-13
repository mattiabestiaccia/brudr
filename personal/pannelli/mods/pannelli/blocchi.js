// blocchi: the side panels and their blocks in the brudr-pannelli layout.
// No herdr import here, so the tests load it with plain node.
//
// Why the mod writes the layout file: when a panel's terminal ends (hc kill,
// a crash), brudr drops its block from the layout in memory (src/window.rs,
// terminal_ended), and the next save() writes the layout without it
// (layout_sync::without_clicks keeps the tree as it is now). layout.switch
// saves before it loads, so reloading the same layout brings back a file that
// already lost the block. The mod puts the block back in the file instead:
// brudr applies an edited layout file at once (check_layout_file).

export const PANNELLI = [
  { child: "files", tipo: "spf", nome: "Superfile", privato: true },
  { child: "neovim", tipo: "nvim", nome: "Neovim", privato: true },
  { child: "changes", tipo: "hunk", nome: "Hunk", privato: false, segue: true },
  // The PR reviews (mod revisioni, 25 November 2026): a mod block, no terminal.
  { child: "revisioni", tipo: "revisioni", nome: "Revisioni", privato: false, mod: { mod: "revisioni" } },
  { child: "quota", tipo: "quota", nome: "Quota", privato: false },
  { child: "tasti", tipo: "tasti", nome: "Tasti", privato: false },
  { child: "privato", tipo: "privato", nome: "Private", privato: true },
  { child: "browser", tipo: "web", nome: "Browser", privato: false, web: { url: "https://www.google.com/" } },
];

// The panels' icons in the vertical bar's rail (brudr-verticale): Herdr's own icons, which
// the app ships into its home, and a globe of this mod's own for Browser.
export const ICONE = {
  files: "mods/workspace-chrome/folder.svg",
  neovim: "mods/workspace-chrome/square-pen.svg",
  changes: "mods/workspace-chrome/git-compare.svg",
  revisioni: "mods/workspace-chrome/circle-check.svg",
  quota: "mods/workspace-chrome/clock.svg",
  tasti: "frame/settings/keyboard.svg",
  privato: "frame/settings/shield.svg",
  browser: "mods/pannelli/globo.svg",
};

// The vertical bar of brudr-verticale (props.verticale): its block in the layout (crea-layout
// writes it), the width of its rail, the width it opens to, and the width under which it is a
// rail. It goes by its width, like the sidebar: dragging its edge narrows it too.
export const BARRA = "barra-schede";
export const BINARIO = 44, LARGA = 200, SOGLIA = 120;
export const stretta = (larghezza) => typeof larghezza === "number" && larghezza < SOGLIA;

// brudr-verticale-2 (props.piede, 12 December 2026): the sidebar's foot, in its own block (crea-layout
// writes it): the machine's icon and the one button of the panels, which opens their menu (props.menu,
// a popup of this mod). The tabs live in Spaces now (mod spazi). On the sidebar's rail (under 160 px,
// as workspace-chrome and the agents list decide) the two icons are smaller.
export const PIEDE = "sidebar-piede", SIDEBAR = "sidebar", RAIL = 160;
export const binarioLaterale = (larghezza) => typeof larghezza === "number" && larghezza < RAIL;
export const ICONA_PANNELLI = "mods/pannelli/pannelli.svg";

// The panels' column (brudr-verticale-2): "fissa", the column of the layout beside the work area, or
// "tendina", a window over the columns (a dropdown); on the right or at the bottom. Kept in shared
// pannelli.colonna. Where the window is tall and narrow the bottom would suit it better, but no mod
// learns the window's size without Rust: the position is switched by hand (menu and key).
export const COLONNA = "pannelli.colonna", TENDINA = "pannelli.tendina";
export const VARIANTI = ["fissa", "tendina"], POSIZIONI = ["destra", "basso"];
export function colonnaDi(valore) {
  const v = valore && typeof valore === "object" ? valore : {};
  return { variante: VARIANTI.includes(v.variante) ? v.variante : "fissa", posizione: POSIZIONI.includes(v.posizione) ? v.posizione : "destra" };
}
// The fixed column's size on each side (px): its width on the right, its height at the bottom.
export const MISURE = { destra: { px: 368, min: 280 }, basso: { px: 300, min: 160 } };
// The dropdown: a share of the window (as openOverlay takes it).
export const TENDINE = { destra: { width: 0.42, height: 0.82 }, basso: { width: 0.82, height: 0.42 } };
// Panels that stay in the fixed column even as a dropdown: a web block can't go into a window, and
// Revisioni drives the column (its width, its Lavish view in the stack).
export const soloFissa = (p) => Boolean(p?.web || p?.mod);

// The layout file's text with the panels' column on the right (its row a row) or at the bottom
// (a column), at that side's size. { testo, cambiato } or { errore }.
export function disponi(testo, posizione) {
  let d;
  try {
    d = JSON.parse(testo);
  } catch {
    return { errore: "layout file not readable" };
  }
  const padre = genitore(d, "panel");
  if (!padre) return { errore: 'no column "panel" in the layout file' };
  const panel = padre.children.find((c) => c?.id === "panel");
  const tipo = posizione === "basso" ? "column" : "row";
  const m = MISURE[posizione === "basso" ? "basso" : "destra"];
  const prima = JSON.stringify(d);
  padre.type = tipo;
  panel.size = { px: m.px };
  panel.min = m.min;
  const cambiato = JSON.stringify(d) !== prima;
  return { testo: cambiato ? JSON.stringify(d, null, 2) + "\n" : testo, cambiato };
}

// The node whose children hold the one with this id.
export function genitore(n, id) {
  if (!n || typeof n !== "object") return null;
  if ((n.children ?? []).some((c) => c?.id === id)) return n;
  for (const c of n.children ?? []) {
    const f = genitore(c, id);
    if (f) return f;
  }
  return null;
}

// Views that take a panel's place for a while, without a button of their own.
// spf-apri starts the view's terminal (brudr-spf-vista, private like Superfile)
// and selects its block; q in the view selects the panel again. The block sits
// just before the panel's: if brudr drops it while it is shown (its terminal
// ended), the panel's block slides into its place and becomes the shown one
// (src/layout.rs, remove_inner).
export const VISTE = [
  { child: "spf-vista", tipo: "spf-vista", nome: "Superfile", privato: true, di: "files" },
  // The V1 prototype of the reviews: the mod revisioni writes a review's Lavish session
  // URL into this web block and selects it; no terminal, so never "open" under another panel.
  { child: "revisioni-web", tipo: "revisioni-web", nome: "Revisioni", privato: false, di: "revisioni",
    web: { url: "http://127.0.0.1:4388/" } },
];

// Every block of the stack in its order: each view just before its panel.
export const ORDINE = PANNELLI.flatMap((p) => [...VISTE.filter((v) => v.di === p.child), p]);

export const STACK = "panel-body";

export const nomeDi = (p) => `brudr-${p.tipo}`;

// A block with a terminal of its own: not the web blocks, not the mod blocks.
export const terminale = (p) => Boolean(p && !p.web && !p.mod);

// The panel a shown child belongs to: itself, or the panel a view stands for.
export function pannelloDi(child) {
  const v = VISTE.find((x) => x.child === child);
  return PANNELLI.find((p) => p.child === (v ? v.di : child)) ?? null;
}

// The block as crea-layout writes it (same keys, same order).
export function blocco(p) {
  const content = p.web ? { web: p.web } : p.mod ? p.mod : { terminal: nomeDi(p) };
  return { id: p.child, type: "block", content };
}

export function trova(n, id) {
  if (!n || typeof n !== "object") return null;
  if (n.id === id) return n;
  for (const c of n.children ?? []) {
    const f = trova(c, id);
    if (f) return f;
  }
  return null;
}

// The layout file's text with the blocks `figli` (child ids of panels and views)
// put back in the panel-body stack, each after the blocks that come before it.
// { testo, aggiunti }: aggiunti lists the blocks the file lacked. When the file
// already has them all (brudr lost the block in memory but did not save yet),
// testo differs from the file by one final newline only: writing it still
// makes brudr read the file again. { errore } when the file cannot be mended.
export function ripara(testo, figli) {
  let d;
  try {
    d = JSON.parse(testo);
  } catch {
    return { errore: "layout file not readable" };
  }
  const body = trova(d, STACK);
  if (!body || body.type !== "stack" || !Array.isArray(body.children)) {
    return { errore: `no stack "${STACK}" in the layout file` };
  }
  const aggiunti = [];
  ORDINE.forEach((p, i) => {
    if (!figli.includes(p.child) || body.children.some((c) => c?.id === p.child)) return;
    const prima = new Set(ORDINE.slice(0, i).map((x) => x.child));
    let dove = 0;
    body.children.forEach((c, j) => {
      if (prima.has(c?.id)) dove = j + 1;
    });
    body.children.splice(dove, 0, blocco(p));
    aggiunti.push(p.child);
  });
  if (aggiunti.length) return { testo: JSON.stringify(d, null, 2) + "\n", aggiunti };
  return { testo: testo.endsWith("\n\n") ? testo.slice(0, -1) : testo + "\n", aggiunti };
}
