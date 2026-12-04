import {rustLines} from '../logging/text-lines.mjs';
// Telegram webhook (`POST /telegram/webhook`): rust/src/telegram.rs
// `handle_telegram_webhook` (update parsing, the public-chat gate,
// `compose_telegram_reply`, `telegram_html_from_markdown`, reply splitting and
// the thinking blockquote), rust/src/attachment_context.rs
// (`compose_prompt_with_attachments`) and, through ./telegram-execution.mjs,
// rust/src/telegram_runtime.rs `execute_telegram_code_request_from_environment`.

import { serverMessage } from './messages.mjs';
import { JSON_TYPE, errorResponse, jsonResponse, rawResponse } from './response.mjs';
import { packageVersion } from './seed.mjs';
import { solveSymbolic, statelessIssueForm } from './solve.mjs';
import { executeTelegramCodeRequestFromEnvironment } from './telegram-execution.mjs';
import { naturalizeThinkingStep, thinkingAnswerLanguage } from './thinking.mjs';

const TELEGRAM_MAX_MESSAGE_LEN = 4096;
/** `TELEGRAM_SPLIT_TAG_RESERVE`: room for tags reopened across a split. */
const TELEGRAM_SPLIT_TAG_RESERVE = 160;
const PUBLIC_CHATS = ['group', 'supergroup', 'channel'];

const byteLength = (text) => Buffer.byteLength(text, 'utf8');
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// ---------------------------------------------------------------- update shape

class UpdateShapeError extends Error {}

function typeName(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'sequence';
  if (typeof value === 'object') return 'map';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'floating point';
  return typeof value;
}

function fail(expected, value) {
  throw new UpdateShapeError(`invalid type: ${typeName(value)}, expected ${expected}`);
}

function checkStruct(value, name) {
  if (!isObject(value)) fail(`struct ${name}`, value);
  return value;
}

function optional(object, key, check) {
  const value = object[key];
  return value === undefined || value === null ? null : check(value);
}

function defaulted(object, key, check, fallback) {
  const value = object[key];
  return value === undefined ? fallback : check(value);
}

function required(object, key, check) {
  if (object[key] === undefined) throw new UpdateShapeError(`missing field \`${key}\``);
  return check(object[key]);
}

const asString = (value) => (typeof value === 'string' ? value : fail('a string', value));
const asBool = (value) => (typeof value === 'boolean' ? value : fail('a boolean', value));
const asI64 = (value) => (Number.isInteger(value) ? value : fail('i64', value));
const asU64 = (value) => (Number.isInteger(value) && value >= 0 ? value : fail('u64', value));
const asArray = (check) => (value) => (Array.isArray(value) ? value.map(check) : fail('a sequence', value));

function asDocument(value) {
  const object = checkStruct(value, 'TelegramDocument');
  return {
    file_name: optional(object, 'file_name', asString),
    mime_type: optional(object, 'mime_type', asString),
    file_size: optional(object, 'file_size', asU64),
  };
}

/** `telegram_bot::access::MessageEntity`. */
function asEntity(value) {
  const object = checkStruct(value, 'MessageEntity');
  return {
    type: required(object, 'type', asString),
    offset: defaulted(object, 'offset', asU64, 0),
    length: defaulted(object, 'length', asU64, 0),
    user: optional(object, 'user', (user) => ({ id: required(checkStruct(user, 'EntityUser'), 'id', asI64) })),
  };
}

function asMessage(value) {
  const object = checkStruct(value, 'TelegramMessage');
  const message = {
    message_id: required(object, 'message_id', asI64),
    chat: required(object, 'chat', (chat) => {
      const fields = checkStruct(chat, 'TelegramChat');
      return {
        id: required(fields, 'id', asI64),
        type: optional(fields, 'type', asString),
      };
    }),
    text: optional(object, 'text', asString),
    caption: optional(object, 'caption', asString),
    entities: defaulted(object, 'entities', asArray(asEntity), []),
    caption_entities: defaulted(object, 'caption_entities', asArray(asEntity), []),
    reply_to_message: optional(object, 'reply_to_message', asMessage),
    from: optional(object, 'from', (user) => {
      const fields = checkStruct(user, 'TelegramUser');
      return {
        id: optional(fields, 'id', asI64),
        is_bot: defaulted(fields, 'is_bot', asBool, false),
      };
    }),
    document: optional(object, 'document', asDocument),
    photo: defaulted(object, 'photo', asArray((size) => ({
      file_size: optional(checkStruct(size, 'TelegramPhotoSize'), 'file_size', asU64),
    })), []),
    audio: optional(object, 'audio', asDocument),
    voice: optional(object, 'voice', asDocument),
    video: optional(object, 'video', asDocument),
  };
  return message;
}

