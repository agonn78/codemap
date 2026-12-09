#!/usr/bin/env node
// Fetch the pinned llama.cpp runtime used by AI Explain.
//
// Downloads the official ggml-org/llama.cpp release assets declared in
// scripts/llama-runtime.json, verifies their exact size and SHA-256, extracts
// them in a temporary directory and copies the minimal runtime (llama-server,
// shared libraries, CUDA runtime companions and upstream licence files) into
// the requested output directory.
//
// Node 22, no npm dependencies. All external commands are started with
// spawnSync and argument arrays; nothing is passed through a shell.
//
// Usage:
//   node scripts/fetch-llama-runtime.mjs --os linux --arch amd64 --backend cpu --out dist/ai-runtime
//   node scripts/fetch-llama-runtime.mjs --os windows --arch amd64 --all --out dist/ai-runtime
//   node scripts/fetch-llama-runtime.mjs --os darwin --arch arm64 --backend metal --out dist/ai-runtime --dry-run

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = join(SCRIPT_DIR, 'llama-runtime.json');
const SUPPORTED_OS = new Set(['windows', 'linux', 'darwin']);
const SUPPORTED_ARCH = new Set(['amd64', 'arm64']);
const SUPPORTED_BACKENDS = new Set(['cpu', 'cuda', 'vulkan', 'metal']);
const LIBRARY_RE = /\.(dll|dylib)$/i;
const SHARED_OBJECT_RE = /\.so(\..*)?$/i;
const LICENSE_RE = /^(LICENSE|LICENCE|COPYING|NOTICE)([._-].*)?$/i;
const ASSET_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

function usage() {
  return `Usage:
  node scripts/fetch-llama-runtime.mjs [options]

Options:
  --os <windows|linux|darwin>     target OS (default: current platform)
  --arch <amd64|arm64>            target architecture (default: current arch)
  --backend <cpu|cuda|vulkan|metal>
                                  one backend (mutually exclusive with --all)
  --out <directory>               output root; the runtime is written to
                                  <out>/<backend>/ (or directly to <out> when
                                  <out> itself is named after the backend)
  --all                           fetch every backend declared for the platform
  --dry-run                       resolve and print assets without downloading
  -h, --help                      show this help

Exit status is non-zero on a missing manifest entry, missing digest, size or
SHA-256 mismatch, unsafe archive path or missing llama-server.`;
}

function parse() {
  let parsed;
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: false,
      strict: true,
      options: {
        os: { type: 'string' },
        arch: { type: 'string' },
        backend: { type: 'string' },
        out: { type: 'string' },
        all: { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (error) {
    throw new Error(`${error.message}\n\n${usage()}`);
  }
  const values = parsed.values;
  if (values.help) {
    console.log(usage());
    process.exit(0);
  }
  const os = values.os ?? defaultOS();
  const arch = values.arch ?? defaultArch();
  if (!SUPPORTED_OS.has(os)) {
    throw new Error(`unsupported --os "${os}" (expected windows, linux or darwin)`);
  }
  if (!SUPPORTED_ARCH.has(arch)) {
    throw new Error(`unsupported --arch "${arch}" (expected amd64 or arm64)`);
  }
  if (!values.out) {
    throw new Error(`--out is required\n\n${usage()}`);
  }
  if (values.all && values.backend) {
    throw new Error('use either --all or --backend, not both');
  }
  if (!values.all && !values.backend) {
    throw new Error(`--backend is required unless --all is set\n\n${usage()}`);
  }
  if (values.backend && !SUPPORTED_BACKENDS.has(values.backend)) {
    throw new Error(
      `unsupported --backend "${values.backend}" (expected cpu, cuda, vulkan or metal)`,
    );
  }
  return {
    os,
    arch,
    backend: values.backend,
    out: resolve(values.out),
    all: values.all,
    dryRun: values['dry-run'],
  };
}

function defaultOS() {
  switch (process.platform) {
    case 'win32':
      return 'windows';
    case 'darwin':
      return 'darwin';
    case 'linux':
      return 'linux';
    default:
      throw new Error(`unsupported host platform "${process.platform}"; pass --os`);
  }
}

function defaultArch() {
  switch (process.arch) {
    case 'x64':
      return 'amd64';
    case 'arm64':
      return 'arm64';
    default:
      throw new Error(`unsupported host architecture "${process.arch}"; pass --arch`);
  }
}

async function loadManifest() {
  let raw;
  try {
    raw = await readFile(MANIFEST_PATH, 'utf8');
  } catch (error) {
    throw new Error(`cannot read manifest ${MANIFEST_PATH}: ${error.message}`);
  }
  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch (error) {
    throw new Error(`invalid JSON in ${MANIFEST_PATH}: ${error.message}`);
  }
  if (manifest?.schemaVersion !== 1) {
    throw new Error(`unsupported manifest schemaVersion ${manifest?.schemaVersion} (expected 1)`);
  }
  const upstream = manifest.upstream;
  if (!upstream || typeof upstream.repository !== 'string' || typeof upstream.tag !== 'string') {
    throw new Error('manifest.upstream must declare repository and tag');
  }
  const baseUrl = upstream.baseUrl ?? buildBaseUrl(upstream.repository, upstream.tag);
  if (!/^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._/-]+\/$/.test(baseUrl)) {
    throw new Error(`invalid upstream.baseUrl in manifest: ${baseUrl}`);
  }
  if (!manifest.platforms || typeof manifest.platforms !== 'object') {
    throw new Error('manifest.platforms must be an object');
  }
  return { ...manifest, baseUrl };
}

function buildBaseUrl(repository, tag) {
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repository) || !ASSET_RE.test(tag)) {
    throw new Error(`invalid upstream repository/tag: ${repository}@${tag}`);
  }
  return `https://github.com/${repository}/releases/download/${tag}/`;
}

