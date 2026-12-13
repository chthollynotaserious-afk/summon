const fs = require('node:fs');
const { stripVTControlCharacters } = require('node:util');

const unknown = 'UNKNOWN';
const source = 'Claude Code /usage';
const footer = 'Esc to close';
const windows = [
  { window: '5h', heading: 'Current session' },
  { window: 'weekly', heading: 'Current week (all models)' },
];

function parseQuota(panel) {
  return windows.map(({ window, heading }) => {
    const lines = panel.split(/\r?\n/).map(line => line.trim());
    const index = lines.lastIndexOf(heading);
    const used = index < 0 ? null : lines[index + 1]?.match(/^(\d{1,3})% used$/i);
    const percent = used && Number(used[1]);
    const reset = index < 0 ? null : lines[index + 2]?.match(/^Resets (.+)$/i);
    return {
      window,
      fraction: Number.isFinite(percent) && percent <= 100 ? (100 - percent) / 100 : unknown,
      resetsAt: reset?.[1] ?? unknown,
    };
  });
}

function unknownQuota(reason) {
  return {
    status: unknown, source, reason,
    quota: windows.map(({ window }) => ({ window, fraction: unknown, resetsAt: unknown })),
  };
}

function readUsage(executable) {
  const { spawn } = require('@lydell/node-pty');
  const cwd = process.cwd(); // isolated directory created by the driver
  if (fs.readdirSync(cwd).length) throw new Error('Claude quota requires an empty workspace.');
  const cli = spawn(executable, [
    '--restricted', '--strict-mcp-config', '--tools', '', '--prompt-suggestions', 'false',
    '--ax-screen-reader',
  ], { cwd, env: process.env, name: 'xterm-256color', cols: 130, rows: 42 });

  return new Promise(resolve => {
    let stage = 'startup';
    let output = '';
    let afterCommand = 0;
    let result;
    let settleTimer;
    let stopTimer;
    const timeout = setTimeout(() => finish(unknownQuota('Claude use panel did not return fresh quota in time.')), 15000);

    function finish(value) {
      if (result) return;
      result = value;
      clearTimeout(timeout);
      clearTimeout(settleTimer);
      // Close the panel and leave the dedicated session without sending a prompt.
      try { cli.write('\x1b\x03'); } catch {}
      stopTimer = setTimeout(() => {
        try { cli.kill(); } catch {}
        resolve(result);
      }, 350);
    }

    cli.onExit(() => {
      clearTimeout(timeout);
      clearTimeout(settleTimer);
      clearTimeout(stopTimer);
      resolve(result ?? unknownQuota('The Claude terminal closed before the usage panel supplied quota.'));
    });

    cli.onData(data => {
      if (result) return;
      output += data;
      if (output.length > 128 * 1024) return finish(unknownQuota('Claude terminal output exceeded the read limit.'));
      const screen = stripVTControlCharacters(output);
      if (stage === 'startup') {
        if (/Permission Required: Accessing workspace:/i.test(screen)) {
          return finish(unknownQuota('The dedicated empty Claude terminal workspace requires trust confirmation.'));
        }
        if (/Claude Code v[\d.]+/.test(screen) && /· Claude Pro\b/.test(screen) &&
            /effort:\s*\w+\s*·\s*\/effort/.test(screen)) {
          stage = 'menu';
          cli.write('/usage');
        }
        return;
      }
      if (stage === 'menu') {
        // Only submit after the official menu identifies the command and the input echoes it.
        if (/\/usage\s+Show session cost, plan usage, and activity stats/i.test(screen) && /\/usage\s*$/.test(screen)) {
          stage = 'panel';
          afterCommand = screen.length;
          cli.write('\r');
        }
        return;
      }
      const panel = screen.slice(afterCommand);
      if (/rate limited until|last[- ]known usage|cached usage|failed to (?:load|fetch) usage|usage (?:is )?unavailable|unable to (?:load|fetch) usage/i.test(panel)) {
        return finish(unknownQuota('Claude reported a cached or unavailable plan usage response.'));
      }
      clearTimeout(settleTimer);
      const frames = panel.split(footer);
      const lastCompleteFrame = frames.at(-2) ?? '';
      if (!lastCompleteFrame || /Refreshing usage/i.test(lastCompleteFrame + frames.at(-1))) return;
      const quota = parseQuota(panel);
      if (quota.every(item => item.fraction === unknown)) return;
      settleTimer = setTimeout(() => {
        const complete = quota.every(item => item.fraction !== unknown && item.resetsAt !== unknown);
        finish({ status: complete ? 'SUCCESS' : 'PARTIAL', source, quota });
      }, 750);
    });
  });
}

if (require.main === module) {
  Promise.resolve().then(() => readUsage(process.argv[2])).catch(() =>
    unknownQuota('The official Claude terminal could not start in this environment.')).then(result => {
    process.stdout.write(JSON.stringify(result) + '\n');
  });
}

module.exports = { unknownQuota };