/** `TelegramUpdate` deserialization + `into_message`. */
function parseUpdate(body) {
  let value;
  try {
    value = JSON.parse(body);
  } catch (error) {
    throw new UpdateShapeError(error.message);
  }
  const object = checkStruct(value, 'TelegramUpdate');
  optional(object, 'update_id', asI64);
  const candidates = ['message', 'edited_message', 'channel_post', 'edited_channel_post']
    .map((key) => optional(object, key, asMessage));
  return candidates.find((message) => message !== null) ?? null;
}

/** `telegram_bot::access::entity_text`: slice by UTF-16 offsets. */
function entityText(text, entity) {
  const start = Math.min(entity.offset, text.length);
  const end = Math.min(entity.offset + entity.length, text.length);
  return text.slice(start, end);
}

/** `strip_mention_entity` (issue #1677): drop a leading `@bot` mention. */
function stripMentionEntity(text, entities, username) {
  const entity = entities.find((candidate) => candidate.type === 'mention' && candidate.offset === 0);
  if (!entity) return text;
  const mention = entityText(text, entity);
  if (!/^@[A-Za-z0-9_]+$/u.test(mention) || (username !== null && mention.slice(1).toLowerCase() !== username)) return text;
  return text.slice(mention.length).replace(/^[,:]+/, '').trim();
}

function messageTextAndEntities(message) {
  return message.text !== null
    ? [message.text, message.entities]
    : [message.caption, message.caption_entities];
}

/**
 * `message_addresses_bot` (issue #1677): a mention, a reply to a bot message
 * or a bot command; `FORMAL_AI_TELEGRAM_BOT_USERNAME` narrows mentions and
 * `/cmd@name` to this bot. The chat-title heuristic is gone.
 */
function messageAddressesBot(message, username) {
  if (message.chat.type === null || !PUBLIC_CHATS.includes(message.chat.type)) return true;
  const [source, entities] = messageTextAndEntities(message);
  const text = source ?? '';
  for (const entity of entities) {
    if (entity.type === 'mention') {
      const name = entityText(text, entity).replace(/^@+/, '').toLowerCase();
      if (username === null || username === name) return true;
    } else if (entity.type === 'text_mention') {
      return true;
    } else if (entity.type === 'bot_command') {
      const command = entityText(text, entity);
      const at = command.indexOf('@');
      if (at < 0) return true;
      if (username === null || username === command.slice(at + 1).toLowerCase()) return true;
    }
  }
  if (message.reply_to_message?.from?.is_bot) return true;
  return false;
}

// ---------------------------------------------------------------- attachments

function humanReadableSize(bytes) {
  const KIB = 1024;
  const MIB = KIB * 1024;
  const GIB = MIB * 1024;
  if (bytes < KIB) return `${bytes} B`;
  if (bytes < MIB) return `${(bytes / KIB).toFixed(1)} KB`;
  if (bytes < GIB) return `${(bytes / MIB).toFixed(1)} MB`;
  return `${(bytes / GIB).toFixed(1)} GB`;
}

function documentAttachment(document, kind, messageId, fallbackMime) {
  const name = document.file_name !== null && document.file_name.trim() ? document.file_name : `${kind}_${messageId}`;
  const mime = document.mime_type !== null && document.mime_type.trim() ? document.mime_type : fallbackMime;
  return { name, mime, size: document.file_size };
}

