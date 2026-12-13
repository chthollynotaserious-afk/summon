#!/usr/bin/env node
'use strict';
const { parseArgs } = require('node:util');

const help = 'Summon · local CLI workers\n\nsummon agy|claude --model ID --effort LEVEL [--creative] [--check | --dry-run] [--credits-off-confirmed]\n' +
  'Read one authorized JSON task on stdin. Claude requires current confirmation for inference.\n' +
  'Use --creative for free text. Configured Vlog draft and visual intents select it automatically. Use sigbox for legacy contracts.';

function buildArgs([node, ...args]) {
  if (!['agy', 'claude'].includes(node)) throw new Error('unknown_target');
  const {values:v} = parseArgs({args, options:{
    model:{type:'string'}, effort:{type:'string'},
    creative:{type:'boolean'}, check:{type:'boolean'}, 'dry-run':{type:'boolean'},
    'credits-off-confirmed':{type:'boolean'},
  }});
  const claude = node === 'claude';
  if (!v.model || !/^[a-z0-9][a-z0-9._-]{0,127}$/.test(v.model) ||
      !['low','medium','high','xhigh','max'].includes(v.effort)) throw new Error('explicit_model_and_effort_required');
  if (claude && !/^(?:sonnet|haiku|opus|fable|claude-[a-z0-9.-]+)$/.test(v.model)) throw new Error('invalid_claude_model');
  if (!claude && (!/^(?:gemini|claude|gpt)-/.test(v.model) || !v.model.endsWith('-'+v.effort) ||
      v.model.includes('orchestrator'))) throw new Error('check_agy_catalog_and_effort');
  if ((v.check && v['dry-run']) || (!claude && v['credits-off-confirmed'])) throw new Error('invalid_flags');
  const out = ['--json-stdin', '--wish', v.creative ? 'creative' : 'auto',
    '--allow-' + node, '--work-node', node, '--work-model', v.model, '--work-effort', v.effort];
  if (v['credits-off-confirmed']) out.push('--credits-off-confirmed');
  if (v.check) out.push('--check', ...(claude ? ['--check-usage'] : []));
  else if (v['dry-run']) out.push('--dry-run');
  else out.push(claude ? '--claude-launch' : '--gemini-subscription');
  return out;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') console.log(help);
  else {
    let flags;
    try { flags = buildArgs(args); }
    catch { console.error(help); process.exitCode = 2; }
    if (flags) {
      const abort = new AbortController();
      if (process.send) {
        process.on('message', msg => { if (msg === 'stop') abort.abort(); });
        process.on('disconnect', () => abort.abort());
        if (!process.connected) abort.abort();
        process.channel?.unref();
      }
      require('./dispatch.cjs').main(flags, abort.signal);
    }
  }
}
module.exports = {buildArgs};
