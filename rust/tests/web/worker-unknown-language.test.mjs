import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { WorkerHost, createWorkerContext, evaluate } from "../../../js/server/worker-host.mjs";
const host = new WorkerHost();

test("unchanged Persian request matches the entire native authored answer", async () => {
  const source = fs.readFileSync("rust/tests/unit/specification/multilingual.rs", "utf8");
  const region = source.slice(source.indexOf("fn unknown_language_prompts_fall_back"));
  const literal = region.match(/response\.answer,\s*("(?:[^"\\]|\\.)*")/u)[1];
  const answer = await host.solve("لطفاً سلام بگو");
  assert.equal(answer.content, JSON.parse(literal));
  assert.ok(answer.evidence.includes("language:unknown"));
  for (const source of ["link_memory", "public_knowledge_cache", "source_cache"]) {
    assert.ok(answer.rawSolverEvents.some((event) => event.kind === "reasoning:gather_attempt" && event.payload === source + ":لطفاً سلام بگو"));
    assert.ok(answer.rawSolverEvents.some((event) => event.kind === "reasoning:gather_result" && event.payload === source + ":miss"));
  }
});

test("held-out Arabic script keeps the full unresolved focus and real failure invitation", async () => {
  const answer = await host.solve("هذه تعليمة غير معروفة");
  const quote = String.fromCharCode(96);
  assert.ok(answer.content.includes(quote + "هذه تعليمة غير معروفة" + quote));
  assert.ok(answer.content.includes("Reply " + quote + "Report issue" + quote));
});

test("empty and supported-language prompts retain their existing routes", async () => {
  assert.equal(await host.run('solverUnknownLanguage("", "unknown", [], [], {})'), null);
  assert.equal(await host.run('solverUnknownLanguage("Hello", "en", [], [], {})'), null);
  assert.equal((await host.solve("Hello")).intent, "greeting");
});

test("matching unverified local text is recorded without claiming a verified answer", async () => {
  const answer = await host.run('solverUnknownLanguage(__focus, "unknown", [{ content: __focus }], [], { offline: true })', { __focus: "لطفاً سلام بگو" });
  assert.ok(answer.events.some((event) => event.payload === "link_memory:no_verified_answer"));
  assert.ok(answer.events.some((event) => event.payload === "allowed_external_api:skipped_offline"));
});

test("a localized unknown answer keeps its full seed text without an opener pool", async () => {
  const seed = await host.run('answerFor("unknown", "es")');
  assert.ok(seed.startsWith("Todavía no sé"), seed);
  const answer = await host.run('unknownAnswerWithVariation("¿Cómo funciona la fotosíntesis submarina de xyzzy?", "es")');
  assert.equal(answer, seed);
});

test("the fallback pool stays available without injecting it into another language", async () => {
  assert.deepEqual(await host.run('unknownOpenersFor("es")'), await host.run('unknownOpenersFor("en")'));
  assert.equal(await host.run('selectUnknownOpener("¿Qué es xyzzy?", "es")'), "");
  const opener = await host.run('selectUnknownOpener("a held-out unknown prompt", "en")');
  const english = await host.run('unknownOpenersFor("en")');
  assert.ok(english.includes(opener));
});