/** `TelegramMessage::attachments`. */
function messageAttachments(message) {
  const out = [];
  if (message.document) out.push(documentAttachment(message.document, 'document', message.message_id, ''));
  if (message.audio) out.push(documentAttachment(message.audio, 'audio', message.message_id, 'audio/mpeg'));
  if (message.voice) out.push(documentAttachment(message.voice, 'voice', message.message_id, 'audio/ogg'));
  if (message.video) out.push(documentAttachment(message.video, 'video', message.message_id, 'video/mp4'));
  if (message.photo.length) {
    const largest = message.photo.reduce((best, size) => ((size.file_size ?? 0) >= (best.file_size ?? 0) ? size : best));
    out.push({ name: `photo_${message.message_id}.jpg`, mime: 'image/jpeg', size: largest.file_size });
  }
  return out;
}

/** `compose_prompt_with_attachments` (+ `build_attachment_context`). */
function composePromptWithAttachments(text, attachments) {
  const message = text === null ? null : text.trim() || null;
  let context = null;
  if (attachments.length) {
    context = attachments.reduce((block, attachment, index) => {
      const mime = attachment.mime.trim() || 'application/octet-stream';
      const descriptor = attachment.size === null ? mime : `${mime}, ${humanReadableSize(attachment.size)}`;
      return `${block}\n${index + 1}. ${attachment.name} (${descriptor})`;
    }, serverMessage('telegram_attached_files'));
  }
  if (message !== null && context !== null) return `${message}\n\n${context}`;
  return message ?? context;
}

// ---------------------------------------------------------------- code execution

/**
 * Mirrors rust/src/telegram_runtime.rs `execute_telegram_code_request_from_environment`
 * as rust/src/telegram.rs `compose_telegram_reply` reads it: the answer for an
 * explicit code-execution request (refused, failed or observed), or null.
 */
async function codeExecutionAnswer(ctx, prompt) {
  const language = String(await ctx.worker.run('detectLanguage(__telegramPrompt)', { __telegramPrompt: prompt }));
  const execution = await executeTelegramCodeRequestFromEnvironment(prompt, language);
  return execution.kind === 'not_requested' ? null : execution.answer;
}

// ---------------------------------------------------------------- HTML

