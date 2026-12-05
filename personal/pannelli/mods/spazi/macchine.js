// macchine.js: which machine is which, and its logo and color in the Spaces list.
// Plain module, no herdr import (the tests run it in node).
//
// To change a color: edit `colore` here, then run personal/pannelli/tingi-loghi, which
// writes the logo in that color (`logo`) from the original (`originale`).
// A machine is recognized by its system (uname -s, then ID in /etc/os-release on Linux),
// else by its name in herdr (`nomi`); a machine nobody recognizes stays as before.

export const MACCHINE = {
  omarchy: {
    titolo: "Omarchy",
    colore: "#E5C07B",
    originale: "mods/spazi/loghi/omarchy.png",
    logo: "mods/spazi/loghi/omarchy-colore.png",
    nomi: /omarchy/i,
  },
  mac: {
    titolo: "Mac",
    colore: "#C9CED6",
    originale: "mods/spazi/loghi/mac.png",
    logo: "mods/spazi/loghi/mac-colore.png",
    nomi: /(^|[^a-z])mac|macbook|imac/i,
  },
};

// The ID line of /etc/os-release ("omarchy", "arch"), lower case; null without one.
export function distroDi(testo) {
  const riga = /^ID=(.*)$/m.exec(testo ?? "");
  const id = riga?.[1].trim().replace(/^["']|["']$/g, "").toLowerCase();
  return id || null;
}

// The id in MACCHINE of a machine, or null.
// `sistema`: { kernel: "Darwin" | "Linux" | ..., distro: the ID of os-release or null }, null
// when not known (not asked yet, the machine away); `nome`: its name in herdr (null here).
// A known system decides; only an unknown one falls back to the name.
export function riconosci(sistema, nome) {
  if (sistema?.kernel) {
    if (sistema.kernel === "Darwin") return "mac";
    if (sistema.kernel === "Linux" && sistema.distro === "omarchy") return "omarchy";
    return null;
  }
  for (const [id, m] of Object.entries(MACCHINE)) if (nome && m.nomi.test(nome)) return id;
  return null;
}

// The logo and color of a machine, or null for one nobody recognizes.
export function aspetto(sistema, nome) {
  const id = riconosci(sistema, nome);
  return id ? { id, ...MACCHINE[id] } : null;
}
