import { test } from "node:test";
import assert from "node:assert/strict";
import { classify } from "../classifier.js";

const cases: Array<[string, string, string | null]> = [
  ["Corrige le bug du login", "bugfix", "login"],
    ["Ajoute une API pour les commandes", "backend", "commandes"],
  ["Déploie la nouvelle version", "deploy", null],
  ["Génère une voix off pour ma vidéo", "voiceover", "video"],
  ["Sécurise les mots de passe des clients", "security", null],
  ["fix the crash in checkout.ts", "bugfix", "checkout.ts"],
  ["Explique-moi ce que fait ce fichier", "docs", null],
  ["Optimise la perf du rendu", "tests", "rendu"],
  ["Corrige le bug du login, les tests échouent depuis hier", "bugfix", "login"],
  ["Fais une landing page pour ma boutique de bijoux", "frontend", "boutique"],
];

for (const [prompt, theme, subject] of cases) {
  test(`classe « ${prompt} »`, () => {
    const c = classify(prompt);
    assert.equal(c.theme, theme);
    if (subject !== null) assert.equal(c.subject, subject);
  });
}

test("les mots courts ne déclenchent pas à l'intérieur d'un autre mot", () => {
  assert.equal(classify("je suis content, merci").theme, "general");
  assert.equal(classify("celle-ci est bien").theme, "general");
});

test("mots-clés personnalisés", () => {
  assert.equal(classify("prépare le shooting photo", { frontend: ["shooting"] }).theme, "frontend");
});
