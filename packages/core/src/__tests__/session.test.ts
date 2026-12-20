import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize } from "../events.js";
import { SessionStore } from "../session.js";
import { defaults } from "../config.js";

const base = { session_id: "s1", cwd: "/Users/louis/boutique", transcript_path: "/x.jsonl" };
let clock = 1_000_000;
const ev = (o: Record<string, unknown>) => normalize({ ...base, ...o }, (clock += 1000))!;

test("une simple question reste au niveau 1, un vrai chantier passe au niveau 3", () => {
  const store = new SessionStore(defaults());
  store.apply(ev({ hook_event_name: "SessionStart", source: "startup" }));
  let s = store.apply(ev({ hook_event_name: "UserPromptSubmit", prompt: "C'est quoi une closure ?" })).state;
  assert.equal(s.tier, 1);
  assert.equal(s.project, "boutique");
  s = store.apply(ev({ hook_event_name: "Stop", last_assistant_message: "Une closure est…" })).state;
  assert.equal(s.tier, 1);

  s = store.apply(ev({ hook_event_name: "UserPromptSubmit", prompt: "Corrige le bug du login" })).state;
  assert.equal(s.theme, "bugfix");
  assert.equal(s.subject, "login");
  s = store.apply(ev({ hook_event_name: "PreToolUse", tool_name: "Read", tool_use_id: "t1", tool_input: { file_path: "/p/src/login.ts" } })).state;
  assert.equal(s.tier, 2);
  assert.equal(s.action, "reading");
  assert.equal(s.current.file, "/p/src/login.ts");
  s = store.apply(ev({ hook_event_name: "PreToolUse", tool_name: "TodoWrite", tool_use_id: "t2", tool_input: { todos: [{ content: "Reproduire", status: "in_progress" }, { content: "Corriger", status: "pending" }] } })).state;
  assert.equal(s.tier, 3);
  assert.deepEqual(s.tasks.map((t) => t.subject), ["Reproduire", "Corriger"]);
});

test("lignes ajoutées et supprimées, fichiers édités", () => {
  const store = new SessionStore(defaults());
  store.apply(ev({ hook_event_name: "UserPromptSubmit", prompt: "Fais la page" }));
  const input = { file_path: "/p/a.ts", old_string: "a\nb", new_string: "a\nb\nc\nd" };
  store.apply(ev({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_use_id: "e1", tool_input: input }));
  const s = store.apply(ev({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_use_id: "e1", tool_input: input, tool_response: {} })).state;
  assert.equal(s.stats.add, 4);
  assert.equal(s.stats.del, 2);
  assert.equal(s.stats.filesEdited, 1);
});

test("3 échecs de la même commande déclenchent l'alerte, un succès la retire", () => {
  const store = new SessionStore(defaults());
  store.apply(ev({ hook_event_name: "UserPromptSubmit", prompt: "Lance les tests" }));
  const fail = () => store.apply(ev({ hook_event_name: "PostToolUseFailure", tool_name: "Bash", tool_input: { command: "npm test" }, error: "Exit code 1\nFAIL" })).state;
  fail(); fail();
  let s = fail();
  assert.equal(s.action, "stuck");
  assert.equal(s.stuck?.count, 3);
  assert.equal(s.lastResult?.label, "FAIL");
  s = store.apply(ev({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: "npm test" }, tool_response: {} })).state;
  assert.equal(s.stuck, null);
  assert.equal(s.action, "celebrating");
});

test("sous-agents et tâches natives", () => {
  const store = new SessionStore(defaults());
  store.apply(ev({ hook_event_name: "UserPromptSubmit", prompt: "Ajoute une API pour les commandes" }));
  let s = store.apply(ev({ hook_event_name: "SubagentStart", agent_id: "a1", agent_type: "Explore" })).state;
  assert.equal(s.tier, 3);
  assert.equal(s.agents[0].type, "Explore");
  s = store.apply(ev({ hook_event_name: "SubagentStop", agent_id: "a1", agent_type: "Explore", last_assistant_message: "Trouvé 3 fichiers" })).state;
  assert.equal(s.agents[0].status, "done");
  store.apply(ev({ hook_event_name: "TaskCreated", task_id: "1", task_subject: "Endpoint" }));
  s = store.apply(ev({ hook_event_name: "TaskCompleted", task_id: "1", task_subject: "Endpoint" })).state;
  assert.equal(s.tasks[0].status, "completed");
});

test("célébration adaptée au thème", () => {
  const store = new SessionStore(defaults());
  store.apply(ev({ hook_event_name: "UserPromptSubmit", prompt: "Génère une voix off pour ma vidéo" }));
  assert.equal(store.apply(ev({ hook_event_name: "Stop" })).state.celebrate, "sing");
});

test("le temps seul fait passer au niveau 3", () => {
  const cfg = defaults();
  const store = new SessionStore(cfg);
  const start = clock;
  store.apply(ev({ hook_event_name: "UserPromptSubmit", prompt: "Réfléchis à l'architecture" }));
  assert.equal(store.tick(start + 30_000).length, 0);
  const changed = store.tick(start + (cfg.display.secondsForMission + 5) * 1000);
  assert.equal(changed.length, 1);
  assert.equal(changed[0].state.tier, 3);
});

test("les charges invalides sont ignorées", () => {
  assert.equal(normalize(null), null);
  assert.equal(normalize({ hook_event_name: "Nope", session_id: "x" }), null);
  assert.equal(normalize({ hook_event_name: "Stop" }), null);
});
