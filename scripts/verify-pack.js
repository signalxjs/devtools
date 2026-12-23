#!/usr/bin/env node

/**
 * @sigx/devtools - Pre-publish pack smoke test
 *
 * Catches packaging bugs that lint/typecheck/test miss:
 *   - missing files in `files` array
 *   - broken `exports` map
 *   - dist/ produced by stale builds
 *
 * What it does:
 *   1. Build the package (delegates to `pnpm run build`).
 *   2. `pnpm pack` the package into a temp dir.
 *   3. Spin up a minimal scratch project with a file: dep on the tarball.
 *   4. `npm install` (pulls peer/runtime deps from the npm registry).
 *   5. `node` import-smoke the published entry point.
 *
 * Usage:
 *   node scripts/verify-pack.js
 *
 * No flags. Exits non-zero on any failure.
 */

import { execSync } from 'child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'fs';
import { gunzipSync } from 'zlib';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { tmpdir } from 'os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

const PACKAGES = ['packages/devtools'];

const sandbox = join(tmpdir(), `sigx-devtools-verify-pack-${Date.now()}`);
const tarballDir = join(sandbox, 'tarballs');
const appDir = join(sandbox, 'app');

function run(cmd, opts = {}) {
    console.log(`$ ${cmd}${opts.cwd ? `  (in ${opts.cwd})` : ''}`);
    execSync(cmd, { stdio: 'inherit', ...opts });
}

function step(label) {
    console.log(`\n▶  ${label}`);
}

function readJson(path) {
    return JSON.parse(readFileSync(path, 'utf-8'));
}

// Extract a single file's text from a gzipped npm tarball using only Node
// built-ins (no `tar`/`yaml` dep, cross-platform). npm/pnpm tarballs store
// entries under `package/`; ustar headers are 512-byte blocks with the name in
// bytes 0..100 and the octal size in bytes 124..136. Entry names here are short
// (`package/package.json`), so no GNU/PAX long-name handling is needed.
function readFileFromTarball(tarballPath, wantName) {
    const buf = gunzipSync(readFileSync(tarballPath));
    for (let offset = 0; offset + 512 <= buf.length; ) {
        const name = buf.subarray(offset, offset + 100).toString('utf-8').replace(/\0.*$/s, '');
        if (name === '') break; // end-of-archive zero blocks
        // Octal size field (bytes 124..136). Fail fast on a malformed header
        // rather than defaulting to 0 and silently desynchronizing the scan.
        const rawSize = buf.subarray(offset + 124, offset + 136).toString('utf-8').replace(/\0.*$/s, '').trim();
        const size = parseInt(rawSize, 8);
        if (!Number.isSafeInteger(size) || size < 0) {
            throw new Error(
                `Malformed tar header for "${name}" in ${tarballPath}: unparseable size field ${JSON.stringify(rawSize)}`
            );
        }
        offset += 512;
        if (offset + size > buf.length) {
            throw new Error(
                `Malformed tar entry "${name}" in ${tarballPath}: payload (${size} bytes) runs past end of archive`
            );
        }
        if (name === wantName) {
            return buf.subarray(offset, offset + size).toString('utf-8');
        }
        offset += Math.ceil(size / 512) * 512;
    }
    throw new Error(`${wantName} not found in ${tarballPath}`);
}

function packPackage(pkgPath) {
    const pkgFullPath = join(rootDir, pkgPath);
    const pkgJson = readJson(join(pkgFullPath, 'package.json'));
    run('pnpm pack --pack-destination ' + JSON.stringify(tarballDir), { cwd: pkgFullPath });
    const tarballs = readdirSync(tarballDir).filter((f) => f.endsWith('.tgz'));
    const safeName = pkgJson.name.replace('@', '').replace('/', '-');
    const match = tarballs.find((f) => f.startsWith(safeName));
    if (!match) {
        throw new Error(`Could not find tarball for ${pkgJson.name} in ${tarballDir}`);
    }
    const tarball = join(tarballDir, match);
    // Read the PUBLISHED manifest from inside the tarball, not the source
    // package.json: `pnpm pack` rewrites workspace `catalog:` specifiers to
    // their concrete ranges (e.g. `^0.12.0`), and that resolved form is what a
    // consumer actually installs. Reading source would leak the literal
    // `catalog:` protocol, which npm cannot resolve.
    const publishedManifest = JSON.parse(readFileFromTarball(tarball, 'package/package.json'));
    return { name: pkgJson.name, version: pkgJson.version, tarball, publishedManifest };
}

function main() {
    step(`Sandbox: ${sandbox}`);
    mkdirSync(tarballDir, { recursive: true });
    mkdirSync(appDir, { recursive: true });

    step('Build package');
    run('pnpm run build:plugin', { cwd: rootDir });

    step('Pack publishable package');
    const packed = PACKAGES.map(packPackage);
    for (const p of packed) {
        console.log(`   📦 ${p.name}@${p.version}  →  ${p.tarball}`);
    }

    step('Create scratch app');
    const deps = Object.fromEntries(
        packed.map((p) => [p.name, `file:${p.tarball.replace(/\\/g, '/')}`])
    );
    // The core packages are peer dependencies — satisfy them from npm using the
    // ranges from the PUBLISHED manifest.
    const plugin = packed.find((p) => p.name === '@sigx/devtools');
    if (!plugin) {
        throw new Error("Expected '@sigx/devtools' among the packed packages, but it was not found");
    }
    Object.assign(deps, plugin.publishedManifest.peerDependencies);
    // The declared types entry must be in the tarball too.
    readFileFromTarball(plugin.tarball, `package/${plugin.publishedManifest.types.replace(/^\.\//, '')}`);
    const appPkg = {
        name: 'sigx-devtools-pack-smoke',
        version: '0.0.0',
        private: true,
        type: 'module',
        scripts: { smoke: 'node smoke.mjs' },
        dependencies: deps,
    };
    writeFileSync(join(appDir, 'package.json'), JSON.stringify(appPkg, null, 2));

    writeFileSync(
        join(appDir, 'smoke.mjs'),
        [
            "import * as devtools from '@sigx/devtools';",
            "if (typeof devtools.devtools !== 'function') throw new Error('@sigx/devtools does not export devtools()');",
            "console.log('✓ @sigx/devtools named exports:', Object.keys(devtools).join(', '));",
            '',
        ].join('\n')
    );

    step('Install scratch app (npm — to avoid pnpm workspace hoisting interference)');
    run('npm install --no-audit --no-fund --loglevel=error', { cwd: appDir });

    step('Run import smoke');
    run('npm run smoke --silent', { cwd: appDir });

    step('✅ Pack smoke test passed');
}

try {
    main();
} catch (err) {
    console.error('\n❌ Pack smoke test failed:', err.message);
    console.error(`   Sandbox preserved for inspection: ${sandbox}`);
    process.exitCode = 1;
    process.exit(1);
}

try {
    rmSync(sandbox, { recursive: true, force: true });
} catch {
    // ignore
}
