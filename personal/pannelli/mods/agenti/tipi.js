// tipi.js: what kind of session a terminal is (first mate, worker ship, worker scout, meta,
// lounge) and which workers go under which first mate. No herdr import: the tests run it in node.
//
// Only signs that exist today count; a session none of them names keeps the normal color.
// - Worker (ship, scout): firstmate's hc backend starts every worker terminal with the core
//   labels firstmate.task (`fm-<task id>`) and firstmate.home (`<prefix>-<8 hex of
//   sha256(FM_ROOT)>`). Ship or scout is in the task's record, `<firstmate home>/state/<task
//   id>.meta` (`kind=ship|scout`, `hc_terminal=<code>`), read from the home of the first mate
//   the worker sits under (its folder, on its machine). Without that record, the name firstmate
//   gives the worker (`cm ...` ship, `sc ...` scout) when it can be seen: `--name` in the
//   foreground program or the app tab's name (neither is always there: the tab rename is
//   best effort and the foreground process may be the sandbox's). A worker whose kind is not
//   known is nested but not colored; its name is its task id.
// - First mate: its launcher sets a variable (CC_LAUNCHER=ccf, AGF_LAUNCHER=agf) or its
//   profile (PI_CODING_AGENT_DIR=~/.config/firstmate/pi for pif), read from the foreground
//   process's environment (only the keys in CHIAVI). All three launchers start in the
//   firstmate home, so a worker's firstmate.home names its first mate: the agent terminal whose
//   folder hashes to the same 8 hex digits, on the same machine.
// - Meta: the default profiles, which this machine keeps for the meta zone (Claude with
//   CLAUDE_CONFIG_DIR unset or ~/.claude, Codex with CODEX_HOME unset or ~/.codex, Pi with
//   PI_CODING_AGENT_DIR unset or ~/.pi/agent, Antigravity without AGF_LAUNCHER: the launchers
//   ccm, gptm, pim and agm), or the launcher cco (CC_LAUNCHER=cco). Mattia, 13 December 2026:
//   agm is meta, red like the others.
// - Lounge: no sign yet (desktop apps are not terminals; its terminal sessions have no launcher):
//   a launcher that sets CC_LAUNCHER would be one line in LANCIATORI.

export const TIPI = ["firstmate", "ship", "scout", "meta", "lounge"];

// The environment keys read from a session's process, and nothing else (no secret is among them).
export const CHIAVI = ["CC_LAUNCHER", "AGF_LAUNCHER", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "PI_CODING_AGENT_DIR", "FM_TASK_ID", "FM_TASK_INBOX"];
export const MOTIVO = `^(${CHIAVI.join("|")})=`;

// Launcher variables and their values.
export const LANCIATORI = {
  CC_LAUNCHER: { ccf: "firstmate", cco: "meta" },
  AGF_LAUNCHER: { agf: "firstmate" },
};

// Profiles, relative to the home folder. `vuoto`: the variable unset means this profile.
export const PROFILI = [
  { tipo: "firstmate", programma: "pi", chiave: "PI_CODING_AGENT_DIR", cartella: ".config/firstmate/pi" },
  { tipo: "meta", programma: "claude", chiave: "CLAUDE_CONFIG_DIR", cartella: ".claude", vuoto: true },
  { tipo: "meta", programma: "codex", chiave: "CODEX_HOME", cartella: ".codex", vuoto: true },
  { tipo: "meta", programma: "pi", chiave: "PI_CODING_AGENT_DIR", cartella: ".pi/agent", vuoto: true },
  // agf marks itself with AGF_LAUNCHER (LANCIATORI, read first); agy without it is agm's.
  { tipo: "meta", programma: "antigravity", chiave: "AGF_LAUNCHER", cartella: "", vuoto: true },
];

export const TASK = "firstmate.task", CASA = "firstmate.home";

// The task id in firstmate.task (`fm-<id>`), or null when it isn't a plain id.
export function taskDi(t) {
  const m = /^fm-(.+)$/.exec(String(t?.labels?.[TASK] ?? ""));
  return m && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(m[1]) && !m[1].includes("..") ? m[1] : null;
}

// The task's record in a firstmate home, or null.
export const percorsoMeta = (casaFm, task) => (typeof casaFm === "string" && casaFm.startsWith("/") && task
  ? `${casaFm.replace(/\/+$/, "")}/state/${task}.meta` : null);

// A state/<id>.meta record (key=value lines) as an object.
export function leggiMeta(testo) {
  if (typeof testo !== "string") return null;
  const m = {};
  for (const r of testo.split("\n")) {
    const i = r.indexOf("=");
    if (i > 0) m[r.slice(0, i)] = r.slice(i + 1);
  }
  return m;
}

// ship or scout from the record of the worker with this code; null when the record names another
// terminal (an old record for the same task id) or another kind (secondmate).
export function tipoMeta(meta, codice) {
  if (!meta) return null;
  const terminale = meta.hc_terminal ?? (meta.window?.includes(":") ? meta.window.split(":").pop() : null);
  if (terminale && terminale !== codice) return null;
  return meta.kind === "ship" || meta.kind === "scout" ? meta.kind : null;
}

