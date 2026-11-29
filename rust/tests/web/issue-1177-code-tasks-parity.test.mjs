// Issue #1177 browser parity: the code-task handlers that read pasted code —
// debugging, explanation, review, test generation and refactoring.
//
// The worker twins in js/worker/formal_ai_worker_code_tasks.js must answer the
// prompts rust/tests/unit/web-engine-core/issue_1177_code_task_handlers.rs pins, both through
// the full dispatcher (engine level) and through each `handle*` function with
// the normalized prompt (handler level). The refactoring twin goes beyond Rust
// (R7): it runs the chain and its rewrite in the worker and compares traces.

import assert from "node:assert/strict";
import test from "node:test";

import { createWorkerContext, evaluate } from "./support/browser-runtime.mjs";

const worker = createWorkerContext();
await evaluate(worker, "loadSeed()");

function solve(prompt) {
  return worker.solve(prompt, [], {}, {}, [], {});
}

function handle(name, prompt) {
  const answer = worker[name](prompt, worker.normalizePrompt(prompt));
  assert.ok(answer, `${name} should answer: ${prompt}`);
  return answer.content;
}

function fenced(answer, tag) {
  const open = "```" + tag + "\n";
  const start = answer.indexOf(open);
  assert.notEqual(start, -1, `answer should carry a \`${tag}\` fence`);
  const end = answer.indexOf("```", start + open.length);
  assert.notEqual(end, -1, `the \`${tag}\` fence should be closed`);
  return answer.slice(start + open.length, end);
}

const DEBUG_PROMPT = "What's wrong with `def average(xs): return sum(xs) / len(xs) - 1`?";
const EXPLAIN_PROMPT = "Explain this code: `def average(xs): return sum(xs) / len(xs)`";
const REVIEW_PROMPT =
  "Review this code:\n```python\ndef load(path):\n    try:\n        f = open(path)\n    except:\n        pass\n```";
const TESTS_PROMPT = "Write tests for `is_palindrome(s)` ignoring case, spaces, and punctuation";
const REFACTOR_PROMPT =
  "Refactor this promise chain with async/await:\n```javascript\nfetch(url)\n  .then(r => r.json())\n  .then(d => render(d))\n  .catch(e => log(e));\n```";

