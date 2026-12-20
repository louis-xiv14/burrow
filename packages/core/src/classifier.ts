/**
 * Zero-token mission classifier: reads the user's prompt with plain keyword
 * rules (French and English) and returns a theme plus a short subject.
 */

export type Theme =
  | "bugfix" | "frontend" | "backend" | "tests" | "deploy"
  | "voiceover" | "security" | "docs" | "general";

/** Keywords match at the start of a word ("corrig" matches "corrige", "corriger"). */
const RULES: Record<Exclude<Theme, "general">, string[]> = {
  voiceover: ["voix off", "voix", "voiceover", "voice over", "tts", "narration", "podcast", "audio"],
  security: ["securi", "security", "auth", "token", "ssh", "chiffr", "encrypt", "vulnerab", "password", "mot de passe", "mots de passe", "faille", "csrf", "xss"],
  deploy: ["deploi", "deploy", "git", "push", "release", "build", "mise en prod", "mettre en prod", "publie", "publish", "ci/cd", "github actions", "pipeline"],
  bugfix: ["fix", "bug", "corrig", "repar", "erreur", "error", "crash", "debug", "plante", "marche pas", "fonctionne pas", "issue", "broken", "casse"],
  frontend: ["ui", "ux", "css", "design", "page", "bouton", "button", "composant", "component", "interface", "tailwind", "animation", "landing", "site", "ecran", "screen", "react", "front"],
  backend: ["api", "base de donn", "database", "sql", "serveur", "server", "endpoint", "docker", "redis", "migration", "backend", "postgres", "webhook"],
  tests: ["test", "perf", "benchmark", "refactor", "optimis", "optimiz", "rapide", "faster", "lent", "slow"],
  docs: ["doc", "readme", "explique", "explain", "commentaire", "comment", "tutoriel", "tutorial", "changelog"],
};

/** When two themes tie, the earlier one wins: a "voix off" request is about the voice, not the audio API. */
const PRIORITY: Exclude<Theme, "general">[] = ["voiceover", "security", "deploy", "bugfix", "frontend", "backend", "tests", "docs"];

const STOPWORDS = new Set([
  "corrige", "corriger", "fais", "faire", "ajoute", "ajouter", "pour", "avec", "dans", "mon", "mes", "une", "des", "les",
  "sur", "nouvelle", "nouveau", "version", "genere", "generer", "creer", "cree", "peux", "stp", "merci", "please",
  "the", "and", "from", "make", "with", "this", "that", "into", "sous", "leur", "leurs", "tous", "toutes", "notre",
  "votre", "cette", "tout", "toute", "plus", "moins", "very", "some", "mets", "met", "mettre", "change", "changer",
  "modifie", "modifier", "update", "create", "write", "ecris", "ecrire", "can", "you", "could", "dois", "faut",
  "clients", "client", "projet", "code", "fichier", "file", "app", "application",
  "juste", "just", "off", "over", "puis", "ensuite", "courant", "dossier", "lis", "read", "reponds", "answer", "dis", "say", "moi", "quoi", "what", "comment", "how", "pourquoi", "why", "bien", "aussi", "encore",
]);

export function plain(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Short keywords must be whole words, longer ones may be word prefixes. */
function keywordRe(k: string): RegExp {
  const body = escapeRe(k);
  return k.length <= 3 ? new RegExp(`(^|[^a-z0-9])${body}([^a-z0-9]|$)`) : new RegExp(`(^|[^a-z0-9])${body}`);
}

const COMPILED = Object.fromEntries(
  Object.entries(RULES).map(([t, ks]) => [t, ks.map((k) => ({ k, re: keywordRe(k) }))]),
) as Record<Exclude<Theme, "general">, { k: string; re: RegExp }[]>;

export interface Classification {
  theme: Theme;
  subject: string | null;
  matched: string[];
}

export function classify(prompt: string, extra?: Partial<Record<Theme, string[]>>): Classification {
  const text = plain(prompt);
  let best: Theme = "general";
  let bestScore = 0;
  let bestMatched: string[] = [];
  for (const theme of PRIORITY) {
    const rules = COMPILED[theme].concat((extra?.[theme] ?? []).map((k) => ({ k: plain(k), re: keywordRe(plain(k)) })));
    const matched = rules.filter((r) => r.re.test(text)).map((r) => r.k);
    if (matched.length > bestScore) {
      best = theme;
      bestScore = matched.length;
      bestMatched = matched;
    }
  }
  return { theme: best, subject: subject(text), matched: bestMatched };
}

const CONNECTORS = new Set(["du", "de", "des", "la", "le", "les", "l", "d", "un", "une", "au", "aux", "of", "the", "a", "an", "in", "on", "for", "to", "dans", "sur", "pour", "en", "with", "avec", "mon", "ma", "mes", "my", "ton", "ta", "tes"]);
const TIME = new Set(["hier", "aujourd", "aujourdhui", "demain", "matin", "soir", "depuis", "maintenant", "today", "yesterday", "tomorrow", "now", "since", "toujours", "jamais"]);

/** The thing the request is about, e.g. "login" in "corrige le bug du login, ça plante depuis hier". */
export function subject(text: string): string | null {
  const allKeywords = Object.values(RULES).flat().filter((k) => !k.includes(" "));
  const isKeyword = (w: string) => allKeywords.some((k) => w === k || (k.length > 3 && w.startsWith(k)));
  const words = plain(text).replace(/[^a-z0-9_\-. ]/g, " ").split(/\s+/).map((w) => w.replace(/^[-.]+|[-.]+$/g, "")).filter(Boolean);
  const usable = (w: string) => w.length >= 3 && !STOPWORDS.has(w) && !CONNECTORS.has(w) && !TIME.has(w) && !isKeyword(w);
  // 1. The word right after a theme keyword: "bug du login", "landing page pour ma boutique".
  for (let i = 0; i < words.length; i++) {
    if (!isKeyword(words[i])) continue;
    for (let j = i + 1; j < Math.min(words.length, i + 5); j++) {
      const w = words[j];
      if (CONNECTORS.has(w) || STOPWORDS.has(w) || isKeyword(w)) continue;
      if (usable(w)) return w.slice(0, 24);
      break;
    }
  }
  // 2. Otherwise the last meaningful word.
  for (const w of words.slice().reverse()) if (usable(w)) return w.slice(0, 24);
  return null;
}