// `grep -z` output (NUL-separated KEY=value records) as an object of the keys in CHIAVI.
export function leggiAmbiente(testo) {
  const env = {};
  for (const r of String(testo ?? "").split("\0")) {
    const i = r.indexOf("=");
    if (i <= 0) continue;
    const k = r.slice(0, i).replace(/^\n+/, "");
    if (CHIAVI.includes(k)) env[k] = r.slice(i + 1);
  }
  return env;
}

// ---- SHA-256 (UTF-8), for the 8 hex digits firstmate puts in firstmate.home.
const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function utf8(s) {
  const out = [];
  for (const ch of String(s)) {
    let c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

export function sha256(s) {
  const b = utf8(s), bits = b.length * 8;
  b.push(0x80);
  while (b.length % 64 !== 56) b.push(0);
  for (let i = 7; i >= 0; i--) b.push(i >= 4 ? 0 : (bits >>> (i * 8)) & 255);
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Array(64);
  const r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < b.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = (b[o + 4 * i] << 24) | (b[o + 4 * i + 1] << 16) | (b[o + 4 * i + 2] << 8) | b[o + 4 * i + 3];
    for (let i = 16; i < 64; i++) {
      const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, bb, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
    }
    [a, bb, c, d, e, f, g, hh].forEach((x, i) => { h[i] = (h[i] + x) | 0; });
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}

const impronte = new Map();
// The 8 hex digits firstmate derives from a home folder (`pwd -P`, as hc reports a folder).
export function impronta(cartella) {
  if (typeof cartella !== "string" || !cartella) return null;
  const c = cartella.length > 1 ? cartella.replace(/\/+$/, "") : cartella;
  if (!impronte.has(c)) impronte.set(c, sha256(c).slice(0, 8));
  return impronte.get(c);
}

// firstmate.home's 8 hex digits ("firstmate-fbbcf68f", "2ndmate-x-fbbcf68f"), or null.
export function improntaCasa(etichetta) {
  const m = /-([0-9a-f]{8})$/.exec(String(etichetta ?? ""));
  return m ? m[1] : null;
}

// ---- reading a terminal record (terminals(): hc's record with the app's additions)
export const macchinaDi = (t) => (typeof t?.address === "string" && t.address.includes("/") ? t.address.split("/")[0] : null);
export const codiceDi = (t) => (typeof t?.address === "string" ? t.address.split("/").pop() : "");
export const cartellaDi = (t) => t?.foreground?.cwd ?? t?.cwd ?? null;
export const programmaDi = (t) => t?.program?.key ?? null;
export const lavoratore = (t) => Boolean(t?.labels?.[TASK] && t?.labels?.[CASA]);

// The name firstmate gave a worker (`cm ...`, `sc ...`): `--name <name>` in what runs in it, else
// its app tab's name when the tab was renamed; else null.
export function nomeLavoro(t, nomeScheda = null) {
  const argv = Array.isArray(t?.foreground?.argv) ? t.foreground.argv : [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--name" && typeof argv[i + 1] === "string") return argv[i + 1];
    if (typeof argv[i] === "string" && argv[i].startsWith("--name=")) return argv[i].slice(7);
  }
  return tipoLavoro(nomeScheda) ? nomeScheda : null;
}

// ship or scout from that name (fm_backend_hc_worker_name: "cm ..." or "sc ..."), else null.
export function tipoLavoro(nome) {
  if (typeof nome !== "string") return null;
  if (nome.startsWith("cm ")) return "ship";
  if (nome.startsWith("sc ")) return "scout";
  return null;
}

const stessa = (a, b) => typeof a === "string" && a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

// The kind its environment names (launcher, then profile), or null; `env` null: not read.
export function tipoAmbiente(env, programma, casa) {
  if (!env) return null;
  if (env.FM_TASK_ID || env.FM_TASK_INBOX) return null; // a worker: its labels say which
  for (const [chiave, valori] of Object.entries(LANCIATORI)) {
    const tipo = valori[env[chiave]];
    if (tipo) return tipo;
  }
  for (const p of PROFILI) {
    if (p.programma !== programma) continue;
    const v = env[p.chiave];
    if ((p.vuoto && (v === undefined || v === "")) || stessa(v, `${casa}/${p.cartella}`)) return p.tipo;
  }
  return null;
}

/**
 * Every live terminal's kind, and the workers each first mate has.
 * terminali: terminals(); ambienti: Map address -> env (leggiAmbiente) or null when not read;
 * schede: Map tab id -> tab name (the app tabs firstmate renames; remote ids with machine/);
 * casa: home(); meta: Map worker address -> its record (leggiMeta) or null when not read.
 * Returns { tipi: Map address -> kind, nomi: Map address -> worker name (firstmate's, else the
 * task id), sotto: Map first mate address -> [worker addresses], capo: Map worker address ->
 * first mate address, percorsi: Map worker address -> its record's path in the first mate's home }.
 */
export function classifica(terminali, ambienti, schede, casa, meta = new Map()) {
  const vivi = (terminali ?? []).filter((t) => t && t.state !== "finished" && typeof t.address === "string");
  const tipi = new Map(), nomi = new Map(), sotto = new Map(), capo = new Map(), percorsi = new Map();
  for (const t of vivi) {
    if (lavoratore(t)) {
      const m = macchinaDi(t), scheda = t.labels["herdr.tab"];
      const nome = nomeLavoro(t, schede?.get(m ? `${m}/${scheda}` : scheda) ?? schede?.get(scheda) ?? null);
      const etichetta = nome ?? taskDi(t);
      if (etichetta) nomi.set(t.address, etichetta);
      const tipo = tipoMeta(meta?.get(t.address) ?? null, codiceDi(t)) ?? tipoLavoro(nome);
      if (tipo) tipi.set(t.address, tipo);
      continue;
    }
    const tipo = tipoAmbiente(ambienti?.get(t.address) ?? null, programmaDi(t), casa);
    if (tipo) tipi.set(t.address, tipo);
  }
  // Workers by home, then each home's first mate: an agent on the same machine whose folder
  // hashes the same. Sessions their environment calls something else are not candidates; of
  // several, the one its launcher names wins; still several: none (the workers stay on top).
  const case_ = new Map();
  for (const t of vivi) {
    if (!lavoratore(t)) continue;
    const h = improntaCasa(t.labels[CASA]);
    if (!h) continue;
    const k = `${macchinaDi(t) ?? ""}\u0000${h}`;
    if (!case_.has(k)) case_.set(k, []);
    case_.get(k).push(t.address);
  }
  for (const [k, lavori] of case_) {
    const [macchina, h] = k.split("\u0000");
    const candidati = vivi.filter((t) => !lavori.includes(t.address) && t.program?.agent !== false
      && (macchinaDi(t) ?? "") === macchina && impronta(cartellaDi(t)) === h
      && [undefined, "firstmate"].includes(tipi.get(t.address)));
    const lanciati = candidati.filter((t) => tipi.get(t.address) === "firstmate");
    const scelto = lanciati.length === 1 ? lanciati[0] : lanciati.length === 0 && candidati.length === 1 ? candidati[0] : null;
    if (!scelto) continue;
    tipi.set(scelto.address, "firstmate");
    sotto.set(scelto.address, [...(sotto.get(scelto.address) ?? []), ...lavori]);
    for (const a of lavori) {
      capo.set(a, scelto.address);
      const p = percorsoMeta(cartellaDi(scelto), taskDi(vivi.find((t) => t.address === a)));
      if (p) percorsi.set(a, p);
    }
  }
  return { tipi, nomi, sotto, capo, percorsi };
}

// A kind's color: saturated colors of their own (no theme has an orange, and its ANSI colors can be
// pale), a lighter one on a dark theme and a deeper one on a light theme, so they read on the
// transparent background either way. Mattia's decision of 12 December 2026: meta red, first mate
// violet, worker orange (ship and scout alike), a plain session grey (the caller's dim color);
// lounge green, apart from those, waits for a sign. null: the plain session's color.
export const COLORI = {
  firstmate: ["#c77dff", "#7b2cbf"], // violet
  ship: ["#ff8c1a", "#d9480f"], // orange
  scout: ["#ff8c1a", "#d9480f"], // orange: a worker like ship
  meta: ["#ff4d4d", "#c9184a"], // red
  lounge: ["#40d97a", "#0f8a2f"], // green
};
export function coloreTipo(_tema, tipo, scuro = true) {
  const c = COLORI[tipo];
  return c ? c[scuro ? 0 : 1] : null;
}

// A kind as the tooltip says it.
export const ETICHETTE = { firstmate: "first mate", ship: "worker ship", scout: "worker scout", meta: "meta", lounge: "lounge" };
export const etichettaTipo = (tipo) => ETICHETTE[tipo] ?? "sessione classica";

// The icon of an agent's family (Claude, Codex, Pi, Antigravity: generic shapes, no brand logos,
// in the spazi mod's icon folder, which draws the same on the tabs); any other agent: a generic one.
export const FAMIGLIE = { claude: "Claude", codex: "Codex", pi: "Pi", antigravity: "Antigravity" };
export const famiglia = (programma) => (programma?.key && FAMIGLIE[programma.key] ? programma.key : "agente");
export const iconaFamiglia = (programma) => `mods/spazi/icone/famiglia-${famiglia(programma)}.svg`;
export const nomeFamiglia = (programma) => FAMIGLIE[famiglia(programma)] ?? programma?.name ?? "Agente";

// The last `n` lines of a terminal's text (hc read), without the empty ones at the end.
export function ultimeRighe(testo, n) {
  const righe = String(testo ?? "").replace(/\s+$/, "").split("\n");
  return righe.slice(-n).join("\n");
}
