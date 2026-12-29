// Issue #1666: rebuild the per-request chunks of a captured server transcript
// (split at each system prompt) and merge them again with the thread-aware,
// turn-level overlap of js/server/conversations.mjs. Prints one line per turn.
// Usage: node experiments/issue-1668/merge-server-chunks.mjs <server-context.lino>
import fs from 'node:fs';
import { transcriptFromChunks } from '../../js/server/conversations.mjs';

const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n');
const start = lines.findIndex((line) => line === '  messages');
const decode = (value) => {
  const unquoted = value.startsWith('"') ? JSON.parse(value) : value;
  return unquoted.startsWith('b64:') ? Buffer.from(unquoted.slice(4), 'base64').toString('utf8') : unquoted;
};
const messages = [];
for (const line of lines.slice(start + 1)) {
  if (!line.startsWith('    ')) break;
  if (line === '    message') messages.push({});
  else {
    const match = /^ {6}(\w+) (.*)$/u.exec(line);
    if (match) messages[messages.length - 1][match[1]] = decode(match[2]);
  }
}
const chunks = [];
for (const message of messages) {
  if (message.role === 'system' || chunks.length === 0) chunks.push([]);
  chunks[chunks.length - 1].push(message);
}
const merged = transcriptFromChunks(chunks);
console.log(`input ${messages.length} turns in ${chunks.length} chunks -> ${merged.length} turns`);
merged.forEach((message, index) => console.log(`${index}\t${message.role}\t${JSON.stringify((message.content || '').slice(0, 70))}`));
