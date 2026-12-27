import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { NAVIGATION_ITEMS } from '../app/navigation';

const SECRET_PATTERNS: ReadonlyArray<[string, RegExp]> = [
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['Google API key', /AIza[0-9A-Za-z_-]{35}/],
  ['OpenAI-style key', /\bsk-[A-Za-z0-9]{20,}/],
  ['GitHub classic token', /\bghp_[A-Za-z0-9]{36}/],
  ['GitHub fine-grained token', /\bgithub_pat_[A-Za-z0-9_]{20,}/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/],
];

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

function walkFiles(dir: string, options: { skipDirs?: string[] } = {}): string[] {
  const skipDirs = new Set(options.skipDirs ?? []);
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      files.push(...walkFiles(fullPath, options));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

test('package.json declares npm test, Node requirements, and only used runtime dependencies', () => {
  const pkg = readJson<{
    name: string;
    scripts: Record<string, string>;
    engines: Record<string, string>;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  }>('package.json');

  assert.notEqual(pkg.name, 'react-example');
  assert.equal(pkg.scripts.test, 'node --import ./scripts/node-test-user-info.mjs --import tsx --test src/tests');
  assert.equal(pkg.scripts.lint, 'tsc --noEmit');
  const nodeEngine = pkg.engines.node ?? '';
  assert.ok(nodeEngine.includes('20.19'));
  assert.ok(nodeEngine.includes('22.12'));
  assert.equal(pkg.engines.npm, '>=10.0.0');

  for (const removed of ['express', 'dotenv', '@google/genai']) {
    assert.equal(removed in pkg.dependencies, false, `${removed} must be removed`);
  }
  assert.equal('esbuild' in pkg.devDependencies, false, 'root esbuild pin must be removed');
  assert.equal('@types/express' in pkg.devDependencies, false);
  assert.equal('autoprefixer' in pkg.devDependencies, false);
  assert.ok(pkg.dependencies['react-is'], 'react-is peer dependency must be declared');
  assert.equal((pkg.scripts.clean ?? '').includes('rm -rf'), false, 'clean script must work on Windows');
});

test('npm is the only package manager and the lock file is committed', () => {
  assert.equal(fs.existsSync('package-lock.json'), true);
  assert.equal(fs.existsSync('bun.lock'), false);
  const lock = readJson<{ lockfileVersion: number; packages: Record<string, { version?: string }> }>(
    'package-lock.json',
  );
  assert.ok(lock.lockfileVersion >= 3);
  assert.ok(lock.packages['node_modules/react-is']?.version, 'react-is must be in the lock file');
  assert.ok(lock.packages['node_modules/esbuild']?.version, 'esbuild must be in the lock file');
  assert.equal(lock.packages['node_modules/esbuild']?.version?.startsWith('0.28.'), true);
});

test('AI Studio and Gemini boilerplate is removed from project files', () => {
  assert.equal(fs.existsSync('metadata.json'), false);
  const files = ['README.md', '.env.example', 'index.html', 'vite.config.ts'];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(/AI Studio|ai\.studio|GEMINI_API_KEY|MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API/i.test(content), false, file);
  }
  for (const file of walkFiles('src', { skipDirs: ['tests'] })) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(/AI Studio|ai\.studio|GEMINI_API_KEY/.test(content), false, file);
  }
});

test('README documents Windows-compatible npm setup and Node requirements', () => {
  const readme = fs.readFileSync('README.md', 'utf8');
  assert.ok(readme.includes('^20.19.0 || >=22.12.0'));
  assert.ok(readme.includes('npm ci'));
  assert.ok(readme.includes('npm run build'));
  assert.ok(readme.includes('npm run lint'));
  assert.ok(readme.includes('npm test'));
  assert.ok(readme.includes('package-lock.json'));
  assert.equal(readme.includes('--legacy-peer-deps'), true, 'README should warn against legacy peer deps');
  assert.ok(readme.includes('Do not use `--legacy-peer-deps`'));
});

test('.gitignore excludes dependencies, build output, env files, and private keys', () => {
  const gitignore = fs.readFileSync('.gitignore', 'utf8');
  for (const entry of ['node_modules/', 'dist/', '.env', '.env.*', '!.env.example', '*.pem', '*.key', 'coverage/']) {
    assert.ok(gitignore.includes(entry), `Missing .gitignore entry: ${entry}`);
  }
});

test('vite.config.ts uses import.meta.dirname and no legacy __dirname', () => {
  const config = fs.readFileSync('vite.config.ts', 'utf8');
  assert.equal(config.includes('__dirname'), false);
  assert.ok(config.includes('import.meta.dirname'));
});

test('all twelve routes use route-level lazy loading and keep their paths', () => {
  const router = fs.readFileSync(path.join('src', 'app', 'router.tsx'), 'utf8');
  assert.ok(router.includes("import { lazy } from 'react'"));
  assert.equal((router.match(/lazy\(/g) ?? []).length >= 13, true);
  for (const item of NAVIGATION_ITEMS) {
    assert.ok(router.includes(`path="${item.path}"`), `Route ${item.path} missing`);
  }
  const shell = fs.readFileSync(path.join('src', 'app', 'AppShell.tsx'), 'utf8');
  assert.ok(shell.includes('<Suspense'));
});

test('source and config files contain no credential-like values or private key files', () => {
  const files = [
    ...walkFiles('src'),
    ...walkFiles('scripts'),
    'README.md',
    '.env.example',
    '.gitignore',
    'index.html',
    'package.json',
    'vite.config.ts',
  ];
  for (const file of files) {
    if (file.endsWith('f11Stabilization.test.ts')) continue;
    const content = fs.readFileSync(file, 'utf8');
    for (const [label, pattern] of SECRET_PATTERNS) {
      assert.equal(pattern.test(content), false, `${label} pattern found in ${file}`);
    }
  }
  const rootEntries = fs.readdirSync('.').filter((name) => name.startsWith('.env'));
  assert.deepEqual(rootEntries, ['.env.example']);
});

test('production build output, when present, contains no credentials, source maps, or env files', () => {
  if (!fs.existsSync('dist')) return;
  const files = walkFiles('dist');
  assert.ok(files.length > 0);
  for (const file of files) {
    const base = path.basename(file);
    assert.equal(base.startsWith('.env'), false, `Env file in dist: ${file}`);
    assert.equal(/\.(map|pem|key|p12|pfx)$/i.test(base), false, `Private or map file in dist: ${file}`);
    if (/\.(js|css|html|json|txt)$/i.test(base)) {
      const content = fs.readFileSync(file, 'utf8');
      for (const [label, pattern] of SECRET_PATTERNS) {
        assert.equal(pattern.test(content), false, `${label} pattern found in ${file}`);
      }
      assert.equal(/GEMINI_API_KEY|AI Studio|ai\.studio/i.test(content), false, `Boilerplate in ${file}`);
    }
  }
});
