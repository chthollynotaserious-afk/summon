'use strict';

// Inspect answer-bearing fields only. Never copy messages, reasoning, or identifiers to diagnostics.
function inspectInference(result, model) {
  const raw = result.stdout ?? '';
  let events;
  try { events = raw.trim() ? raw.trim().split(/\r?\n/).map(line => JSON.parse(line)) : []; } catch {}
  const finals = events?.filter(e => e?.event === 'result') ?? [];
  const terminal = finals.length === 1 ? finals[0].result : undefined;
  const hasText = value => typeof value === 'string' && Boolean(value.trim());
  const contentText = content => hasText(content) || (Array.isArray(content) &&
    content.some(part => part?.type === 'text' && hasText(part.text)));
  const otherAnswer = events?.some(e => (e?.event === 'assistant' &&
    (contentText(e.message?.content) || hasText(e.text))) ||
    (e?.event === 'content_block_delta' && e.delta?.type === 'text_delta' && hasText(e.delta.text)) ||
    (e?.event === 'result' && contentText(e.result?.content))) ?? false;
  const extracted = terminal?.status === 'SUCCESS' && hasText(terminal.response);
  let reason = 'cli_stream_unrecognized';
  if (result.status !== 0) reason = 'cli_process_failed';
  else if (extracted) reason = 'extracted';
  else if (otherAnswer) reason = 'answer_not_extracted';
  else if (!raw.trim() || (terminal?.status === 'SUCCESS' && typeof terminal.response === 'string' &&
    events.every(e => ['init','system','result'].includes(e?.event)))) reason = 'cli_empty_answer';
  return { model, pid: result.pid ?? null, cliExit: result.status, stdoutEmpty: !raw.trim(),
    resultCount: finals.length, terminalAnswerEmpty: typeof terminal?.response === 'string' ? !hasText(terminal.response) : null,
    observedAnswerText: Boolean(extracted || otherAnswer), extracted, reason };
}

module.exports = { inspectInference };
