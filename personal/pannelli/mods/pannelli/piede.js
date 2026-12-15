// piede.js: what the sidebar's foot of brudr-verticale-2 shows (props.piede) and its panels' menu
// (props.menu), without herdr imports (the tests run it in node). Where the focus is and the
// palette's key come from the stato-icone mod (dati.js), which this foot replaces in the layout:
// a mod can't import another mod's files, so they are copied here.

// The palette key as actually bound (as workspace-status shows it), or null.
export function tastoPalette(elenco, piattaforma) {
  const mac = piattaforma === "macos";
  const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
  const b = (elenco ?? []).find((k) => k.section === "global" && k.action === "app.palette");
  const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
  return parts ? parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("") : null;
}

// The key bound to a mod command (`pannelli.variante`), as tastoPalette writes it, or null.
export function tastoDi(elenco, azione, piattaforma) {
  const b = (elenco ?? []).find((k) => k.section === "global" && k.action === azione);
  return b ? tastoPalette([{ ...b, action: "app.palette" }], piattaforma) : null;
}

// Where the focus is: { macchina (null: this computer), percorso, ramo }.
export function dove(spazi, riquadri, fuoco) {
  const space = (spazi ?? []).find((s) => s.active) ?? null;
  const pane = fuoco?.pane ? (riquadri ?? []).find((p) => p.pane === fuoco.pane) ?? null : null;
  const remota = (id) => (typeof id === "string" && id.includes("/") ? id.split("/")[0] : null);
  return {
    macchina: remota(fuoco?.pane) ?? remota(fuoco?.terminal) ?? space?.machine ?? null,
    percorso: pane?.cwd ?? fuoco?.cwd ?? space?.folder ?? null,
    ramo: pane ? pane.branch ?? null : fuoco?.terminal ? null : space?.branch ?? null,
  };
}

// The home folder as ~.
export const breve = (percorso, casa) => (typeof percorso === "string" && casa && (percorso === casa || percorso.startsWith(`${casa}/`))
  ? `~${percorso.slice(casa.length)}` : percorso);

// The machine's look for the foot: the one Spaces publishes (shared spazi.macchine: name, logo,
// color by machine, "" for this computer), else the monitor or the server.
export function aspettoMacchina(macchine, macchina) {
  const m = macchine?.[macchina ?? ""] ?? null;
  return {
    nome: m?.nome ?? macchina ?? null,
    logo: typeof m?.logo === "string" ? m.logo : null,
    colore: typeof m?.colore === "string" ? m.colore : null,
    icona: `mods/workspace-chrome/${macchina ? "server" : "monitor"}.svg`,
  };
}

// The mod commands of the panels' menu and keys ("pannelli.<comando>"): show a panel, switch the
// column's variant, switch its side. null: not one of these.
// The column's three arrangements, in the order the one key goes through them (Mattia, 15 December
// 2026): fixed on the right, fixed at the bottom, a dropdown. The dropdown is one, on the right.
export const DISPOSIZIONI = [
  { variante: "fissa", posizione: "destra", nome: "Colonna a destra" },
  { variante: "fissa", posizione: "basso", nome: "Colonna in basso" },
  { variante: "tendina", posizione: "destra", nome: "Tendina" },
];
export function disposizioneDi(colonna) {
  const i = colonna?.variante === "tendina" ? 2 : colonna?.posizione === "basso" ? 1 : 0;
  return { ora: DISPOSIZIONI[i], poi: DISPOSIZIONI[(i + 1) % 3] };
}

export function comandoDi(comando) {
  if (typeof comando !== "string") return null;
  if (comando === "variante" || comando === "posizione" || comando === "disposizione") return { tipo: comando };
  const m = /^pannello-(.+)$/.exec(comando);
  return m ? { tipo: "pannello", child: m[1] } : null;
}
