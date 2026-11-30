// Fact questions resolved through the fact cache, Wikidata and Wiktionary, and
// the software artifact and object-phrase scanner.
// Loaded by ../formal_ai_worker.js.
// Markers that flag the user wants a fresh (uncached) result. Detected in all
// four supported languages plus a couple of common English phrasings.
const FORCE_FRESH_MARKERS = [
  "fresh",
  "no cache",
  "no-cache",
  "without cache",
  "skip cache",
  "ignore cache",
  "refresh",
  "не из кэша",
  "не из кеша",
  "без кэша",
  "без кеша",
  "обнови",
  "свежий ответ",
  "свежие данные",
  "ताज़ा",
  "ताज़े",
  "बिना कैश",
  "नया जवाब",
  "刷新",
  "新鲜",
  "不要缓存",
  "不用缓存",
];

function shouldForceFresh(normalized, prompt) {
  const lowerPrompt = String(prompt || "").toLowerCase();
  return FORCE_FRESH_MARKERS.some(
    (marker) => normalized.includes(marker) || lowerPrompt.includes(marker),
  );
}

// Multilingual relation patterns. Each entry has a list of triggers that, when
// present in the normalized prompt, identify the relation. Subject extraction
// uses the `extract` regexes which capture the subject term verbatim from the
// original (un-normalized) prompt — that preserves Cyrillic/Devanagari/CJK
// scripts that the normalizer otherwise strips.
const FACT_QUESTION_PATTERNS = [
  {
    relation: "capital",
    // English
    extract: [
      /\bcapital\s+(?:city\s+)?of\s+(?:the\s+)?([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /\b([^?.!,;:]+?)['’]s\s+capital\b/i,
      /\bwhich\s+city\s+is\s+(?:the\s+)?capital\s+of\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /\bwhich\s+city\s+is\s+([^?.!,;:]+?)['’]s\s+capital\b/i,
      // Russian: "столица России", "какова столица России",
      // "столицей какой страны является Москва" — only the first form is
      // resolved; the inverted form falls through to other handlers.
      /столица\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /какова\s+столица\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /какая\s+столица\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      // Hindi: "X की राजधानी क्या है"
      /([^?.!,;:]+?)\s+की\s+राजधानी(?:\s+क्या\s+है)?(?:[?.!,;:]|$)/i,
      // Chinese: "X的首都" / "X的首都是什么"
      /([^?。.!!,,;:、]+?)的首都(?:是什么|是哪里|是哪个城市)?(?:[?。.!!,,;:、]|$)/i,
    ],
  },
  {
    relation: "population",
    extract: [
      /\bpopulation\s+of\s+(?:the\s+)?([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /\bhow\s+many\s+people\s+(?:live|are\s+there)\s+in\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /\b([^?.!,;:]+?)['’]s\s+population\b/i,
      /население\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /какое\s+население\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /([^?.!,;:]+?)\s+की\s+(?:जनसंख्या|आबादी)(?:[?.!,;:]|$)/i,
      /([^?。.!!,,;:、]+?)的人口(?:是多少|有多少)?(?:[?。.!!,,;:、]|$)/i,
    ],
  },
  {
    relation: "currency",
    extract: [
      /\bcurrency\s+of\s+(?:the\s+)?([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /\b([^?.!,;:]+?)['’]s\s+currency\b/i,
      /валюта\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /какая\s+валюта\s+в\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /([^?.!,;:]+?)\s+की\s+मुद्रा(?:[?.!,;:]|$)/i,
      /([^?。.!!,,;:、]+?)的(?:货币|貨幣)(?:是什么|是哪种)?(?:[?。.!!,,;:、]|$)/i,
    ],
  },
  {
    relation: "official_language",
    extract: [
      /\bofficial\s+language\s+of\s+(?:the\s+)?([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /\bwhat\s+language\s+(?:do\s+they\s+speak|is\s+spoken)\s+in\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /государственный\s+язык\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /официальный\s+язык\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /([^?.!,;:]+?)\s+की\s+(?:राजभाषा|आधिकारिक\s+भाषा)(?:[?.!,;:]|$)/i,
      /([^?。.!!,,;:、]+?)的(?:官方语言|官方語言)(?:[?。.!!,,;:、]|$)/i,
    ],
  },
  {
    relation: "continent",
    extract: [
      /\bcontinent\s+(?:is\s+)?([^?.!,;:]+?)\s+(?:on|in)\b/i,
      /\bwhich\s+continent\s+is\s+([^?.!,;:]+?)\s+(?:on|in)\b/i,
      /на\s+каком\s+континенте\s+(?:находится|расположена|расположен)\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /([^?.!,;:]+?)\s+किस\s+महाद्वीप\s+में\s+है(?:[?.!,;:]|$)/i,
      /([^?。.!!,,;:、]+?)在哪个(?:大洲|洲)(?:[?。.!!,,;:、]|$)/i,
    ],
  },
  {
    relation: "author_of_book",
    extract: [
      /\bwho\s+wrote\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /\bwho\s+is\s+(?:the\s+)?author\s+of\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /\b(?:author|writer)\s+of\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /\bwho\s+was\s+([^?.!,;:]+?)\s+written\s+by\b/i,
      /кто\s+написал\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /кто\s+автор\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /автор\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /([^?.!,;:]+?)\s+के\s+लेखक\s+कौन(?:\s+हैं|\s+है)?(?:[?.!,;:]|$)/i,
      /([^?.!,;:]+?)\s+किसने\s+लिख(?:ा|ी)(?:[?.!,;:]|$)/i,
      /किसने\s+लिख(?:ा|ी)\s+([^?.!,;:]+?)(?:[?.!,;:]|$)/i,
      /([^?。.!!,,;:、]+?)的作者(?:是谁|是誰)?(?:[?。.!!,,;:、]|$)/i,
      /([^?。.!!,,;:、]+?)(?:是谁|是誰)写的(?:[?。.!!,,;:、]|$)/i,
      /(?:谁|誰)写(?:了)?([^?。.!!,,;:、]+?)(?:[?。.!!,,;:、]|$)/i,
    ],
  },
];

// Words/phrases that should be stripped from a captured subject before we
// hand it off to Wikidata. These are not part of the entity name — they leak
// from question prefixes the regex didn't consume (e.g. "the country called
// France" → "France"). Order matters: longer prefixes first.
const SUBJECT_TRIM_PREFIXES = [
  "the country called ",
  "the country ",
  "country ",
  "the city of ",
  "the city ",
  "city of ",
  "country called ",
  "republic of ",
  "kingdom of ",
  "is ",
  "in ",
  "of the ",
  "of ",
  "страна ",
  "страны ",
  "стране ",
  "страну ",
];

function trimSubjectTerm(raw) {
  let value = String(raw || "")
    .replace(/[«»"'`“”„‟‹›]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  let changed = true;
  while (changed) {
    changed = false;
    const lower = value.toLowerCase();
    for (const prefix of SUBJECT_TRIM_PREFIXES) {
      if (lower.startsWith(prefix)) {
        value = value.slice(prefix.length).trim();
        changed = true;
        break;
      }
    }
  }
  return value;
}

function parseFactQuestion(prompt, normalized) {
  const text = String(prompt || "");
  if (!text.trim()) return null;
  for (const pattern of FACT_QUESTION_PATTERNS) {
    for (const regex of pattern.extract) {
      const match = regex.exec(text);
      if (!match) continue;
      const subjectTerm = trimSubjectTerm(match[1]);
      if (!subjectTerm) continue;
      // Reject single-letter or pure-punctuation captures so we don't fire
      // on noise like "x." or "?".
      if (subjectTerm.length < 2 && !/[Ѐ-鿿]/.test(subjectTerm)) {
        continue;
      }
      return {
        relation: pattern.relation,
        subjectTerm,
        language: detectLanguage(prompt),
        forceFresh: shouldForceFresh(normalized, prompt),
      };
    }
  }
  const generic = factLiveQuestion(prompt);
  return generic ? { ...generic, language: detectLanguage(prompt), forceFresh: shouldForceFresh(normalized, prompt) } : null;
}

// In-memory cache. Keyed by `relation:subject_normalized:language`. The TTL
// matches the user-requested 1 week. It starts empty.
const FACT_QUERY_CACHE = new Map();
const FACT_QUERY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function factCacheKey(relation, subjectTerm, language) {
  return [
    String(relation || "").toLowerCase(),
    String(subjectTerm || "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim(),
    String(language || "en").toLowerCase(),
  ].join(":");
}

function factCacheGet(relation, subjectTerm, language) {
  const key = factCacheKey(relation, subjectTerm, language);
  const entry = FACT_QUERY_CACHE.get(key);
  if (!entry) return null;
  if (
    entry.expiresAt &&
    typeof entry.expiresAt === "number" &&
    entry.expiresAt < Date.now()
  ) {
    FACT_QUERY_CACHE.delete(key);
    return null;
  }
  return entry;
}

function factCachePut(relation, subjectTerm, language, value) {
  const key = factCacheKey(relation, subjectTerm, language);
  const ttl = typeof value.ttlMs === "number" ? value.ttlMs : FACT_QUERY_TTL_MS;
  const entry = Object.assign({}, value, {
    expiresAt: Date.now() + ttl,
  });
  FACT_QUERY_CACHE.set(key, entry);
  return entry;
}

/**
 * The seeded facts of one subject, grouped by relation (first record wins).
 * @param {string} qid
 * @param {string} language
 * @returns {Map<string, {value: string, label: string, record: object}>}
 */
function factRelationsFor(qid, language) {
  const relations = new Map();
  for (const record of Array.isArray(FACTS) ? FACTS : []) {
    if (record.subjectQid !== qid || !record.relation || relations.has(record.relation)) continue;
    const localized = localizedFactFor(record, language) || {};
    relations.set(record.relation, {
      value: localized.valueLabel || record.valueLabel || "",
      label: localized.subjectLabel || record.subjectLabel || "",
      record,
    });
  }
  return relations;
}

/**
 * The display label of a resolved subject.
 * @param {Map<string, object>} facts
 * @param {{surface: string}} subject
 * @returns {string}
 */
function factSubjectDisplay(facts, subject) {
  const first = facts.values().next().value;
  return (first && first.label) || subject.surface;
}

async function tryLiveFactComparison(prompt, normalized, preferences) {
  const sides = factComparisonSubjects(normalized);
  if (!sides || preferences?.externalServiceMediawikiFamily === false) return null;
  const language = detectLanguage(prompt);
  const bindings = meaningsWithRole("fact_relation")
    .map(({ slug }) => [slug, factRelationBinding(slug).property])
    .filter(([, property]) => /^P[0-9]+$/.test(property));
  async function resolve(term) {
    const source = await wikidataFactCandidates(term, language, preferences, false);
    if (!source) return null;
    const candidates = source.candidates.map(({ subject, entity }) => ({
      subject,
      entity,
      claims: bindings.map(([relation, property]) => [relation, wikidataFactClaims(entity, property)])
        .filter(([, claims]) => claims.length),
    })).filter(({ claims }) => claims.length);
    if (candidates.length !== 1) return null;
    const [{ subject, entity, claims }] = candidates;
    const facts = new Map();
    const references = new Set();
    for (const [relation, records] of claims) {
      const fact = await realizeWikidataFact({ relation, subjectTerm: term, language }, { subject, entity, claims: records }, source);
      if (fact) {
        facts.set(relation, { label: fact.subjectLabel, value: fact.valueLabel });
        if (fact.source) references.add(`source:${humanizeUrl(fact.source)}`);
      }
    }
    if (!facts.size) return null;
    for (const { url, sha256 } of source.captures) references.add(`source:http:${url} sha256=${sha256}`);
    return { subject, facts, references };
  }
  const left = await resolve(sides.left);
  const right = await resolve(sides.right);
  if (left && right) {
    if (left.subject.qid === right.subject.qid) return null;
    return renderFactComparison(language, { left: left.subject, right: right.subject }, left.facts, right.facts,
      [...new Set([...left.references, ...right.references])]);
  }
  const known = left || right;
  return known ? renderFactComparisonGap(prompt, language, known.subject, left ? sides.right : sides.left,
    known.facts, [...known.references]) : null;
}

async function factCaptureJson(url, options, captures) {
  const capture = await sourceWalkFetchCapture(url, options);
  if (!capture.ok) return null;
  try {
    const parsed = JSON.parse(capture.text);
    captures.push({ url: capture.url, sha256: capture.sha256 });
    return parsed;
  } catch (_error) {
    return null;
  }
}

async function wikidataSearchEntities(term, language, options, captures) {
  const languages = new Set([language, "en"]);
  for (const lang of languages) {
    if (!lang) continue;
    const url = `${WIKIDATA_API}?action=wbsearchentities&format=json&origin=*&type=item&limit=5&language=${encodeURIComponent(
      lang,
    )}&search=${encodeURIComponent(term)}`;
    const data = await factCaptureJson(url, options, captures);
    if (!Array.isArray(data?.search)) continue;
    const matches = new Map();
    for (const hit of data.search.slice(0, 5)) {
      if (/^Q[0-9]+$/.test(hit?.id) && wikidataHitMatchesTerm(hit, term, factSubjectSearchKey)) {
        matches.set(hit.id, { qid: hit.id, label: hit.label || term });
      }
    }
    if (matches.size) return [...matches.values()];
  }
  return [];
}

function wikidataConceptUrl(hit) {
  const id = hit && hit.id ? String(hit.id) : "";
  if (id) return `https://www.wikidata.org/wiki/${encodeURIComponent(id)}`;
  const conceptUri = hit && hit.concepturi ? String(hit.concepturi) : "";
  const qid = conceptUri.match(/Q\d+/);
  if (qid) return `https://www.wikidata.org/wiki/${qid[0]}`;
  return "https://www.wikidata.org/wiki/Wikidata:Main_Page";
}

function wikidataHitMatchesTerm(hit, term, normalize = normalizeLookupText) {
  const target = normalize(term);
  if (!target || !hit) return false;
  const candidates = [
    hit.label,
    hit.title,
    hit.match && hit.match.text,
    hit.display && hit.display.label && hit.display.label.value,
  ];
  if (Array.isArray(hit.aliases)) {
    candidates.push(...hit.aliases);
  }
  return candidates.some((candidate) => normalize(candidate) === target);
}

async function fetchWikidataConceptSummary(term, language) {
  if (typeof fetch !== "function") return null;
  const ordered = [language, "en"].filter(
    (value, index, array) => value && array.indexOf(value) === index,
  );
  for (const lang of ordered) {
    const url = `${WIKIDATA_API}?action=wbsearchentities&format=json&origin=*&type=item&limit=5&language=${encodeURIComponent(
      lang,
    )}&search=${encodeURIComponent(term)}`;
    try {
      const response = await fetch(url, {
        headers: {
          accept: "application/json",
          "api-user-agent":
            "formal-ai-demo (https://github.com/link-assistant/formal-ai)",
        },
      });
      if (!response || !response.ok) continue;
      const data = await response.json();
      const hits = data && Array.isArray(data.search) ? data.search : [];
      const hit = hits.find((candidate) =>
        wikidataHitMatchesTerm(candidate, term),
      );
      if (!hit) continue;
      const display = hit.display || {};
      return {
        sourceKind: "wikidata",
        qid: hit.id || "",
        title:
          (display.label && display.label.value) ||
          hit.label ||
          (hit.match && hit.match.text) ||
          term,
        description:
          (display.description && display.description.value) ||
          hit.description ||
          "",
        url: wikidataConceptUrl(hit),
        language: lang,
      };
    } catch (_error) {
      // Try the next Wikidata language.
    }
  }
  return null;
}

function wiktionaryFallbackDescription(title, language) {
  if (language === "ru") {
    return `В Wiktionary есть словарная статья «${title}».`;
  }
  if (language === "zh") {
    return `Wiktionary 有“${title}”这个词条。`;
  }
  if (language === "hi") {
    return `Wiktionary में "${title}" के लिए शब्दकोश प्रविष्टि है।`;
  }
  return `Wiktionary has a dictionary entry for "${title}".`;
}

async function fetchWiktionaryEntry(term, language) {
  if (typeof fetch !== "function") return null;
  const ordered = [language, "en"].filter(
    (value, index, array) => value && array.indexOf(value) === index,
  );
  const target = normalizeLookupText(term);
  for (const lang of ordered) {
    const base = WIKTIONARY_SEARCH_HOSTS[lang] || WIKTIONARY_SEARCH_HOSTS.en;
    const url = `${base}?action=opensearch&search=${encodeURIComponent(
      term,
    )}&limit=5&format=json&origin=*`;
    try {
      const response = await fetch(url, {
        headers: {
          accept: "application/json",
          "api-user-agent":
            "formal-ai-demo (https://github.com/link-assistant/formal-ai)",
        },
      });
      if (!response || !response.ok) continue;
      const data = await response.json();
      if (!Array.isArray(data) || !Array.isArray(data[1])) continue;
      const titles = data[1];
      const descriptions = Array.isArray(data[2]) ? data[2] : [];
      const urls = Array.isArray(data[3]) ? data[3] : [];
      const index = titles.findIndex(
        (title) => normalizeLookupText(title) === target,
      );
      if (index < 0) continue;
      const title = titles[index] || term;
      return {
        sourceKind: "wiktionary",
        title,
        description:
          descriptions[index] || wiktionaryFallbackDescription(title, lang),
        url:
          urls[index] ||
          `https://${lang}.wiktionary.org/wiki/${encodeURIComponent(title)}`,
        language: lang,
      };
    } catch (_error) {
      // Try the next Wiktionary language.
    }
  }
  return null;
}

function renderExternalLookupContent(result, requestedTerm) {
  const humanUrl = humanizeUrl(result.url);
  const title = result.title || requestedTerm;
  const heading =
    requestedTerm && normalizeLookupText(requestedTerm) !== normalizeLookupText(title)
      ? `${requestedTerm}: ${title}`
      : title;
  const description = String(result.description || "").trim();
  const body = description ? `${heading}: ${description}` : `${heading}.`;
  return `${body}\n\nSource: [${humanUrl}](${result.url}) (${result.sourceKind}).`;
}

function externalLookupResponse(result, requestedTerm, rejectedSummary) {
  const humanUrl = humanizeUrl(result.url);
  const evidence = [
    `${result.sourceKind}_lookup:${result.qid || result.title}`,
    `source:${humanUrl}`,
    `language:${result.language}`,
  ];
  if (result.qid) evidence.push(`wikidata:${result.qid}`);
  if (rejectedSummary && rejectedSummary.title) {
    evidence.push(`wikipedia_lookup:rejected:${rejectedSummary.title}`);
  }
  return {
    intent: `${result.sourceKind}_lookup`,
    content: renderExternalLookupContent(result, requestedTerm),
    confidence: result.sourceKind === "wikidata" ? 0.82 : 0.75,
    evidence,
  };
}

async function tryTermKnowledgeFallback(term, language, rejectedSummary) {
  const wikidata = await fetchWikidataConceptSummary(term, language);
  if (wikidata) {
    return externalLookupResponse(wikidata, term, rejectedSummary);
  }
  const wiktionary = await fetchWiktionaryEntry(term, language);
  if (wiktionary) {
    return externalLookupResponse(wiktionary, term, rejectedSummary);
  }
  return null;
}

async function wikidataFactEntity(qid, language, includeClaims, options, captures) {
  if (!/^Q[0-9]+$/.test(qid)) return null;
  const fields = includeClaims ? "claims%7Clabels%7Csitelinks" : "labels%7Csitelinks";
  const url = `${WIKIDATA_API}?action=wbgetentities&format=json&origin=*&ids=${encodeURIComponent(
    qid,
  )}&props=${fields}&languages=${encodeURIComponent(language)}%7Cen%7Cmul`;
  const data = await factCaptureJson(url, options, captures);
  return data?.entities?.[qid] || null;
}

function factEntityLabel(entity, language) {
  return (entity?.labels?.[language] || entity?.labels?.en || entity?.labels?.mul)?.value || "";
}

function wikidataFactClaims(entity, property) {
  const claims = entity?.claims?.[property];
  if (!Array.isArray(claims)) return [];
  for (const rank of ["preferred", "normal"]) {
    const ranked = claims.filter((candidate) => (candidate.rank || "normal") === rank &&
      (candidate.mainsnak?.snaktype || "value") === "value" && wikidataValue(candidate.mainsnak?.datavalue?.value));
    if (ranked.length) return ranked;
  }
  return [];
}

function factQueryEvidence(record, language) {
  const evidence = [
    `fact_query:relation:${record.relation}`,
    `fact_query:subject:${record.subjectLabel || record.subjectTerm}`,
    `language:${language}`,
  ];
  if (record.subjectQid) evidence.push(`wikidata:${record.subjectQid}`);
  if (record.valueQid) evidence.push(`wikidata:${record.valueQid}`);
  if (record.source) evidence.push(`source:${humanizeUrl(record.source)}`);
  for (const capture of record.captures || []) evidence.push(`source:http:${capture.url} sha256=${capture.sha256}`);
  if (record.fromSeed) evidence.push("fact_query:cache:seed");
  else if (record.fromCache) evidence.push("fact_query:cache:hit");
  else evidence.push("fact_query:cache:miss");
  return evidence;
}

function wikidataValue(value) {
  if (typeof value === "string" && value.trim()) return { label: value };
  if (/^Q[0-9]+$/.test(value?.id)) return { qid: value.id };
  if (/^[+-]?[0-9]+(?:\.[0-9]+)?$/.test(value?.amount)) {
    const label = value.amount.replace(/^\+/, "");
    if (!value.unit || value.unit === "1") return { label };
    const unit = /^https?:\/\/www\.wikidata\.org\/entity\/(Q[0-9]+)$/u.exec(value.unit);
    return unit ? { label, qid: unit[1] } : null;
  }
  const time = /^([+-][0-9]{4,})-([0-9]{2})-([0-9]{2})T/.exec(value?.time || "");
  if (time && value.precision >= 9 && value.calendarmodel?.endsWith("/Q1985727")) {
    const [, signedYear, month, day] = time;
    const year = signedYear.replace(/^\+/, "");
    const fields = [year, month, day];
    return { date: true, year, label: fields.slice(0, Math.min(value.precision - 8, fields.length)).join("-") };
  }
  return null;
}

function hindiFactSearchSpelling(term) {
  return term.normalize("NFD").replace(/\u093c/gu, "").replace(/ऑ/gu, "आ").replace(/ॉ/gu, "ा").normalize("NFC");
}

function factSubjectSearchKey(term) {
  return hindiFactSearchSpelling(normalizeLookupText(term));
}

function alternativeFactSubjectSpellings(term, language) {
  if (language === "hi") return [hindiFactSearchSpelling(term)];
  if (language !== "ru") return [];
  // A feminine name can be inflected in the question.
  const nominate = (word) => word.replace(/^([а-яё]{2,})([ую])$/iu,
    (_, stem, ending) => stem + (ending.toLowerCase() === "у" ? "а" : "я"));
  const [head, ...tail] = term.split(/\s+/u);
  return [[nominate(head), ...tail].join(" "), [head, ...tail].map(nominate).join(" ")];
}

async function wikidataFactCandidates(subjectTerm, language, preferences, forceFresh, log) {
  if (preferences?.externalServiceMediawikiFamily === false) return null;
  const options = {
    online: preferences?.offline !== true && preferences?.allowNetwork !== false,
    bounded: true,
    maxAgeSeconds: forceFresh ? -1 : FACT_QUERY_TTL_MS / 1000,
  };
  const captures = [];
  if (log) log.push(`fact_query:wbsearchentities:request:${subjectTerm}`);
  let hits = await wikidataSearchEntities(subjectTerm, language, options, captures);
  const terms = new Set(alternativeFactSubjectSpellings(subjectTerm, language));
  terms.delete(subjectTerm);
  for (const term of terms) {
    if (hits.length) break;
    hits = await wikidataSearchEntities(term, language, options, captures);
  }
  if (!hits.length && log) log.push("fact_query:wbsearchentities:no_match");
  const candidates = [];
  for (const subject of hits) {
    const entity = await wikidataFactEntity(subject.qid, language, true, options, captures);
    if (!entity) return null;
    candidates.push({ subject, entity });
  }
  return { candidates, captures, options };
}

async function resolveFactQueryViaWikidata(query, log, preferences) {
  const { property } = factRelationBinding(query.relation);
  if (!/^P[0-9]+$/.test(property)) return null;
  const source = await wikidataFactCandidates(query.subjectTerm, query.language, preferences, query.forceFresh, log);
  if (!source?.candidates.length) return null;
  const matching = source.candidates
    .map((candidate) => ({ ...candidate, claims: wikidataFactClaims(candidate.entity, property) }))
    .filter((candidate) => candidate.claims.length);
  if (matching.length !== 1) {
    if (log) log.push(matching.length ? "fact_query:wbgetentities:ambiguous_subject" : "fact_query:wbgetentities:no_claim");
    return null;
  }
  return realizeWikidataFact(query, matching[0], source, log);
}

async function realizeWikidataFact(query, { subject, entity, claims }, { options, captures }, log) {
  if (log) log.push(`fact_query:wbsearchentities:resolved:${subject.qid}`);
  const [first, ...alternatives] = claims;
  const value = wikidataValue(first.mainsnak.datavalue.value);
  const { yearOnly } = factRelationBinding(query.relation);
  const dates = value.date
    ? Array.from(new Set([value, ...alternatives.map((claim) => wikidataValue(claim.mainsnak.datavalue.value))]
      .filter((candidate) => candidate.date).map((candidate) => yearOnly ? candidate.year : candidate.label))).sort()
    : [];
  const valueQid = value.qid || "";
  let valueLabel = dates.length ? dates.join(", ") : value.label;
  if (valueQid) {
    if (log) log.push(`fact_query:label_resolve:request:${valueQid}`);
    const valueEntity = await wikidataFactEntity(valueQid, query.language, false, options, captures);
    const label = factEntityLabel(valueEntity, query.language);
    valueLabel = label ? [value.label, label].filter(Boolean).join(" ") : "";
    if (log) log.push(valueLabel ? `fact_query:label_resolve:${valueLabel}` : "fact_query:label_resolve:miss");
  } else if (log) {
    log.push(`fact_query:literal:${valueLabel}`);
  }
  if (!valueLabel) return null;
  const subjectLabel = factEntityLabel(entity, query.language) || subject.label;
  return {
    relation: query.relation,
    subjectTerm: query.subjectTerm,
    subjectLabel,
    subjectQid: subject.qid,
    valueLabel,
    valueQid,
    ...factLiveSummary(query, subject.qid, subjectLabel, dates.length > 1 ? null : first, valueLabel),
    sourceKind: "wikidata",
    captures,
    language: query.language,
    fromCache: false,
    fromSeed: false,
  };
}

async function tryFactQuery(prompt, normalized, preferences) {
  const query = parseFactQuestion(prompt, normalized);
  if (!query || preferences?.externalServiceMediawikiFamily === false) return null;

  // Trace events: every step of the reasoning pipeline is recorded so the
  // browser memory log shows the structured query, the cache decision, and
  // any Wikidata calls.
  const trace = [];
  trace.push(`fact_query:request:${prompt}`);
  trace.push(`fact_query:relation:${query.relation}`);
  trace.push(`fact_query:subject:${query.subjectTerm}`);
  trace.push(`fact_query:language:${query.language}`);
  if (query.forceFresh) trace.push("fact_query:force_fresh");

  // Stage 1: cache check (skipped when the user asked for fresh data).
  if (!query.forceFresh) {
    trace.push("fact_query:cache:check");
    // Issue #1172 R2: a seeded record answers only through the subject gate.
    const seeded = seededFactQueryAnswer(query, prompt, trace);
    if (seeded) return seeded;
    const cached = factCacheGet(query.relation, query.subjectTerm, query.language);
    if (cached && !cached.fromSeed) {
      trace.push(`fact_query:cache:hit:${cached.fromSeed ? "seed" : "runtime"}`);
      const evidence = factQueryEvidence(
        Object.assign({}, cached, { fromCache: true }),
        query.language,
      );
      return {
        intent: "fact_query",
        content: cached.summary,
        confidence: 0.92,
        evidence,
        trace,
        formalizedObject: cached.subjectQid || "",
      };
    }
    trace.push("fact_query:cache:miss");
  } else {
    trace.push("fact_query:cache:bypass");
  }

  // Stage 2: Wikidata resolution.
  let resolved = await resolveFactQueryViaWikidata(query, trace, preferences);
  if (!resolved) {
    const subject = normalizePrompt(query.subjectTerm);
    const alternatives = factLiveQuestions(prompt).filter((candidate) =>
      candidate.relation !== query.relation && candidate.subjectTerm === subject);
    for (const { relation } of alternatives) {
      resolved = await resolveFactQueryViaWikidata({ ...query, relation }, trace, preferences);
      if (resolved) break;
    }
  }
  if (!resolved) {
    trace.push("fact_query:wikidata:no_match");
    return null;
  }

  // Stage 3: cache the resolution.
  factCachePut(query.relation, query.subjectTerm, query.language, resolved);
  trace.push(`fact_query:cache:store:${factCacheKey(
    query.relation,
    query.subjectTerm,
    query.language,
  )}`);

  trace.push(`fact_query:response:${resolved.summary}`);
  return {
    intent: "fact_query",
    content: resolved.summary,
    confidence: 0.92,
    evidence: factQueryEvidence(resolved, query.language),
    trace,
    formalizedObject: resolved.subjectQid || "",
  };
}

async function tryWikipediaLookup(prompt, language, preferences) {
  if (preferences?.offline === true || preferences?.allowNetwork === false || preferences?.externalServiceMediawikiFamily === false) return null;
  const query = extractConceptQuery(prompt);
  if (!query) return null;
  // Avoid hitting the network for terms that already resolved in CONCEPTS;
  // that path is handled by `tryConceptLookup`. We try the full
  // `(term, context)` query first so that "what is iir in ml" doesn't waste
  // a network call when a context-aware record exists.
  if (lookupConceptQuery(query)) return null;
  // Pass the original-case term to Wikipedia: non-Latin scripts (e.g. Cyrillic
  // for "Илон Маск") require correct capitalization in the REST URL because
  // ru.wikipedia.org does not redirect the all-lowercase slug.
  const wikiTerm = query.termOriginal || query.term;
  const wikiContext = query.contextOriginal || query.context;
  const summary = await fetchWikipediaSummary(wikiTerm, language, wikiContext, {
    includeDefinitionDisambiguation: !wikiContext,
  });
  if (!summary) {
    return tryTermKnowledgeFallback(wikiTerm, language, null);
  }
  const isClosestMatch = isClosestWikipediaMatch(summary);
  const requiresPlausibleSearchMatch =
    isClosestMatch || summary.matchKind === "context_search";
  if (
    requiresPlausibleSearchMatch &&
    !isPlausibleWikipediaSearchMatch(summary, wikiTerm)
  ) {
    const fallback = await tryTermKnowledgeFallback(wikiTerm, language, summary);
    if (fallback) return fallback;
    return null;
  }
  const guessProbability = numericPreference(
    preferences && preferences.guessProbability,
    0.8,
    0,
    1,
  );
  const humanUrl = humanizeUrl(summary.url);
  const evidence = [
    `wikipedia_lookup:${summary.title}`,
    `source:${humanUrl}`,
    `language:${summary.language}`,
  ];
  if (wikiContext) evidence.push(`wikipedia_lookup:context:${wikiContext}`);
  if (isClosestMatch) {
    evidence.push(`wikipedia_lookup:closest_match:${summary.title}`);
  }
  if (summary.matchKind === "disambiguation") {
    const entryCount = Array.isArray(summary.disambiguationEntries)
      ? summary.disambiguationEntries.length
      : 0;
    evidence.push(`wikipedia_lookup:disambiguation:${summary.title}`);
    evidence.push(`wikipedia_lookup:disambiguation_entries:${entryCount}`);
    return {
      intent: "wikipedia_lookup",
      content: wikipediaDisambiguationMessage(summary, language),
      confidence: 0.84,
      evidence,
    };
  }
  if (isClosestMatch && guessProbability < 0.5) {
    evidence.push("ambiguity:ask");
    return {
      intent: "clarification",
      content: wikipediaClarificationMessage(summary, language),
      confidence: 0.65,
      evidence,
    };
  }
  // Issue #1654: cite in the dialog language; close the gap MediaWiki leaves where it drops a parenthetical ("кенгуру , —").
  const extract = String(summary.extract || "").replace(/\s+([,.;:!?，。；：！？、])/gu, "$1");
  const bodyLines = [`${summary.title}: ${extract}\n\n${crateModule("crate/seed.mjs").localizedResponse("web-research-source-label", language)}: [${humanUrl}](${summary.url}) (wikipedia).`];
  if (isClosestMatch) {
    bodyLines.push(closestMatchNote(summary, language));
    evidence.push("ambiguity:guess");
  }
  return {
    intent: "wikipedia_lookup",
    content: bodyLines.join("\n\n"),
    confidence: 0.85,
    evidence,
  };
}

async function tryWikipediaArticleQuestion(prompt, language, preferences) {
  if (preferences?.offline === true || preferences?.allowNetwork === false || preferences?.externalServiceMediawikiFamily === false) return null;
  const term = extractWikipediaArticleQuestionTerm(prompt);
  if (!term) return null;
  const query = refineWikipediaArticleQuestionLookup(term, language);
  if (!query.exactTerm) return null;

  const exactSummary = await fetchWikipediaSummary(query.exactTerm, language, null);
  let summary = exactSummary;
  const exactMatch = exactSummary && exactSummary.matchKind === "direct";
  if (!exactMatch && (query.lookupTerm !== query.exactTerm || query.contextOriginal)) {
    const refinedSummary = await fetchWikipediaSummary(
      query.lookupTerm,
      language,
      query.contextOriginal,
    );
    if (refinedSummary) summary = refinedSummary;
  }
  if (!summary) {
    return tryTermKnowledgeFallback(query.exactTerm, language, null);
  }
  if (!exactMatch && !isArticleQuestionWikipediaMatch(summary, query)) {
    const fallback = await tryTermKnowledgeFallback(
      query.exactTerm,
      language,
      summary,
    );
    if (fallback) return fallback;
    return null;
  }

  const guessProbability = numericPreference(
    preferences && preferences.guessProbability,
    0.8,
    0,
    1,
  );
  const humanUrl = humanizeUrl(summary.url);
  const evidence = [
    `wikipedia_article_question:${query.exactTerm}`,
    `source:${humanUrl}`,
    `language:${summary.language}`,
  ];
  if (query.lookupTerm !== query.exactTerm) {
    evidence.push(`wikipedia_article_question:lookup:${query.lookupTerm}`);
  }
  if (query.contextOriginal) {
    evidence.push(`wikipedia_article_question:context:${query.contextOriginal}`);
  }
  if (exactMatch) {
    evidence.push("wikipedia_article_question:exact");
  } else {
    evidence.push(`wikipedia_article_question:closest_match:${summary.title}`);
  }
  if (!exactMatch && guessProbability < 0.5) {
    evidence.push("ambiguity:ask");
    return {
      intent: "wikipedia_article_question",
      content: wikipediaClarificationMessage(summary, language),
      confidence: 0.65,
      evidence,
    };
  }
  if (!exactMatch) evidence.push("ambiguity:guess");
  return {
    intent: "wikipedia_article_question",
    content: wikipediaArticleQuestionMessage(summary, query, language, exactMatch),
    confidence: exactMatch ? 0.88 : 0.82,
    evidence,
    query: query.exactTerm,
    formalizedObject: summary.title,
  };
}

// Issue #386 software-authoring roles — mirror ROLE_SOFTWARE_AUTHORING_ACTION
// and ROLE_SOFTWARE_ARTIFACT_KIND in src/seed/meanings.rs. The surface words (in
// every supported language) live in data/seed/meanings.lino and
// data/seed/meanings-software-project.lino (loaded into MEANINGS_LINO);
// this module names no word in any single language.
const ROLE_SOFTWARE_AUTHORING_ACTION = "software_authoring_action";
const ROLE_SOFTWARE_ARTIFACT_KIND = "software_artifact_kind";
const ROLE_SOFTWARE_REQUIREMENT_CATEGORY = "software_requirement_category";
// Issue #386 software-delivery / language / game-tracker / approval roles —
// mirror the matching ROLE_* consts in src/seed/meanings.rs. Their surface
// words (every supported language) live in
// data/seed/meanings-software-project.lino (loaded into MEANINGS_LINO);
// this module names no word in any single language.
const ROLE_SOFTWARE_FEATURE = "software_feature";
const ROLE_SOFTWARE_DELIVERY_MODE = "software_delivery_mode";
const ROLE_SOFTWARE_IMPLEMENTATION_LANGUAGE = "software_implementation_language";
const ROLE_GAME_TRACKER_DOMAIN = "game_tracker_domain";
const ROLE_GAME_TRACKER_MECHANIC = "game_tracker_mechanic";
const ROLE_SOFTWARE_STEP_GRANULARITY = "software_step_granularity";
const ROLE_SOFTWARE_BASH_COMMAND = "software_bash_command";
const ROLE_SOFTWARE_APPROVAL_TRIGGER = "software_approval_trigger";

// Map a software-requirement-category meaning slug to its canonical category
// label. Mirrors requirement_category_label in
// src/solver_handlers/software_project.rs: recognition words live in the
// lexicon; the canonical category label lives here. A slug absent here is
// skipped rather than mislabelled.
const SOFTWARE_REQUIREMENT_CATEGORY_LABELS = {
  requirement_state_tracking: "state_tracking",
  requirement_data_exchange: "data_exchange",
  requirement_automation: "automation",
  requirement_validation: "validation",
  requirement_integration: "integration",
  requirement_user_interface: "user_interface",
  requirement_project_behavior: "project_behavior",
};

// Map a software_delivery_mode meaning slug to its canonical delivery-mode
// label. Mirrors DeliveryMode::from_slug in
// src/solver_handlers/software_project.rs: the lexicon owns the surface words;
// this resolver owns the slug→label mapping. The default (code_generation) has
// no slug — it is the fallback when no mode meaning is evidenced.
const SOFTWARE_DELIVERY_MODE_LABELS = {
  delivery_manual_instructions: "manual_instructions",
  delivery_immediate_execution: "immediate_execution",
  delivery_script_generation: "script_generation",
};

// Map a software_implementation_language meaning slug to its canonical target
// label. Mirrors implementation_language_from_slug in
// src/solver_handlers/software_project.rs. The default (typescript) has no slug.
const SOFTWARE_IMPLEMENTATION_LANGUAGE_LABELS = {
  language_python: "python",
  language_rust: "rust",
  language_javascript: "javascript",
};

// Map a software-artifact-kind meaning slug to its canonical English label.
// Mirrors artifact_label in src/solver_handlers/software_project.rs: the lexicon
// owns the surface words a prompt is matched against (every language); this
// resolver owns only the stable slug→label mapping. A slug absent here is
// skipped rather than mislabelled.
const SOFTWARE_ARTIFACT_LABELS = {
  artifact_browser_extension: "browser extension",
  artifact_command_line_tool: "command-line tool",
  artifact_github_action: "action",
  artifact_mobile_app: "mobile app",
  artifact_web_app: "web app",
  artifact_application: "application",
  artifact_extension: "extension",
  artifact_dashboard: "dashboard",
  artifact_scraper: "scraper",
  artifact_library: "library",
  artifact_website: "website",
  artifact_plugin: "plugin",
  artifact_service: "service",
  artifact_bot: "bot",
  artifact_app: "app",
  artifact_api: "API",
  artifact_sdk: "SDK",
  artifact_tool: "tool",
  artifact_mod: "mod",
};

// [surface, label] recognition table, sourced from the lexicon in declaration
// order. Mirrors artifact_surface_table in
// src/solver_handlers/software_project.rs.
function softwareArtifactTable() {
  const table = [];
  for (const meaning of meaningsWithRole(ROLE_SOFTWARE_ARTIFACT_KIND)) {
    const label = SOFTWARE_ARTIFACT_LABELS[meaning.slug];
    if (!label) continue;
    for (const surface of meaning.words) table.push([surface, label]);
  }
  return table;
}

// [surface, action-slug] recognition table for software-authoring verbs. The
// matched slug is stored verbatim as the request's `action`, so the verb is
// recognised in every language it is lexicalised in. Mirrors
// action_surface_table in src/solver_handlers/software_project.rs.
function softwareActionTable() {
  const table = [];
  for (const meaning of meaningsWithRole(ROLE_SOFTWARE_AUTHORING_ACTION)) {
    for (const surface of meaning.words) table.push([surface, meaning.slug]);
  }
  return table;
}

// Whether `character` is a "word character" for the recognition scan:
// alphanumeric but not CJK. Mirrors is_word_character in
// src/solver_handlers/software_project.rs — CJK scripts have no inter-word
// spaces so they match as substrings, while Latin/Cyrillic/Devanagari keep
// whole-token boundaries so a short surface like `апи` never matches inside
// `напиши`.
function isSoftwareWordCharacter(character) {
  return /[\p{Alphabetic}\p{Number}]/u.test(character) && !containsCjk(character);
}

function isSoftwareStartBoundary(value, index) {
  if (index === 0) return true;
  return !isSoftwareWordCharacter(value[index - 1]);
}

function isSoftwareEndBoundary(value, index) {
  if (index >= value.length) return true;
  return !isSoftwareWordCharacter(value[index]);
}

// Position-major scan: the surface appearing earliest in `normalized` wins,
// ties at one position broken by table order (prefix collisions like app vs
// application are resolved by the end-boundary check, not order). Returns the
// matched { surface, payload } or null. Mirrors scan_match in
// src/solver_handlers/software_project.rs.
function scanSoftwareSurface(normalized, table) {
  const text = String(normalized || "");
  for (let index = 0; index < text.length; index += 1) {
    if (!isSoftwareStartBoundary(text, index)) continue;
    for (const [surface, payload] of table) {
      if (surface && text.startsWith(surface, index)) {
        if (isSoftwareEndBoundary(text, index + surface.length)) {
          return { surface, payload };
        }
      }
    }
  }
  return null;
}

// Words that close the object noun phrase of an authoring verb. The artifact
// kind must be the *head* of the object phrase the verb governs, never an
// incidental surface word in a modifier or subordinate clause, so the phrase
// ends at the first of these: prepositions and conjunctions that open
// postmodifiers and relative clauses ("a browser extension **that** blocks
// ads", "a command line tool **with** shell commands", "a web app **for**
// tracking workouts"), subject pronouns that start a new clause, and the
// politeness marker. Russian and Hindi equivalents follow the same rule in
// their own scripts. Issue #1175: "Write a regular expression that matches a
// US ZIP code with an optional 4-digit extension" must not become a
// software-project request for an *extension* — there `extension` modifies
// `ZIP code`; the head of what is written is "regular expression".
// Mirrors OBJECT_PHRASE_BOUNDARY_TOKENS in
// src/solver_handlers/software_project.rs.
const OBJECT_PHRASE_BOUNDARY_TOKENS = new Set([
  // English
  "about", "and", "but", "by", "for", "from", "i", "in", "into", "it", "of", "or", "please",
  "so", "that", "they", "to", "using", "via", "we", "when", "where", "which", "who", "with",
  "without",
  // Russian
  "в", "для", "и", "из", "или", "которая", "которое", "который", "которые", "когда", "на",
  "от", "с", "чтобы",
  // Hindi
  "और", "जो", "के", "को", "से", "में", "या",
]);

// Punctuation that ends the object phrase at the character it appears in.
// CJK punctuation and the Devanagari danda separate phrases inside unspaced
// script runs, so they cut a token anywhere; ASCII punctuation only cuts at
// a token's edges, because inside a token it is part of a name ("a Node.js
// service") rather than a sentence end. Mirrors
// OBJECT_PHRASE_BOUNDARY_CHARACTERS in src/solver_handlers/software_project.rs.
const OBJECT_PHRASE_BOUNDARY_CHARACTERS = new Set([
  ",", ";", ".", "?", "!", ":", "(", ")", "[", "]", "，", "。", "？", "！", "；", "：", "、", "।",
]);

// The CJK punctuation and danda subset that cuts a token at any position.
// Mirrors WORD_INTERNAL_BOUNDARY_CHARACTERS in
// src/solver_handlers/software_project.rs.
const WORD_INTERNAL_BOUNDARY_CHARACTERS = new Set(["，", "。", "？", "！", "；", "：", "、", "।"]);

// Determiners, benefactives and politeness words that may sit between the
// verb and the head noun without belonging to the object: "write **for me**
// extension for owlbear", "build **me a** web app", "**that** dashboard".
// Mirrors OBJECT_PHRASE_LEAD_WORDS in
// src/solver_handlers/software_project.rs.
const OBJECT_PHRASE_LEAD_WORDS = new Set([
  "a", "an", "the", "this", "that", "these", "those", "my", "your", "our", "me", "us", "please",
]);

// Two-word benefactive forms whose first word is otherwise a boundary token
// ("write **for me** a poem"). Mirrors OBJECT_PHRASE_LEAD_BIGRAMS in
// src/solver_handlers/software_project.rs.
const OBJECT_PHRASE_LEAD_BIGRAMS = ["for me", "for us", "to me", "to us"];

// Sentence-ending punctuation that bounds the pre-verbal object of a
// verb-final (subject-object-verb) request from the left. Mirrors
// SENTENCE_END_CHARACTERS in src/solver_handlers/software_project.rs.
const SENTENCE_END_CHARACTERS = new Set([".", "?", "!", ";", ":", "\n", "。", "？", "！", "；", "।"]);

// Trim whitespace and object-phrase boundary characters from both ends of
// `span`. Mirrors trim_object_phrase in
// src/solver_handlers/software_project.rs.
function trimObjectPhrase(span) {
  let start = 0;
  let end = span.length;
  while (start < end && (/\s/.test(span[start]) || OBJECT_PHRASE_BOUNDARY_CHARACTERS.has(span[start]))) {
    start += 1;
  }
  while (end > start && (/\s/.test(span[end - 1]) || OBJECT_PHRASE_BOUNDARY_CHARACTERS.has(span[end - 1]))) {
    end -= 1;
  }
  return span.slice(start, end);
}

// Drop the determiner/benefactive/politeness words that lead `span`, so the
// object phrase starts at its first content word. Mirrors
// skip_object_phrase_lead in src/solver_handlers/software_project.rs.
function skipObjectPhraseLead(span) {
  let rest = span;
  for (;;) {
    const trimmed = rest.replace(/^\s+/, "");
    const first = trimmed.split(/\s+/)[0] || "";
    if (first && OBJECT_PHRASE_LEAD_WORDS.has(first)) {
      rest = trimmed.slice(first.length);
      continue;
    }
    const bigram = OBJECT_PHRASE_LEAD_BIGRAMS.find(
      (lead) => trimmed.startsWith(lead) && /\s/.test(trimmed[lead.length] || ""),
    );
    if (bigram) {
      rest = trimmed.slice(bigram.length);
      continue;
    }
    return trimmed;
  }
}

// Where `token` ends the object phrase, as an index into the token:
// word-internal separators (CJK punctuation, danda) cut anywhere, ASCII
// punctuation cuts only at the token's first or last character, and any
// other token cuts nowhere. Mirrors boundary_cut in
// src/solver_handlers/software_project.rs.
function objectPhraseBoundaryCut(token) {
  for (let index = 0; index < token.length; index += 1) {
    if (WORD_INTERNAL_BOUNDARY_CHARACTERS.has(token[index])) return index;
  }
  if (token.length > 0 && OBJECT_PHRASE_BOUNDARY_CHARACTERS.has(token[0])) return 0;
  const last = token.length - 1;
  if (last > 0 && OBJECT_PHRASE_BOUNDARY_CHARACTERS.has(token[last])) return last;
  return null;
}

// Split `span` into its boundary-delimited object-phrase segments, in order,
// dropping empty ones. "a regular expression that matches a zip code" yields
// "a regular expression" first: the head noun of the object phrase is the
// end of the *first* segment, and later segments are subordinate material
// where an artifact word is incidental (issue #1175). Mirrors
// object_phrase_segments in src/solver_handlers/software_project.rs.
function objectPhraseSegments(span) {
  const segments = [];
  let segmentStart = 0;
  let offset = 0;
  for (const token of span.split(/\s+/)) {
    if (!token) continue;
    const found = span.indexOf(token, offset);
    if (found < 0) break;
    const tokenStart = found;
    const tokenEnd = tokenStart + token.length;
    if (OBJECT_PHRASE_BOUNDARY_TOKENS.has(token)) {
      segments.push(span.slice(segmentStart, tokenStart));
      segmentStart = tokenEnd;
    } else {
      const cut = objectPhraseBoundaryCut(token);
      if (cut !== null) {
        segments.push(span.slice(segmentStart, tokenStart + cut));
        segmentStart = tokenEnd;
      }
    }
    offset = tokenEnd;
  }
  segments.push(span.slice(segmentStart));
  return segments.map(trimObjectPhrase).filter((segment) => segment.length > 0);
}

// The artifact kind of `segment` when its head noun — the last word or
// phrase of the segment — is a software-artifact surface. The longest
// matching surface wins ("browser extension" over "extension"), and the
// surface must start on a word boundary, so "an owlbear extension" matches
// `extension` while "maxextension" matches nothing. Mirrors
// match_artifact_head in src/solver_handlers/software_project.rs.
function matchArtifactHead(segment, table) {
  const trimmed = trimObjectPhrase(segment);
  let best = null;
  for (const [surface, label] of table) {
    if (!surface || !trimmed.endsWith(surface)) continue;
    const start = trimmed.length - surface.length;
    if (!isSoftwareStartBoundary(trimmed, start)) continue;
    if (!best || [...surface].length > [...best.surface].length) {
      best = { surface, label };
    }
  }
  return best;
}

// The next authoring-verb match at or after `from`, reporting the verb's
// character offsets as well as its slug: the object phrase is the text after
// the verb, so the caller needs where the verb ends, not just what it was.
// The same isSoftwareStartBoundary/isSoftwareEndBoundary word-boundary
// discipline the prefix scans use. Mirrors scan_action_from in
// src/solver_handlers/software_project.rs.
function scanSoftwareActionFrom(subject, table, from) {
  for (let index = Math.max(0, from); index < subject.length; index += 1) {
    if (!isSoftwareStartBoundary(subject, index)) continue;
    for (const [surface, slug] of table) {
      if (surface && subject.startsWith(surface, index)) {
        const end = index + surface.length;
        if (isSoftwareEndBoundary(subject, end)) {
          return { start: index, end, slug };
        }
        break;
      }
    }
  }
  return null;
}

// The authoring verb `subject` carries and the artifact kind of the object
// phrase that verb governs (issue #1175): the artifact is read only from the
// *head noun of the verb's object phrase* — the first boundary-delimited
// segment after the verb, with leading determiners and benefactives
// skipped, must end with an artifact surface. "Write a browser extension
// that blocks ads" qualifies; "Write a regular expression that matches a US
// ZIP code with an optional 4-digit extension" does not. A verb whose object
// is not an artifact does not end the search — the next authoring verb is
// tried — and verb-final (subject-object-verb) requests read the head of the
// phrase immediately before the verb. Mirrors object_phrase_artifact in
// src/solver_handlers/software_project.rs.
function objectPhraseArtifact(subject, actions, artifacts) {
  let searchFrom = 0;
  for (;;) {
    const verb = scanSoftwareActionFrom(subject, actions, searchFrom);
    if (!verb) return null;
    searchFrom = verb.end;
    const remainder = skipObjectPhraseLead(subject.slice(verb.end));
    const afterSegment = objectPhraseSegments(remainder)[0];
    if (afterSegment) {
      const artifact = matchArtifactHead(afterSegment, artifacts);
      if (artifact) return { action: verb.slug, surface: artifact.surface, label: artifact.label };
    }
    // Verb-final (subject-object-verb) request: the object phrase ends just
    // before the verb. Only when nothing but boundaries follows the verb —
    // an English verb with an object after it is not verb-final.
    if (trimObjectPhrase(subject.slice(verb.end)) !== "") continue;
    let phrase = trimObjectPhrase(subject.slice(0, verb.start));
    let sentenceEnd = -1;
    for (let index = 0; index < phrase.length; index += 1) {
      if (SENTENCE_END_CHARACTERS.has(phrase[index])) sentenceEnd = index;
    }
    if (sentenceEnd >= 0) phrase = trimObjectPhrase(phrase.slice(sentenceEnd + 1));
    // Politeness or a determiner may trail the object ("a browser extension,
    // please"): the head noun ends before it.
    for (;;) {
      const words = phrase.split(/\s+/).filter((word) => word);
      const last = words[words.length - 1];
      if (!last) break;
      if (!OBJECT_PHRASE_LEAD_WORDS.has(last) && !OBJECT_PHRASE_BOUNDARY_TOKENS.has(last)) break;
      phrase = trimObjectPhrase(phrase.slice(0, phrase.length - last.length));
    }
    const segments = objectPhraseSegments(phrase);
    const beforeSegment = segments[segments.length - 1];
    if (beforeSegment) {
      const artifact = matchArtifactHead(beforeSegment, artifacts);
      if (artifact) return { action: verb.slug, surface: artifact.surface, label: artifact.label };
    }
  }
}

// Lowercased union of every surface word (all languages) of the meanings that
// carry ROLE_SOFTWARE_REQUIREMENT_CATEGORY. A clause containing any of them
// states a feature requirement. Mirrors requirement_marker_words in
// src/solver_handlers/software_project.rs — no hardcoded marker list; the
// vocabulary lives in data/seed/meanings-software-project.lino.
function requirementMarkerWords() {
  return wordsForRole(ROLE_SOFTWARE_REQUIREMENT_CATEGORY)
    .filter((word) => word.length > 0)
    .map((word) => word.toLowerCase());
}