function selectBackends(manifest, options) {
  const platformKey = `${options.os}/${options.arch}`;
  const platform = manifest.platforms[platformKey];
  if (!platform || typeof platform !== 'object') {
    const available = Object.keys(manifest.platforms).sort().join(', ');
    throw new Error(`no runtime for ${platformKey} in manifest (available: ${available})`);
  }
  const selected = options.all
    ? Object.keys(platform).sort().map((name) => [name, platform[name]])
    : [[options.backend, platform[options.backend]]];
  if (selected.some(([, entry]) => !entry)) {
    const available = Object.keys(platform).sort().join(', ');
    throw new Error(
      `no backend "${options.backend}" for ${platformKey} in manifest (available: ${available})`,
    );
  }
  return selected.map(([backend, entry]) => ({
    backend,
    assets: validateEntry(platformKey, backend, entry, manifest.baseUrl),
  }));
}

function validateEntry(platformKey, backend, entry, baseUrl) {
  if (!entry || typeof entry !== 'object') {
    throw new Error(`missing manifest entry for ${platformKey}/${backend}`);
  }
  if (!Array.isArray(entry.assets) || entry.assets.length === 0) {
    throw new Error(`manifest entry ${platformKey}/${backend} has no assets`);
  }
  return entry.assets.map((asset, index) => {
    const label = `${platformKey}/${backend} asset #${index + 1}`;
    if (!asset || typeof asset !== 'object') {
      throw new Error(`invalid ${label}`);
    }
    if (typeof asset.asset !== 'string' || !ASSET_RE.test(asset.asset)) {
      throw new Error(`invalid asset name for ${label}: ${String(asset.asset)}`);
    }
    if (asset.format !== 'zip' && asset.format !== 'tar.gz') {
      throw new Error(`unsupported format for ${label}: ${String(asset.format)}`);
    }
    if (typeof asset.sha256 !== 'string' || !SHA256_RE.test(asset.sha256.toLowerCase())) {
      throw new Error(`missing or invalid SHA-256 for ${label} (${asset.asset})`);
    }
    if (!Number.isSafeInteger(asset.size) || asset.size <= 0) {
      throw new Error(`missing or invalid size for ${label} (${asset.asset})`);
    }
    return {
      kind: typeof asset.kind === 'string' ? asset.kind : 'runtime',
      asset: asset.asset,
      format: asset.format,
      sha256: asset.sha256.toLowerCase(),
      size: asset.size,
      url: baseUrl + asset.asset,
    };
  });
}

function destinationFor(out, backend, all) {
  if (!all && basename(out).toLowerCase() === backend.toLowerCase()) {
    return out;
  }
  return join(out, backend);
}

