#!/usr/bin/env node
// Launcher for the CrossCheck eval: parses flags, then runs vitest with the eval
// config and the options as EVAL_* environment variables (works the same in
// PowerShell, cmd and bash; no cross-env needed).
//
//   npm run eval -- [--mode live|local] [--provider auto|openai|anthropic] [--dir eval/cases]
//                   [--runs 1] [--concurrency 3] [--model <id>] [--filter <text>] [--no-defense]
//
// Without the `--`, npm keeps the flags for itself as npm_config_* variables; the
// --flag=value form is read back from those as a fallback.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const VALUE_FLAGS = {
  mode: 'EVAL_MODE',
  provider: 'EVAL_PROVIDER',
  dir: 'EVAL_DIR',
  runs: 'EVAL_RUNS',
  concurrency: 'EVAL_CONCURRENCY',
  model: 'EVAL_MODEL',
  filter: 'EVAL_FILTER',
  out: 'EVAL_OUT',
};

const USAGE = `Usage: npm run eval -- [options]

  --mode <m>          local (default) | live | replay | auto
  --provider <p>      auto (default) | openai | anthropic
  --dir <path>        case directory (default eval/cases)
  --runs <n>          repeat each case n times to measure consistency (default 1)
  --concurrency <n>   cases analysed in parallel (default 3)
  --model <id>        override the LLM model (default: OPENAI_MODEL / ANTHROPIC_MODEL / built-in)
  --filter <text>     only cases whose id or file name contains <text>
  --no-defense        skip the Defense Reconciler second LLM pass
  --out <path>        results directory (default eval/results)

Keys are read from the environment or .env.local; their values are never printed.`;

function fail(message) {
  console.error(`eval: ${message}\n\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '-h' || arg === '--help') {
      console.log(USAGE);
      process.exit(0);
    }
    if (arg === '--no-defense') {
      opts.defense = 'false';
      continue;
    }
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(arg);
    if (!m && Object.keys(VALUE_FLAGS).some((k) => process.env[`npm_config_${k}`] === 'true')) {
      fail(
        `npm consumed the flags before "${arg}". Put "--" before them (npm run eval -- --mode live) ` +
          'or use the --flag=value form (npm run eval --mode=live).',
      );
    }
    if (!m || !(m[1] in VALUE_FLAGS)) fail(`unknown argument "${arg}"`);
    let value = m[2];
    if (value === undefined) {
      value = argv[i + 1];
      i += 1;
    }
    if (value === undefined || value === '') fail(`--${m[1]} needs a value`);
    opts[m[1]] = value;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));

// Fallback for `npm run eval --mode=live` (flags consumed by npm itself). A bare `--mode live`
// becomes npm_config_mode=true plus a stray argument, which parseArgs reports above.
for (const name of Object.keys(VALUE_FLAGS)) {
  const fromNpm = process.env[`npm_config_${name}`];
  if (opts[name] === undefined && fromNpm && fromNpm !== 'true') opts[name] = fromNpm;
}
if (opts.defense === undefined && process.env.npm_config_defense === 'false') opts.defense = 'false';

const MODES = ['local', 'live', 'replay', 'auto'];
const PROVIDERS = ['auto', 'openai', 'anthropic'];
if (opts.mode && !MODES.includes(opts.mode)) fail(`--mode must be one of ${MODES.join(', ')}`);
if (opts.provider && !PROVIDERS.includes(opts.provider)) fail(`--provider must be one of ${PROVIDERS.join(', ')}`);
for (const k of ['runs', 'concurrency']) {
  if (opts[k] !== undefined && !/^[1-9]\d*$/.test(opts[k])) fail(`--${k} must be a positive integer`);
}

// Paths are relative to where the command was typed (npm sets INIT_CWD).
const userCwd = process.env.INIT_CWD || process.cwd();
for (const k of ['dir', 'out']) {
  if (opts[k]) opts[k] = path.resolve(userCwd, opts[k]);
}

const env = { ...process.env };
for (const [name, envName] of Object.entries(VALUE_FLAGS)) {
  if (opts[name] !== undefined) env[envName] = opts[name];
}
if (opts.defense) env.EVAL_DEFENSE = opts.defense;

const vitestEntry = path.join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');
if (!fs.existsSync(vitestEntry)) fail('vitest is not installed (node_modules/vitest/vitest.mjs missing)');

const child = spawn(
  process.execPath,
  [vitestEntry, 'run', '--config', path.join(ROOT, 'vitest.eval.config.ts')],
  { cwd: ROOT, env, stdio: 'inherit' },
);
child.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
