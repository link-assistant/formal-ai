#!/usr/bin/env node
// Print the surviving-term count of every corpus sentence for one ordered
// language pair, so a ratchet fall can be traced to the sentences it came
// from: run on two checkouts and diff the output.
// Usage: node experiments/issue-1668/round-trip-per-sentence.mjs en ru
import { installTextHost } from '../../scripts/lib/text-capability-measures.mjs';
import { readCorpus } from '../../scripts/measure-round-trip-translation.mjs';

const [source = 'en', target = 'ru'] = process.argv.slice(2);
installTextHost();
const { roundTrip } = await import('../../js/agentic/crate/round_trip_translation.mjs');
for (const sentence of readCorpus().filter((entry) => entry.language === source)) {
  const trip = roundTrip(sentence.text, source, target);
  console.log(`${trip.survivingTerms}/${trip.knownTerms}\t${sentence.text}`);
}