test("a JavaScript derivation cannot answer a request for Python", async () => {
  const prompt = "Write a Python function that keeps only the even numbers";
  const semantic = await evaluate(worker, `metaReason(${JSON.stringify(prompt)}, "en", {}).then((r) => [r.program?.source, metaAnswer(r, true)])`);
  assert.match(semantic[0], /function solution/u);
  assert.equal(semantic[1], null);
  const answer = await solve(prompt);
  assert.doesNotMatch(answer.content, /^```(?:javascript|js)$/mu);
});

test("engine answers the code-debugging request with the shifted quotient", async () => {
  const answer = await solve(DEBUG_PROMPT);
  assert.equal(answer.intent, "code_debugging");
  assert.ok(answer.evidence.includes("response:code_debugging"));
  assert.ok(answer.content.includes("- 1"), answer.content);
  assert.ok(answer.content.includes("average"), answer.content);
  assert.ok(answer.content.includes("No code was executed"), answer.content);
});

test("handler reports the shifted quotient with both repairs", () => {
  const answer = handle("handleCodeDebugging", DEBUG_PROMPT);
  assert.ok(answer.includes("- 1"), answer);
  assert.ok(answer.includes("sum(xs)"), answer);
  assert.ok(answer.includes("    sum(xs) / len(xs)\n"), "the drop-shift repair is shown");
  assert.ok(answer.includes("    sum(xs) / (len(xs) - 1)\n"), "the parenthesized repair is shown");
  assert.ok(answer.includes("No code was executed"), answer);
});

test("a comparison after a division is not a shifted quotient", () => {
  const answer = handle("handleCodeDebugging", "Find the bug: `def average(xs): return sum(xs) / len(xs) == x - 1`");
  assert.ok(answer.startsWith("No recognized defect pattern."), answer);
});

test("a loop bound past the end of an indexed collection is the second defect class", () => {
  assert.equal(handle("handleCodeDebugging", "Find the bug in this code:\n```python\ndef total(xs):\n    s = 0\n    for i in range(len(xs) + 1):\n        s += xs[i]\n    return s\n```"), "A loop bound past the end of `xs`.\n\nDetected defect (code line 3): `for i in range(len(xs) + 1):`\nThe bound `range(len(xs) + 1)` lets the index reach the length of `xs`, one past its last valid position, so the final pass reads `xs[…]` out of range.\n\nFix — stop one position earlier:\n    for i in range(len(xs)):\n\nMethod, stated honestly: a structural scan against the index-bound table (`index_bound_past_end` in data/seed/code-task-cues.lino), confirmed by an index into `xs` in the same code. No code was executed and no test was run.");
  const bounded = handle("handleCodeDebugging", "Debug this:\n```js\nfunction last(arr) {\n  let out = 0;\n  for (let i = 0; i <= arr.length; i++) { out = arr[i]; }\n  return out;\n}\n```");
  assert.ok(bounded.includes("The bound `<= arr.length` lets the index reach the length of `arr`"), bounded);
  assert.ok(bounded.includes("    for (let i = 0; i < arr.length; i++) { out = arr[i]; }\n"), bounded);
  const unindexed = handle("handleCodeDebugging", "Find the bug: `def count(xs): return len(xs) + 1`");
  assert.ok(unindexed.startsWith("No recognized defect pattern."), unindexed);
});

test("an assignment inside a parenthesized condition is the third defect class", () => {
  assert.equal(handle("handleCodeDebugging", "Find the bug in this code:\n```js\nfunction check(x) {\n  if (x = 5) {\n    return true;\n  }\n  return false;\n}\n```"), "An assignment where a comparison was meant.\n\nDetected defect (code line 2): `if (x = 5) {`\nThe condition assigns with a single `=`, so it tests the assigned value instead of comparing: the branch runs whenever that value is truthy, and the variable is overwritten.\n\nFix \u2014 compare instead of assigning (in JavaScript, `===` is the strict comparison):\n    if (x == 5) {\n\nMethod, stated honestly: a structural scan of each condition that opens with a head from the condition table (`assignment_in_condition` in data/seed/code-task-cues.lino) for a lone `=` at the top level of its parentheses, outside quoted text. No code was executed and no test was run.");
  const nested = handle("handleCodeDebugging", "Debug this:\n```js\nfunction readAll(r) {\n  let line;\n  while ((line = r.read()) != null) { console.log(line); }\n}\n```");
  assert.ok(nested.startsWith("No recognized defect pattern."), "a nested assignment is deliberate: " + nested);
  const quoted = handle("handleCodeDebugging", "Find the bug in this code:\n```js\nfunction f(s) {\n  if (s == \"a=b\") { return 1; }\n  return 0;\n}\n```");
  assert.ok(quoted.startsWith("No recognized defect pattern."), "an = inside quoted text is not code: " + quoted);
});

test("engine and handler explain the function and its promise", async () => {
  const engine = await solve(EXPLAIN_PROMPT);
  assert.equal(engine.intent, "code_explanation");
  for (const answer of [engine.content, handle("handleCodeExplanation", EXPLAIN_PROMPT)]) {
    assert.ok(answer.includes("function"), answer);
    assert.ok(answer.includes("average"), answer);
    assert.ok(answer.includes("sum(xs) / len(xs)"), answer);
    assert.ok(answer.includes("No code was executed"), answer);
  }
});

test("engine and handler review the bare except with its upstream source", async () => {
  const engine = await solve(REVIEW_PROMPT);
  assert.equal(engine.intent, "code_review");
  for (const answer of [engine.content, handle("handleCodeReview", REVIEW_PROMPT)]) {
    assert.ok(answer.includes("except:"), answer);
    assert.ok(answer.includes("docs.python.org"), answer);
    assert.ok(answer.includes("no linter was run"), answer);
  }
});

test("engine and handler build the palindrome pytest suite", async () => {
  const engine = await solve(TESTS_PROMPT);
  assert.equal(engine.intent, "test_generation");
  for (const answer of [engine.content, handle("handleTestGeneration", TESTS_PROMPT)]) {
    assert.ok(answer.includes("def test_"), answer);
    assert.ok(answer.includes("RaceCar"), answer);
    assert.ok(answer.includes("never odd or even"), answer);
    assert.ok(answer.includes("def normalize(value):"), answer);
    assert.ok(answer.includes("is_palindrome(normalize("), answer);
    assert.ok(answer.includes("NOT executed"), answer);
  }
});

test("engine and handler rewrite the promise chain with async/await", async () => {
  const engine = await solve(REFACTOR_PROMPT);
  assert.equal(engine.intent, "code_refactoring");
  for (const answer of [engine.content, handle("handleCodeRefactoring", REFACTOR_PROMPT)]) {
    const code = fenced(answer, "javascript");
    assert.ok(code.includes("async function run()"), answer);
    assert.ok(code.includes("await fetch(url)"), answer);
    assert.ok(code.includes("await r.json()"), answer);
    assert.ok(code.includes("await render(d)"), answer);
    assert.ok(code.includes("catch (e)"), answer);
    assert.ok(answer.includes("No code was executed"), answer);
  }
});

test("R7: the worker runs the chain and its rewrite and the call traces match", () => {
  const answer = handle("handleCodeRefactoring", REFACTOR_PROMPT);
  assert.ok(
    answer.includes(
      "in 4 scenarios (every call fulfilled, then each of the 3 calls rejecting in turn), and the recorded call traces matched",
    ),
    answer,
  );
  assert.ok(answer.includes("Fulfilled trace: fetch(url); fetch(url).json(); render(fetch(url).json())."), answer);
});

test("R7: a rewrite that loses the catch clause is caught by execution", () => {
  const chain = worker.codeRefactoringParseChain(
    "fetch(url) .then(r => r.json()) .catch(e => log(e));",
  );
  assert.ok(chain);
  const broken = { head: chain.head, thens: chain.thens, catchHandler: null };
  const flat = "fetch(url) .then(r => r.json()) .catch(e => log(e));";
  const twin = worker.codeRefactoringRenderAsync(broken, true) + "\ntry { run(); } catch (__unhandled) {}";
  assert.notDeepEqual(
    Array.from(worker.codeRefactoringTraceRun(flat, 1)),
    Array.from(worker.codeRefactoringTraceRun(twin, 1)),
    "a rejected fetch reaches log(e) only in the original",
  );
});

test("unrelated prompts are not claimed by any code-task handler", () => {
  for (const prompt of ["Hello, how are you today?", "What is the capital of France?"]) {
    for (const name of [
      "handleCodeDebugging",
      "handleCodeExplanation",
      "handleCodeReview",
      "handleTestGeneration",
      "handleCodeRefactoring",
    ]) {
      assert.equal(worker[name](prompt, worker.normalizePrompt(prompt)), null, `${name} must not claim: ${prompt}`);
    }
  }
});
