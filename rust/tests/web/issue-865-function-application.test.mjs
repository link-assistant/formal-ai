// Issue #865: a deterministic function application is computed, not guessed.
//
// "A function doubles its input. What is the output for input 7?" is a
// deterministic calculation. The worker twin in
// js/worker/formal_ai_worker_arithmetic_and_numeric_lists.js computes it under
// the calculation intent; js/worker/formal_ai_worker_solve.js dispatches it
// before the meta reasoner, so the task is answered exactly instead of being
// rewritten into a guessed program. The native Rust port is a later parity
// step (D78: JavaScript first).
import assert from "node:assert/strict";
import test from "node:test";

import { createWorkerContext, evaluate } from "./support/browser-runtime.mjs";

const worker = createWorkerContext();
await evaluate(worker, "loadSeed()");

async function solve(prompt) {
  return worker.solve(prompt, [], {}, {}, [], {});
}

for (const [prompt, word, factor, input, result] of [
  ["A function doubles its input. What is the output for input 7?", "doubles", 2, 7, 14],
  ["A function triples its input. What is the output for input 5?", "triples", 3, 5, 15],
  ["A function doubles its input. What is the output for input 0?", "doubles", 2, 0, 0],
]) {
  test(`Issue #865: a deterministic function application is computed (${prompt})`, async () => {
    const answer = await solve(prompt);
    assert.equal(answer.intent, "calculation", JSON.stringify(answer));
    assert.equal(answer.content, `${input} × ${factor} = ${result}`, JSON.stringify(answer));
    assert.ok(answer.evidence.includes(`function_application:${word}`), JSON.stringify(answer.evidence));
    assert.ok(
      answer.evidence.includes(`calculation:${input} × ${factor} = ${result}`),
      JSON.stringify(answer.evidence),
    );
  });
}

test("Issue #865: an unsupported factor is not computed as a function application", async () => {
  const answer = await solve("A function squares its input. What is the output for input 4?");
  assert.notEqual(answer.intent, "calculation", JSON.stringify(answer));
  assert.ok(
    !answer.evidence.includes("function_application:squares"),
    JSON.stringify(answer.evidence),
  );
});