// dati.js: what the stato-icone mod shows, without herdr imports (the tests run it in node).

// The palette key as actually bound (as workspace-status shows it), or null.
export function tastoPalette(elenco, piattaforma) {
  const mac = piattaforma === "macos";
  const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
  const b = (elenco ?? []).find((k) => k.section === "global" && k.action === "app.palette");
  const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
  return parts ? parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("") : null;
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
