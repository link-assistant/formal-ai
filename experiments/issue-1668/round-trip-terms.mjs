#!/usr/bin/env node
// Show each term of one sentence's round trip (source -> target -> source),
// to see which meaning stopped coming back.
// Usage: node experiments/issue-1668/round-trip-terms.mjs en ru "sentence"
import { installTextHost } from '../../scripts/lib/text-capability-measures.mjs';

const [source, target, text] = process.argv.slice(2);
installTextHost();
const { roundTrip } = await import('../../js/agentic/crate/round_trip_translation.mjs');
const trip = roundTrip(text, source, target);
console.log(JSON.stringify(trip, null, 1));