function spawn(command, args) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  if (result.error) {
    const hint = result.error.code === 'ENOENT' ? ` (${command} not found)` : '';
    throw new Error(`cannot run ${command}${hint}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(`${command} ${args.join(' ')} failed with exit ${result.status}${detail ? `: ${detail}` : ''}`);
  }
  return result.stdout ?? '';
}

function tarCommand() {
  if (process.platform !== 'win32') {
    return 'tar';
  }
  // Git Bash ships GNU tar, which cannot read ZIP. System32 tar.exe is bsdtar
  // and handles both ZIP and tar.gz on Windows 10+.
  const systemRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  return join(systemRoot, 'System32', 'tar.exe');
}

function listArchive(archive, format) {
  let output;
  if (format === 'tar.gz') {
    output = spawn(tarCommand(), ['-tzf', archive]);
  } else if (process.platform === 'win32') {
    output = spawn(tarCommand(), ['-tf', archive]);
  } else {
    output = spawn('unzip', ['-Z1', archive]);
  }
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function assertSafeArchivePaths(names, asset) {
  for (const name of names) {
    const normalized = name.replaceAll('\\', '/');
    const segments = normalized.split('/');
    if (
      normalized.includes('\0') ||
      normalized.startsWith('/') ||
      /^[A-Za-z]:\//.test(normalized) ||
      segments.includes('..')
    ) {
      throw new Error(`unsafe archive path in ${asset}: ${JSON.stringify(name)}`);
    }
  }
}

function extractArchive(archive, format, destination) {
  if (format === 'tar.gz') {
    spawn(tarCommand(), ['-xzf', archive, '-C', destination]);
    return;
  }
  if (process.platform === 'win32') {
    spawn(tarCommand(), ['-xf', archive, '-C', destination]);
    return;
  }
  spawn('unzip', ['-q', archive, '-d', destination]);
}

async function walk(root) {
  const files = [];
  const entries = await readdir(root, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full)));
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      files.push(full);
    }
  }
  return files;
}

async function findServer(root, goos) {
  const name = goos === 'windows' ? 'llama-server.exe' : 'llama-server';
  const matches = [];
  for (const file of await walk(root)) {
    if (basename(file) === name) {
      const info = await stat(file);
      if (info.isFile()) {
        matches.push(file);
      }
    }
  }
  if (matches.length === 0) {
    throw new Error(`archive does not contain ${name}`);
  }
  if (matches.length > 1) {
    throw new Error(`archive contains more than one ${name}: ${matches.join(', ')}`);
  }
  return matches[0];
}

async function inside(root, candidate) {
  const [rootReal, candidateReal] = await Promise.all([realpath(root), realpath(candidate)]);
  const rel = relative(rootReal, candidateReal);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

async function hashFile(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KiB', 'MiB', 'GiB'];
  let value = bytes;
  let unit = -1;
  do {
    value /= 1024;
    unit += 1;
  } while (value >= 1024 && unit < units.length - 1);
  return `${value.toFixed(1)} ${units[unit]}`;
}

async function download(asset, destination, expected) {
  console.error(`  downloading ${asset.asset} (${formatBytes(asset.size)})`);
  let response;
  try {
    response = await fetch(asset.url, {
      redirect: 'follow',
      headers: { 'accept-encoding': 'identity', 'user-agent': 'codemap-runtime-fetch/1' },
    });
  } catch (error) {
    throw new Error(`download failed for ${asset.asset}: ${error.message}`);
  }
  if (!response.ok || !response.body) {
    throw new Error(`download failed for ${asset.asset}: HTTP ${response.status}`);
  }
  const hash = createHash('sha256');
  let received = 0;
  let lastReported = 0;
  const meter = new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      received += chunk.length;
      if (asset.size >= 8 * 1024 * 1024 && received - lastReported >= asset.size / 10) {
        lastReported = received;
        const percent = Math.min(99, Math.floor((received / asset.size) * 100));
        console.error(`    ${percent}% (${formatBytes(received)})`);
      }
      callback(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(destination));
  } catch (error) {
    throw new Error(`cannot write ${asset.asset}: ${error.message}`);
  }
  const actualHash = hash.digest('hex');
  const actualSize = (await stat(destination)).size;
  if (actualSize !== expected.size) {
    throw new Error(
      `size mismatch for ${asset.asset}: expected ${expected.size} bytes, got ${actualSize}`,
    );
  }
  if (actualHash !== expected.sha256) {
    throw new Error(
      `SHA-256 mismatch for ${asset.asset}:\n  expected ${expected.sha256}\n  actual   ${actualHash}`,
    );
  }
  console.error(`  verified sha256 ${actualHash}`);
}

async function prepareBackend(backend, assets, goos, outDir, temporary) {
  const extractions = [];
  for (const [index, asset] of assets.entries()) {
    const assetDir = join(temporary, `asset-${index}-${backend}`);
    await mkdir(assetDir, { recursive: true });
    const archive = join(assetDir, asset.asset);
    await download(asset, archive, asset);
    assertSafeArchivePaths(listArchive(archive, asset.format), asset.asset);
    const extractDir = join(assetDir, 'extract');
    await mkdir(extractDir, { recursive: true });
    extractArchive(archive, asset.format, extractDir);
    extractions.push({ asset, root: extractDir });
  }

  const primary = extractions[0];
  const serverSource = await findServer(primary.root, goos);
  const serverName = goos === 'windows' ? 'llama-server.exe' : 'llama-server';

  const plan = new Map();
  plan.set(serverName, { source: serverSource, mode: goos === 'windows' ? 0o644 : 0o755 });

  for (const { asset, root } of extractions) {
    const names = new Set();
    for (const file of await walk(root)) {
      const name = basename(file);
      if (LIBRARY_RE.test(name) || SHARED_OBJECT_RE.test(name)) {
        if (!(await inside(root, file))) {
          throw new Error(`refusing to copy ${name} outside the extracted archive (${asset.asset})`);
        }
        names.add(name);
        const existing = plan.get(name);
        if (existing && existing.source !== file) {
          const [a, b] = await Promise.all([stat(existing.source), stat(file)]);
          if (a.size !== b.size || (await hashFile(existing.source)) !== (await hashFile(file))) {
            throw new Error(
              `conflicting shared library ${name} in ${asset.asset} and ${existing.source}`,
            );
          }
          continue;
        }
        plan.set(name, { source: file, mode: 0o644 });
      }
    }
    if (asset.kind === 'cuda-runtime') {
      const hasCudaRuntime = [...names].some((name) => /^(lib)?(cudart|cublas)/i.test(name));
      if (!hasCudaRuntime) {
        throw new Error(
          `CUDA runtime asset ${asset.asset} contains no cudart/cublas libraries; refusing to package a CUDA backend that cannot load`,
        );
      }
    }
  }

  for (const { asset, root } of extractions) {
    for (const file of await walk(root)) {
      const name = basename(file);
      if (!LICENSE_RE.test(name) || name === serverName) {
        continue;
      }
      if (!(await inside(root, file))) {
        throw new Error(`refusing to copy ${name} outside the extracted archive (${asset.asset})`);
      }
      let destinationName = name;
      if (plan.has(destinationName) && plan.get(destinationName).source !== file) {
        const prefix = asset.kind.replace(/[^A-Za-z0-9._-]/g, '-');
        destinationName = `${prefix}-${name}`;
        let counter = 2;
        while (plan.has(destinationName) && plan.get(destinationName).source !== file) {
          destinationName = `${prefix}-${counter}-${name}`;
          counter += 1;
        }
      }
      plan.set(destinationName, { source: file, mode: 0o644 });
    }
  }

  await mkdir(outDir, { recursive: true });
  let total = 0;
  for (const [name, entry] of [...plan.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const destination = join(outDir, name);
    await copyFile(entry.source, destination);
    if (process.platform !== 'win32' && goos !== 'windows') {
      await chmod(destination, entry.mode);
    }
    total += (await stat(destination)).size;
  }
  return { files: plan.size, bytes: total, server: join(outDir, serverName) };
}

async function main() {
  if (typeof fetch !== 'function') {
    throw new Error('Node 22 or newer is required (global fetch is unavailable)');
  }
  const options = parse();
  const manifest = await loadManifest();
  const selected = selectBackends(manifest, options);

  if (options.dryRun) {
    for (const entry of selected) {
      const outDir = destinationFor(options.out, entry.backend, options.all);
      console.log(`[dry-run] ${options.os}/${options.arch} ${entry.backend}`);
      for (const asset of entry.assets) {
        console.log(`  asset:  ${asset.asset} (${asset.kind})`);
        console.log(`  url:    ${asset.url}`);
        console.log(`  size:   ${asset.size} bytes (${formatBytes(asset.size)})`);
        console.log(`  sha256: ${asset.sha256}`);
      }
      console.log(`  out:    ${outDir}`);
    }
    console.log('[dry-run] no download performed');
    return;
  }

  const temporary = await mkdtemp(join(tmpdir(), 'codemap-llama-'));
  const failures = [];
  try {
    for (const entry of selected) {
      const outDir = destinationFor(options.out, entry.backend, options.all);
      console.log(`${options.os}/${options.arch} ${entry.backend}`);
      try {
        const result = await prepareBackend(
          entry.backend,
          entry.assets,
          options.os,
          outDir,
          temporary,
        );
        console.log(
          `  -> ${outDir} (${result.files} files, ${formatBytes(result.bytes)}, ${basename(result.server)} present)`,
        );
      } catch (error) {
        failures.push(`${entry.backend}: ${error.message}`);
      }
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  if (failures.length > 0) {
    throw new Error(`runtime fetch failed:\n- ${failures.join('\n- ')}`);
  }
}

main().catch((error) => {
  console.error(`fetch-llama-runtime: ${error.message}`);
  process.exit(1);
});
