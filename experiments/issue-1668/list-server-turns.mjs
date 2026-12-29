// Lists the `messages` of a Links Notation context export as one line per
// turn (role + first characters), decoding `b64:` strings. Issue #1666/#1667
// evidence: the merged reproduction repeated turns and kept side requests.
import fs from 'node:fs';
import zlib from 'node:zlib';

const file = process.argv[2];
const raw = fs.readFileSync(file);
const text = file.endsWith('.gz') ? zlib.gunzipSync(raw).toString('utf8') : raw.toString('utf8');
const lines = text.split('\n');
const start = lines.findIndex((line) => line === '  messages');
const decode = (value) => {
  const unquoted = value.replace(/^"|"$/gu, '');
  return unquoted.startsWith('b64:') ? Buffer.from(unquoted.slice(4), 'base64').toString('utf8') : unquoted;
};
let index = 0;
let current = null;
for (const line of lines.slice(start + 1)) {
  if (!line.startsWith('    ')) break;
  if (line === '    message') {
    if (current) console.log(`${index++}\t${current.role}\t${JSON.stringify((current.content || '').slice(0, 90))}`);
    current = {};
  } else {
    const match = /^ {6}(\w+) (.*)$/u.exec(line);
    if (match && current) current[match[1]] = decode(match[2]);
  }
}
if (current) console.log(`${index}\t${current.role}\t${JSON.stringify((current.content || '').slice(0, 90))}`);