function htmlEscape(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** `is_word_character`: Rust `char::is_alphanumeric`. */
function isWordCharacter(character) {
  return character !== null && character !== undefined && /^[\p{Alphabetic}\p{Nd}\p{Nl}\p{No}]$/u.test(character);
}

/** `emphasis_end`: closing single-character emphasis marker index. */
function emphasisEnd(inner, marker) {
  const characters = [...inner];
  if (!characters.length) return null;
  const first = characters[0];
  if (/^\s$/u.test(first) || first === marker) return null;
  let previous = first;
  let index = first.length;
  for (const character of characters.slice(1)) {
    if (character === marker && !/^\s$/u.test(previous)) {
      const after = inner.slice(index + character.length);
      const next = after ? String.fromCodePoint(after.codePointAt(0)) : null;
      if (!isWordCharacter(next)) return index;
    }
    previous = character;
    index += character.length;
  }
  return null;
}

function telegramInlineHtml(markdown) {
  let rendered = '';
  let rest = markdown;
  let previous = null;
  outer: while (rest) {
    for (const [delimiter, tag] of [['**', 'b'], ['__', 'u'], ['~~', 's'], ['||', 'tg-spoiler']]) {
      if (rest.startsWith(delimiter)) {
        const end = rest.indexOf(delimiter, delimiter.length);
        if (end > delimiter.length) {
          rendered += `<${tag}>${telegramInlineHtml(rest.slice(delimiter.length, end))}</${tag}>`;
          rest = rest.slice(end + delimiter.length);
          previous = delimiter[delimiter.length - 1];
          continue outer;
        }
      }
    }
    if (rest.startsWith('`')) {
      const end = rest.indexOf('`', 1);
      if (end >= 0) {
        rendered += `<code>${htmlEscape(rest.slice(1, end))}</code>`;
        rest = rest.slice(end + 1);
        previous = '`';
        continue;
      }
    }
    if (rest.startsWith('[')) {
      const labelEnd = rest.indexOf('](', 1);
      if (labelEnd >= 0) {
        const afterLabel = rest.slice(labelEnd + 2);
        const urlEnd = afterLabel.indexOf(')');
        if (urlEnd >= 0) {
          const url = afterLabel.slice(0, urlEnd);
          if (url.startsWith('https://') || url.startsWith('http://')) {
            rendered += `<a href="${htmlEscape(url)}">${htmlEscape(rest.slice(1, labelEnd))}</a>`;
            rest = afterLabel.slice(urlEnd + 1);
            previous = ')';
            continue;
          }
        }
      }
    }
    for (const marker of ['*', '_']) {
      if (!isWordCharacter(previous) && rest.startsWith(marker)) {
        const inner = rest.slice(1);
        const end = emphasisEnd(inner, marker);
        if (end !== null) {
          rendered += `<i>${telegramInlineHtml(inner.slice(0, end))}</i>`;
          rest = inner.slice(end + 1);
          previous = marker;
          continue outer;
        }
      }
    }
    const character = String.fromCodePoint(rest.codePointAt(0));
    rendered += htmlEscape(character);
    rest = rest.slice(character.length);
    previous = character;
  }
  return rendered;
}

function openPreCodeTag(language) {
  return language && /^[A-Za-z0-9_-]+$/.test(language) ? `<pre><code class="language-${language}">` : '<pre><code>';
}



/** Quotes with more lines than this render as `<blockquote expandable>`. */
const EXPANDABLE_QUOTE_LINES = 4;

function flushQuote(quote) {
  if (!quote.length) return '';
  const open = quote.length > EXPANDABLE_QUOTE_LINES ? '<blockquote expandable>' : '<blockquote>';
  const body = quote.map((line) => telegramInlineHtml(line)).join('\n');
  quote.length = 0;
  return `${open}${body}</blockquote>\n`;
}

function isTableRow(trimmed) {
  return trimmed.length > 1 && trimmed.startsWith('|') && trimmed.trimEnd().endsWith('|');
}

function tableCells(row) {
  const inner = row.trim();
  return inner.slice(1, inner.length - 1).split('|').map((cell) => cell.trim());
}

function isSeparatorRow(cells) {
  return cells.every((cell) => cell !== '' && /^[-: ]+$/.test(cell));
}

const charCount = (text) => [...text].length;

function flushTable(table) {
  if (!table.length) return '';
  if (table.length < 2) {
    const single = table.map((row) => `${telegramInlineHtml(row)}\n`).join('');
    table.length = 0;
    return single;
  }
  const rows = table.map(tableCells).filter((cells) => !isSeparatorRow(cells));
  table.length = 0;
  const columns = Math.max(0, ...rows.map((row) => row.length));
  const widths = new Array(columns).fill(0);
  for (const row of rows) row.forEach((cell, index) => { widths[index] = Math.max(widths[index], charCount(cell)); });
  const lines = rows.map((row) => {
    const cells = widths.map((width, index) => {
      const cell = row[index] ?? '';
      return cell + ' '.repeat(width - charCount(cell));
    });
    return htmlEscape(cells.join(' | ').trimEnd());
  });
  return `<pre>${lines.join('\n')}</pre>\n`;
}

function headingText(trimmed) {
  const hashes = trimmed.match(/^#*/)[0].length;
  if (hashes < 1 || hashes > 6) return null;
  const rest = trimmed.slice(hashes);
  if (!rest.startsWith(' ')) return null;
  return rest.slice(1).trim().replace(/#+$/, '').trimEnd();
}

function bulletItem(line) {
  const trimmed = line.trimStart();
  const indent = line.slice(0, line.length - trimmed.length);
  for (const prefix of ['- ', '* ', '+ ']) {
    if (trimmed.startsWith(prefix)) return [indent, trimmed.slice(prefix.length)];
  }
  return null;
}

/** `telegram_html_from_markdown`. */
export function telegramHtmlFromMarkdown(markdown) {
  let rendered = '';
  let inCodeBlock = false;
  const quote = [];
  const table = [];
  for (const line of (markdown ? rustLines(markdown) : [])) {
    const trimmed = line.trimStart();
    if (!inCodeBlock) {
      if (trimmed.startsWith('>')) {
        rendered += flushTable(table);
        const rest = trimmed.slice(1);
        quote.push(rest.startsWith(' ') ? rest.slice(1) : rest);
        continue;
      }
      rendered += flushQuote(quote);
      if (isTableRow(trimmed)) {
        table.push(trimmed);
        continue;
      }
      rendered += flushTable(table);
    }
    if (trimmed.startsWith('```')) {
      if (inCodeBlock) {
        rendered += '</code></pre>\n';
        inCodeBlock = false;
      } else {
        rendered += openPreCodeTag(trimmed.slice(3).trim());
        inCodeBlock = true;
      }
      continue;
    }
    if (inCodeBlock) {
      rendered += `${htmlEscape(line)}\n`;
      continue;
    }
    const heading = headingText(trimmed);
    const bullet = heading === null ? bulletItem(line) : null;
    if (heading !== null) {
      rendered += `<b>${telegramInlineHtml(heading)}</b>\n`;
    } else if (bullet !== null) {
      rendered += `${bullet[0]}• ${telegramInlineHtml(bullet[1])}\n`;
    } else {
      rendered += `${telegramInlineHtml(line)}\n`;
    }
  }
  rendered += flushQuote(quote);
  rendered += flushTable(table);
  if (inCodeBlock) rendered += '</code></pre>\n';
  return rendered.trimEnd();
}

/** `tag_name`. */
function tagName(tag) {
  return tag.split(/\s/u)[0] ?? '';
}

/** `balance_telegram_html_parts`: close tags at each split, reopen them after. */
function balanceTelegramHtmlParts(parts) {
  const balanced = [];
  let carried = [];
  for (const part of parts) {
    let text = carried.join('') + part;
    const stack = [];
    let rest = text;
    for (;;) {
      const open = rest.indexOf('<');
      if (open < 0) break;
      const close = rest.indexOf('>', open);
      if (close < 0) break;
      const tag = rest.slice(open + 1, close);
      if (tag.startsWith('/')) {
        const name = tag.slice(1).trim();
        let position = -1;
        stack.forEach((opened, index) => { if (tagName(opened.slice(1, -1)) === name) position = index; });
        if (position >= 0) stack.length = position;
      } else {
        stack.push(`<${tag}>`);
      }
      rest = rest.slice(close + 1);
    }
    for (const opened of [...stack].reverse()) text += `</${tagName(opened.slice(1, -1))}>`;
    carried = stack;
    balanced.push(text);
  }
  return balanced;
}

/** `avoid_splitting_markup` over a byte budget (`end` is a JS index here). */
function avoidSplittingMarkup(text, end) {
  const head = text.slice(0, end);
  const tagOpen = head.lastIndexOf('<');
  const entityOpen = head.lastIndexOf('&');
  const candidates = [];
  if (tagOpen >= 0 && !head.slice(tagOpen).includes('>')) candidates.push(tagOpen);
  if (entityOpen >= 0 && !head.slice(entityOpen).includes(';') && byteLength(head.slice(entityOpen)) < 8) candidates.push(entityOpen);
  const cut = candidates.length ? Math.min(...candidates) : -1;
  return cut > 0 ? cut : end;
}

/** `split_telegram_reply_parts`: byte-budgeted, line-preferring split. */
function splitTelegramReplyParts(text, limit) {
  if (byteLength(text) <= limit) return [text];
  const parts = [];
  let current = '';
  for (const line of text.split(/(?<=\n)/)) {
    let rest = line;
    while (rest) {
      if (byteLength(rest) <= limit - byteLength(current)) {
        current += rest;
        break;
      }
      if (!current) {
        let taken = '';
        let budget = limit;
        for (const character of rest) {
          const size = byteLength(character);
          if (size > budget) break;
          taken += character;
          budget -= size;
        }
        current = taken.slice(0, avoidSplittingMarkup(taken, taken.length));
        rest = rest.slice(current.length);
      }
      parts.push(current);
      current = '';
    }
  }
  if (current) parts.push(current);
  return parts;
}

/** The webhook sends the first part with its continuation label. */
export function telegramFirstReplyPart(text) {
  const bytes = byteLength(text);
  if (bytes <= TELEGRAM_MAX_MESSAGE_LEN) return text;
  const labelBytes = '\n\n[part /]'.length + 2 * String(bytes).length;
  const parts = balanceTelegramHtmlParts(
    splitTelegramReplyParts(text, TELEGRAM_MAX_MESSAGE_LEN - labelBytes - TELEGRAM_SPLIT_TAG_RESERVE),
  );
  return `${parts[0]}\n\n[part 1/${parts.length}]`;
}

/** `telegram_thinking_blockquote`. */
function telegramThinkingBlockquote(steps) {
  if (!steps.length) return null;
  const language = thinkingAnswerLanguage(steps);
  const body = steps.map((step) => htmlEscape(naturalizeThinkingStep(language, step.step, step.detail))).join('\n');
  return `<blockquote expandable>\u{1F4AD} ${body}</blockquote>`;
}

function isVersionCommand(text) {
  const first = text.split(/\s+/).filter(Boolean)[0] ?? '';
  return first.split('@')[0].toLowerCase() === '/version';
}

// ---------------------------------------------------------------- reply

/** `compose_telegram_reply(...).reply`. */
async function composeTelegramReply(ctx, message, username) {
  const [source, entities] = messageTextAndEntities(message);
  const rawText = source === null ? null : stripMentionEntity(source, entities, username);
  const prompt = composePromptWithAttachments(rawText, messageAttachments(message));
  let replyText = serverMessage('telegram_text_only');
  let traceId = null;
  let thinking = null;
  if (prompt !== null && prompt.trim()) {
    const trimmed = prompt.trim();
    const version = isVersionCommand(trimmed);
    const report = !version && rawText ? await statelessIssueForm(ctx, rawText) : null;
    const execution = report !== null || version ? null : await codeExecutionAnswer(ctx, trimmed);
    if (version) {
      replyText = `formal-ai ${packageVersion()}`;
    } else if (report !== null) {
      replyText = report;
    } else if (execution !== null) {
      replyText = execution;
    } else {
      const symbolic = await solveSymbolic(ctx, trimmed, []);
      const trace = symbolic.evidence_links.find((link) => link.startsWith('trace:'));
      traceId = trace === undefined ? null : trace.slice(6);
      thinking = telegramThinkingBlockquote(symbolic.thinking_steps);
      replyText = symbolic.answer;
    }
  }
  let text = telegramHtmlFromMarkdown(replyText);
  const traceFooter = traceId === null ? null : `\n\n/trace ${traceId}`;
  if (thinking !== null) {
    const traceLength = traceFooter === null ? 0 : byteLength(traceFooter);
    if (byteLength(text) + 2 + byteLength(thinking) + traceLength <= TELEGRAM_MAX_MESSAGE_LEN) {
      text += `\n\n${thinking}`;
    }
  }
  if (traceFooter !== null) text += traceFooter;
  return {
    method: 'sendMessage',
    chat_id: message.chat.id,
    text: telegramFirstReplyPart(text),
    parse_mode: 'HTML',
    reply_parameters: { message_id: message.message_id },
  };
}

/** `handle_telegram_webhook`: the reply, or null for an update to ignore. */
async function telegramWebhookReply(ctx, body) {
  const message = parseUpdate(body);
  if (message === null) return null;
  const username = (process.env.FORMAL_AI_TELEGRAM_BOT_USERNAME ?? '').trim().replace(/^@+/, '').toLowerCase() || null;
  if (!messageAddressesBot(message, username)) return null;
  return composeTelegramReply(ctx, message, username);
}

/** `POST /telegram/webhook`. */
export async function handleTelegramWebhook(ctx, request) {
  let reply;
  try {
    reply = await telegramWebhookReply(ctx, request.body);
  } catch (error) {
    if (!(error instanceof UpdateShapeError)) throw error;
    return errorResponse(400, serverMessage('telegram_invalid_update', { message: error.message }));
  }
  if (reply === null) return rawResponse(200, JSON_TYPE, '');
  return jsonResponse(200, reply);
}
