'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { spawnSync } = require('node:child_process');

const extensionRoot = path.join(__dirname, '..');
const artifactRoot = path.join(extensionRoot, 'extension');

const expectedArtifactFiles = [
  'background/background.js',
  'content/content.css',
  'content/content.js',
  'glossary/glossary.css',
  'glossary/glossary.html',
  'glossary/glossary.js',
  'manifest.json',
  'popup/popup.css',
  'popup/popup.html',
  'popup/popup.js',
  'settings/settings.css',
  'settings/settings.html',
  'settings/settings.js',
  'welcome/welcome.css',
  'welcome/welcome.html',
  'welcome/welcome.js'
].sort();

const requiredStylesheets = [
  'content/content.css',
  'popup/popup.css',
  'settings/settings.css',
  'glossary/glossary.css',
  'welcome/welcome.css'
];

test('artifact manifest has the exact MV3 permission boundary', () => {
  const manifest = readJson('manifest.json');
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['storage', 'activeTab', 'scripting']);
  assert.deepEqual(manifest.host_permissions, [
    'https://jargon-simplifier-proxy.clintonmadu800.workers.dev/*',
    '<all_urls>'
  ]);
  assert.equal(Object.prototype.hasOwnProperty.call(manifest, 'optional_host_permissions'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(manifest, 'externally_connectable'), false);
  assert.equal(manifest.background.service_worker, 'background/background.js');
  assert.equal(manifest.background.type, undefined);
  assert.equal(manifest.action.default_popup, 'popup/popup.html');
  assert.equal(manifest.options_page, 'settings/settings.html');
  assert.match(manifest.content_security_policy.extension_pages, /script-src 'self'/);
  assert.match(manifest.content_security_policy.extension_pages, /object-src 'self'/);
  assert.match(manifest.content_security_policy.extension_pages, /connect-src 'self' https:\/\/jargon-simplifier-proxy\.clintonmadu800\.workers\.dev/);
});

test('declared service worker and content scripts exist', () => {
  const manifest = readJson('manifest.json');
  assert.ok(isFile(manifest.background.service_worker));
  assert.ok(manifest.content_scripts.length > 0);
  for (const declaration of manifest.content_scripts) {
    for (const javascriptFile of declaration.js || []) {
      assert.ok(isFile(javascriptFile), `${javascriptFile} should exist`);
    }
    for (const stylesheetFile of declaration.css || []) {
      assert.ok(isFile(stylesheetFile), `${stylesheetFile} should exist`);
    }
    assert.deepEqual(declaration.matches, ['<all_urls>']);
    assert.equal(declaration.run_at, 'document_idle');
    assert.equal(declaration.all_frames, false);
  }
});

test('artifact contains only the production allowlist', () => {
  assert.deepEqual(listArtifactFiles(), expectedArtifactFiles);
  for (const stalePath of [
    'shared/ai-client.js',
    'shared/storage.js',
    'content/content-bundled.js',
    'tests/extension.test.js',
    'test-runner.html'
  ]) {
    assert.equal(isFile(stalePath), false, `${stalePath} must not be shipped`);
  }
});

