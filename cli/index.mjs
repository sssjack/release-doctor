#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath, readFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { validateRelease, isManifestName } from '../core/index.mjs';

const manifestLimit = 2 * 1024 * 1024;
const help = `ReleaseDoctor · offline Electron release gate

Usage: release-doctor check --dir DIR --version X.Y.Z --expect NAME [--expect NAME ...]
       release-doctor --version | --help

  --dir DIR       Read a flat folder of release files, without following links.
  --version VER   Expected release version (plain SemVer, e.g. 1.2.3).
  --expect NAME   Required once per expected basename, including manifest(s).
  --json          Write the validation report as JSON to standard output.
  --report FILE   Also save JSON in a new file outside the input directory.

Exit codes: 0 pass; 1 failed checks; 2 command, input or output error.
Never executes artifacts or contacts a network service.`;

function options(args) {
  if (args.shift() !== 'check') throw Error('Expected the "check" command; see --help.');
  const opts = { expected: [], json: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i], split = arg.indexOf('=');
    const key = split < 0 ? arg : arg.slice(0, split);
    if (key === '--json' && split < 0 && !opts.json) { opts.json = true; continue; }
    if (!['--dir', '--version', '--expect', '--report'].includes(key)) throw Error('Unknown or duplicated option: ' + arg);
    const val = split < 0 ? args[++i] : arg.slice(split + 1);
    if (!val || (split < 0 && val.startsWith('--'))) throw Error('Missing value for ' + key);
    if (key === '--expect') {
      if (/[/\\\x00-\x1f\x7f]/u.test(val) || val === '.' || val === '..') throw Error('--expect must be a literal filename, not a path.');
      if (opts.expected.includes(val)) throw Error('Duplicate --expect: ' + val);
      opts.expected.push(val);
    } else {
      const prop = key.slice(2);
      if (Object.hasOwn(opts, prop)) throw Error('Duplicate option: ' + key);
      opts[prop] = val;
    }
  }
  if (!opts.dir || !opts.version || !opts.expected.length) throw Error('check requires --dir, --version and at least one --expect.');
  return opts;
}

async function fingerprint(folder, name) {
  const path = join(folder, name), before = await lstat(path, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink()) throw Error('Not a regular file (no symlinks, junctions, devices or subdirectories): ' + name);
  if (before.size > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('File size exceeds exact numeric range: ' + name);
  const manifest = isManifestName(name);
  if (manifest && before.size > manifestLimit) throw Error('Manifest exceeds 2 MiB limit: ' + name);
  const fd = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const check = await fd.stat({ bigint: true });
    if (!check.isFile() || before.dev !== check.dev || before.ino !== check.ino) throw Error('File changed while opening: ' + name);
    const h256 = createHash('sha256'), h512 = createHash('sha512'), chunks = [];
    let size = 0;
    for await (const chunk of fd.createReadStream({ autoClose: false })) {
      size += chunk.length;
      if (manifest && size > manifestLimit) throw Error('Manifest exceeds 2 MiB limit: ' + name);
      h256.update(chunk); h512.update(chunk);
      if (manifest) chunks.push(chunk);
    }
    const after = await fd.stat({ bigint: true });
    if (BigInt(size) !== after.size || check.size !== after.size || check.mtimeNs !== after.mtimeNs || check.ctimeNs !== after.ctimeNs)
      throw Error('File changed during inspection: ' + name);
    const file = {name, size, sha256: h256.digest('hex'), sha512: h512.digest('base64')};
    let content;
    if (manifest) {
      try { content = new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks)); }
      catch { throw Error('Manifest is not valid UTF-8: ' + name); }
    }
    return { file, stamp: after, manifest: manifest ? { name, content } : undefined };
  } finally { await fd.close(); }
}

function sameStamp(a,b) { return a.dev===b.dev && a.ino===b.ino && a.size===b.size && a.ctimeNs===b.ctimeNs && a.mtimeNs===b.mtimeNs; }

async function check(opts) {
  const input = resolve(opts.dir);
  if (!(await lstat(input)).isDirectory()) throw Error('--dir must be a directory, not a symlink.');
  const folder = await realpath(input);
  let reportPath;
  if (opts.report) {
    const out = resolve(opts.report);
    reportPath = join(await realpath(dirname(out)), basename(out));
    const diff = relative(folder, reportPath);
    if (!(diff === '..' || diff.startsWith('..' + sep) || isAbsolute(diff))) throw Error('--report must be outside the input directory.');
  }
  const rootStamp = await lstat(folder, { bigint: true });
  const initial = (await readdir(folder)).sort();
  if (initial.length > 16384 || initial.filter(isManifestName).length > 128) throw Error('Input exceeds 16,384 files or 128 manifests.');
  const files = [], manifests = [], stamps = [];
  for (const name of initial) {
    const row = await fingerprint(folder, name);
    files.push(row.file); stamps.push(row.stamp);
    if (row.manifest) manifests.push(row.manifest);
  }
  // Catch replacement/modification of an earlier entry while a later one was hashed.
  // This is still a point-in-time check; freeze release staging through publication.
  for (let i=0; i<initial.length; i++) {
    const end = await lstat(join(folder, initial[i]), { bigint: true });
    if (!sameStamp(stamps[i], end)) throw Error('File changed during inspection: ' + initial[i]);
  }
  if (!sameStamp(rootStamp, await lstat(folder, { bigint: true }))) throw Error('Directory changed during inspection.');
  const final = (await readdir(folder)).sort();
  if (JSON.stringify(initial) !== JSON.stringify(final)) throw Error('Directory contents changed during inspection.');
  const result = await validateRelease({ version: opts.version, expected: opts.expected, files, manifests });
  const json = JSON.stringify(result, null, 2) + '\n';
  if (reportPath) {
    const fd = await open(reportPath, 'wx', 0o600);
    try { await fd.writeFile(json); } finally { await fd.close(); }
  }
  if (opts.json) process.stdout.write(json);
  else {
    console.log(`${result.ok ? 'PASS' : 'FAIL'} · ${safe(result.version)} · ${result.summary.checkedFiles} files · ${result.summary.errors} errors, ${result.summary.warnings} warnings`);
    for (const issue of result.issues) console.log(`  [${safe(issue.severity)}] ${safe(issue.code)} ${safe(issue.file ?? '')}: ${safe(issue.message)}`);
  }
  return result.ok ? 0 : 1;
}
function safe(value) { return String(value).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/gu, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')); }
try {
  const args = process.argv.slice(2);
  if (args.length === 1 && ['--help','-h'].includes(args[0])) console.log(help);
  else if (args.length === 1 && ['-V','--version'].includes(args[0])) console.log(JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version);
  else process.exitCode = await check(options(args));
} catch (e) { console.error('release-doctor: ' + safe(e.message)); process.exitCode = 2; }
