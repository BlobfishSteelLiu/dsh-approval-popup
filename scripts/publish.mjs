/**
 * Publish this plugin to npm with the tag the version implies.
 *
 * Usage:
 *   node scripts/publish.mjs            # publish (prerelease -> next, stable -> latest)
 *   node scripts/publish.mjs --dry-run  # pack + report the tag without uploading
 *
 * Rules (see Development.md "版本编号规则"):
 *   - `X.Y.Z-BetaN`  -> `--tag next`   测试版，不覆盖 latest，不建 GitHub Release
 *   - `X.Y.Z`        -> `--tag latest` 只有用户明确说“发布 / 发版”时才跑
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_NAME = 'dsh-approval-popup';
const NPM = 'C:\\Program Files\\nodejs\\npm.cmd';
const REGISTRY = 'https://registry.npmjs.org/';
const CACHE = 'E:\\DSH\\_repair\\npm-cache';

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
if (manifest.name !== PACKAGE_NAME) {
  throw new Error(`refusing to publish: expected ${PACKAGE_NAME}, found ${manifest.name}`);
}

const version = manifest.version;
if (typeof version !== 'string' || version.length === 0) {
  throw new Error('package.json has no version');
}
if (manifest.private === true) {
  throw new Error('package.json is private');
}

// dist-tags cannot be a semver range; every prerelease goes to `next`.
const prerelease = version.includes('-');
const tag = prerelease ? 'next' : 'latest';
const dryRun = process.argv.includes('--dry-run');

console.log(`${PACKAGE_NAME}@${version} -> dist-tag ${tag}${dryRun ? ' (dry run)' : ''}`);
if (!prerelease) {
  console.log('stable version: this overwrites `latest`. Only do this when the user explicitly asked to release.');
}

const args = [
  'publish',
  '--tag',
  tag,
  '--registry',
  REGISTRY,
  '--cache',
  CACHE,
  ...(dryRun ? ['--dry-run'] : [])
];

// npm is a .cmd shim on Windows, so it must run through the shell; the quoted
// command keeps cmd from splitting the path at "C:\Program Files".
const result = spawnSync(`"${NPM}"`, args, { cwd: source, stdio: 'inherit', shell: true });
if (result.status !== 0) {
  console.error(`npm publish exited with ${result.status ?? result.signal}.`);
  console.error('Common causes: the version already exists on the registry, or the upload is staged and waiting for 2FA approval in the npm web UI.');
  console.error('Either way, confirm the result with: npm view dsh-approval-popup dist-tags');
  process.exit(result.status ?? 1);
}

const check = spawnSync(`"${NPM}"`, ['view', PACKAGE_NAME, 'dist-tags', '--registry', REGISTRY, '--cache', CACHE], {
  cwd: source,
  encoding: 'utf8',
  shell: true
});
if (check.status === 0) {
  console.log(check.stdout.trim());
}