test('every production fetch call is confined to the background worker', () => {
  const javascriptFiles = listArtifactFiles().filter((filePath) => filePath.endsWith('.js'));
  for (const javascriptFile of javascriptFiles) {
    const source = fs.readFileSync(path.join(artifactRoot, javascriptFile), 'utf8');
    const fetchCount = (source.match(/\bfetch\s*\(/g) || []).length;
    if (javascriptFile === 'background/background.js') {
      assert.equal(fetchCount, 1);
      assert.match(source, /https:\/\/jargon-simplifier-proxy\.clintonmadu800\.workers\.dev/);
    } else {
      assert.equal(fetchCount, 0, `${javascriptFile} must not contain fetch calls`);
    }
  }
});

test('production code uses no alternative network APIs outside the background', () => {
  for (const javascriptFile of listArtifactFiles().filter((filePath) => filePath.endsWith('.js'))) {
    if (javascriptFile === 'background/background.js') {
      continue;
    }
    const source = fs.readFileSync(path.join(artifactRoot, javascriptFile), 'utf8');
    assert.doesNotMatch(source, /\b(?:XMLHttpRequest|sendBeacon|WebSocket)\b/);
  }
});

test('extension HTML has only external scripts and no inline handlers', () => {
  for (const htmlFile of listArtifactFiles().filter((filePath) => filePath.endsWith('.html'))) {
    const source = fs.readFileSync(path.join(artifactRoot, htmlFile), 'utf8');
    const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
    let scriptCount = 0;
    for (const match of source.matchAll(scriptPattern)) {
      scriptCount += 1;
      assert.match(match[1], /\bsrc\s*=\s*["'][^"']+["']/i);
      assert.equal(match[2].trim(), '');
    }
    assert.ok(scriptCount > 0, `${htmlFile} should load external JavaScript`);
    assert.doesNotMatch(source, /\s+on[a-z]+\s*=/i);
  }
});

test('declared content scripts are classic and have no module syntax', () => {
  const manifest = readJson('manifest.json');
  for (const declaration of manifest.content_scripts || []) {
    assert.notEqual(declaration.type, 'module');
    for (const javascriptFile of declaration.js || []) {
      const source = fs.readFileSync(path.join(artifactRoot, javascriptFile), 'utf8');
      assert.doesNotMatch(source, /\bimport\s*\(/);
      assert.doesNotMatch(source, /\bimport\s+[^;]+/);
      assert.doesNotMatch(source, /\bexport\s+/);
    }
  }
});

test('every required stylesheet visibly defines the three theme colors', () => {
  for (const stylesheet of requiredStylesheets) {
    const source = fs.readFileSync(path.join(artifactRoot, stylesheet), 'utf8');
    assert.match(source, /#F8FAFC/, `${stylesheet} should use #F8FAFC`);
    assert.match(source, /#1E293B/, `${stylesheet} should use #1E293B`);
    assert.match(source, /#0F766E/, `${stylesheet} should use #0F766E`);
  }
});

test('production defaults contain no embedded API credential', () => {
  const productionText = listArtifactFiles()
    .filter((filePath) => filePath.endsWith('.js') || filePath.endsWith('.json') || filePath.endsWith('.html'))
    .map((filePath) => fs.readFileSync(path.join(artifactRoot, filePath), 'utf8'))
    .join('\n');
  assert.doesNotMatch(productionText, /nvapi-[A-Za-z0-9_-]{8,}/i);
  assert.doesNotMatch(productionText, /Bearer\s+[A-Za-z0-9_-]{16,}/);
});

test('content script does not read or write chrome storage directly', () => {
  const source = fs.readFileSync(path.join(artifactRoot, 'content', 'content.js'), 'utf8');
  assert.doesNotMatch(source, /chrome\.storage\.(?:local|sync)\b/);
  assert.match(source, /chrome\.storage\.onChanged/);
});

test('a repeated build reproduces the committed artifact byte-for-byte', () => {
  const before = hashArtifact();
  const result = spawnSync(process.execPath, ['build.js'], {
    cwd: extensionRoot,
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.deepEqual(hashArtifact(), before);
});

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(artifactRoot, relativePath), 'utf8'));
}

function isFile(relativePath) {
  return fs.existsSync(path.join(artifactRoot, relativePath));
}

function listArtifactFiles(directory = artifactRoot, prefix = '') {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const relativePath = prefix ? path.join(prefix, entry.name) : entry.name;
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listArtifactFiles(absolutePath, relativePath));
    } else if (entry.isFile()) {
      files.push(relativePath.split(path.sep).join('/'));
    }
  }
  return files.sort();
}

function hashArtifact() {
  const hashes = {};
  for (const relativePath of listArtifactFiles()) {
    const content = fs.readFileSync(path.join(artifactRoot, relativePath));
    hashes[relativePath] = crypto.createHash('sha256').update(content).digest('hex');
  }
  return hashes;
}