test("a detected language outside the declared answer languages keeps the entire native unresolved body", { timeout: 15000 }, async () => {
  const source = fs.readFileSync("rust/tests/unit/issue_706_any_language.rs", "utf8");
  const region = source.slice(source.indexOf("fn a_language_without_localized_openers_reports_a_gap_not_english()"));
  const prompts = [...region.matchAll(/\.answer\("([^"\n]+)"\)/gu)].map((match) => match[1]);
  assert.equal(prompts.length, 2);
  const literal = region.match(/answer\.answer,\s*("(?:[^"\\]|\\[\s\S])*")/u)[1];
  const expected = JSON.parse(literal.replace(/\\\r?\n\s*/gu, ""));
  const worker = createWorkerContext();
  await evaluate(worker, "loadSeed()");
  worker.fetch = async () => { throw new Error("Network disabled for the Spanish sibling regression"); };
  const definition = await worker.solve(prompts[0], [], {}, {}, [], {});
  assert.equal(definition.intent, "web_search");
  const answer = await worker.solve(prompts[1], [], {}, {}, [], {});
  assert.equal(answer.intent, "unknown");
  assert.equal(answer.content, expected);
  assert.ok(answer.rawSolverEvents.some((event) => event.kind === "reasoning:known" && event.payload.startsWith("language=es ")));
  for (const source of ["link_memory", "public_knowledge_cache", "source_cache"]) {
    assert.ok(answer.rawSolverEvents.some((event) => event.kind === "reasoning:gather_attempt" && event.payload === source + ":" + prompts[1].slice(0, -1)));
    assert.ok(answer.rawSolverEvents.some((event) => event.kind === "reasoning:gather_result" && event.payload === source + ":miss"));
  }
});

test("declared answer languages control the fallback independently of detection rules", async () => {
  const result = await host.run(`(() => {
    const original = AGENT_INFO.supported_languages;
    try {
      AGENT_INFO.supported_languages = '("en" "held-out")';
      const supported = solverUnknownLanguage("a held-out request", "held-out", [], [], {});
      AGENT_INFO.supported_languages = '("en")';
      const unsupported = solverUnknownLanguage("a held-out request?", "held-out", [], [], { offline: true });
      return { supported, unsupported };
    } finally { AGENT_INFO.supported_languages = original; }
  })()`);
  assert.equal(result.supported, null);
  assert.ok(result.unsupported?.events.some((event) => event.payload === "missing_answer_for:a held-out request"));
  assert.ok(result.unsupported.events.some((event) => event.payload === "allowed_external_api:skipped_offline"));
});

test("meaning hydration includes registered seed names and keeps extension fixtures isolated", { timeout: 15000 }, async () => {
  const worker = createWorkerContext();
  await evaluate(worker, "loadSeed()");
  const meaning = (opener) => `meanings
  fixture_request_opener
    defined-by inquiry
    role term_information_request_opener
    lexeme en "${opener} …"`;
  worker.__meaningFixtures = {
    "/fixtures/learned-request-openers.lino": meaning("registered inquiry"),
    "/fixtures/meanings-fixture.lino": meaning("extension inquiry"),
    "/fixtures/notes.lino": meaning("unregistered inquiry"),
    "/fixtures/learned-request-openers.json": meaning("wrong extension inquiry"),
  };
  evaluate(worker, "hydrateLinoSeedText(__meaningFixtures)");
  const query = (prompt) => {
    worker.__meaningPrompt = prompt;
    return evaluate(worker, "extractTermInformationRequest(__meaningPrompt, normalizePrompt(__meaningPrompt))");
  };
  assert.equal(query("registered inquiry a held out subject"), "a held out subject");
  assert.equal(query("extension inquiry a held out subject"), "a held out subject");
  assert.equal(query("unregistered inquiry a held out subject"), "");
  assert.equal(query("wrong extension inquiry a held out subject"), "");
});

test("rehydration replaces warmed search markers with the new meaning seed", { timeout: 15000 }, async () => {
  const worker = createWorkerContext();
  await evaluate(worker, "loadSeed()");
  const meaning = (opener) => `meanings
  fixture_request_opener
    defined-by inquiry
    role term_information_request_opener
    lexeme en "${opener} …"`;
  const query = (prompt) => {
    worker.__meaningPrompt = prompt;
    return evaluate(worker, "extractTermInformationRequest(__meaningPrompt, normalizePrompt(__meaningPrompt))");
  };
  worker.__meaningFixtures = { "meanings-fixture.lino": meaning("earlier inquiry") };
  evaluate(worker, "hydrateLinoSeedText(__meaningFixtures)");
  assert.equal(query("earlier inquiry a held out subject"), "a held out subject");
  worker.__meaningFixtures = { "meanings-fixture.lino": meaning("replacement inquiry") };
  evaluate(worker, "hydrateLinoSeedText(__meaningFixtures)");
  assert.equal(query("replacement inquiry a held out subject"), "a held out subject");
  assert.equal(query("earlier inquiry a held out subject"), "");
});

test("the worker recognizes Japanese alongside existing scripts", async () => {
  for (const [language, prompt] of Object.entries({
    en: "Hello", ru: "Привет", hi: "नमस्ते", zh: "你好", es: "¿Cómo estás?", ja: "漢字の判定",
  })) {
    assert.equal(await host.run("detectLanguage(__prompt)", { __prompt: prompt }), language);
    assert.equal(await host.run("detectLanguageFromRules(__prompt)", { __prompt: prompt }), language);
  }
});

test("Japanese answers and translations use the bundled seeds", { timeout: 15000 }, async () => {
  const worker = createWorkerContext();
  await evaluate(worker, "loadSeed()");
  worker.fetch = async () => { throw new Error("Network disabled for the Japanese regression"); };
  for (const [prompt, intent, answer] of [
    ["こんにちは", "greeting", /こんにちは/u],
    ["あなたは誰ですか？", "identity", /私は formal-ai/u],
    ["方程式を解いて x + 2 = 5", "calculation", /x = 3/u],
    ['"apple" を日本語に翻訳して', "translate_en_to_ja", /りんご/u],
    ['Translate "りんご" to English', "translate_ja_to_en", /apple/u],
  ]) {
    const result = await worker.solve(prompt, [], {}, {}, [], {});
    assert.equal(result.intent, intent, prompt);
    assert.match(result.content, answer, prompt);
  }
});

test("the shipped browser worker detects Japanese and projects a statement in both directions", async () => {
  const { instance } = await WebAssembly.instantiate(fs.readFileSync("js/formal_ai_worker.wasm"));
  const wasm = instance.exports;
  function call(name, text) {
    const bytes = Buffer.from(text);
    new Uint8Array(wasm.memory.buffer, wasm.input_ptr(), bytes.length).set(bytes);
    const length = wasm[name](bytes.length);
    return Buffer.from(wasm.memory.buffer, wasm.output_ptr(), length).toString();
  }
  assert.equal(call("engine_detect_language", "漢字の判定"), "ja");
  assert.equal(call("engine_detect_language", "你好"), "zh");
  const seeds = ["formal-language-projections", "meanings-wikidata"].map((name) =>
    fs.readFileSync("data/seed/" + name + ".lino", "utf8"));
  const natural = "りんごは果物です";
  const formal = "P31(Q89, Q3314483)";
  for (const [surface, from, to, expected] of [[natural, "ja", "", formal], [formal, "fol", "ja", natural]]) {
    const input = [surface, "translate fol", from, to, ...seeds].map(encodeURIComponent).join("\n");
    const result = JSON.parse(call("engine_translate_formal_statement", input));
    assert.equal(result.content, expected);
    assert.ok(result.evidence.includes("meaning:statement:P31(Q89,Q3314483)"));
  }
});
