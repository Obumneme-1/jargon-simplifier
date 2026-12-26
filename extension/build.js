'use strict';

const fs = require('node:fs');
const path = require('node:path');

const rootDirectory = __dirname;
const sourceDirectory = path.join(rootDirectory, 'src');
const outputDirectory = path.join(rootDirectory, 'extension');
const manifestPath = path.join(rootDirectory, 'manifest.json');

const productionFiles = Object.freeze([
  'background/background.js',
  'content/content.js',
  'content/content.css',
  'popup/popup.html',
  'popup/popup.js',
  'popup/popup.css',
  'settings/settings.html',
  'settings/settings.js',
  'settings/settings.css',
  'glossary/glossary.html',
  'glossary/glossary.js',
  'glossary/glossary.css',
  'welcome/welcome.html',
  'welcome/welcome.js',
  'welcome/welcome.css'
]);

const expectedPermissions = ['storage', 'activeTab', 'scripting'];
const expectedHostPermissions = ['https://jargon-simplifier-proxy.clintonmadu800.workers.dev/*', '<all_urls>'];
const proxyEndpoint = 'https://jargon-simplifier-proxy.clintonmadu800.workers.dev';

build();

function build() {
  fs.rmSync(outputDirectory, { recursive: true, force: true });
  fs.mkdirSync(outputDirectory, { recursive: true });

  copyFile(manifestPath, path.join(outputDirectory, 'manifest.json'));
  for (const relativePath of productionFiles) {
    copyFile(
      path.join(sourceDirectory, relativePath),
      path.join(outputDirectory, relativePath)
    );
  }

  validateArtifact(outputDirectory);
  process.stdout.write(`Built Chrome extension artifact at ${path.relative(process.cwd(), outputDirectory)}\n`);
}

function copyFile(sourcePath, destinationPath) {
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Required production file is missing: ${path.relative(rootDirectory, sourcePath)}`);
  }
  fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
  fs.copyFileSync(sourcePath, destinationPath);
}

function validateArtifact(directory) {
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
  if (manifest.manifest_version !== 3) {
    throw new Error('The manifest must use Manifest V3.');
  }
  if (!Array.isArray(manifest.permissions) || !sameArray(manifest.permissions, expectedPermissions)) {
    throw new Error(`Manifest permissions must equal ${JSON.stringify(expectedPermissions)}.`);
  }
  if (
    !Array.isArray(manifest.host_permissions) ||
    !sameArray(manifest.host_permissions, expectedHostPermissions)
  ) {
    throw new Error(`Manifest host permissions must equal ${JSON.stringify(expectedHostPermissions)}.`);
  }
  if (manifest.optional_host_permissions || manifest.externally_connectable) {
    throw new Error('The manifest must not declare optional hosts or external connections.');
  }
  if (!manifest.background || manifest.background.service_worker !== 'background/background.js') {
    throw new Error('The manifest must declare the classic background service worker.');
  }
  if (manifest.background.type) {
    throw new Error('The background service worker must be a classic script.');
  }

  const artifactFiles = listFiles(directory).map((filePath) =>
    path.relative(directory, filePath).split(path.sep).join('/')
  );
  const expectedFiles = ['manifest.json', ...productionFiles].sort();
  if (!sameArray(artifactFiles.sort(), expectedFiles)) {
    throw new Error('The artifact contains files outside the production allowlist.');
  }

  const javascriptFiles = artifactFiles.filter((filePath) => filePath.endsWith('.js'));
  for (const javascriptFile of javascriptFiles) {
    const source = fs.readFileSync(path.join(directory, javascriptFile), 'utf8');
    if (javascriptFile !== 'background/background.js' && source.includes('fetch(')) {
      throw new Error(`Production fetch calls are only allowed in background/background.js: ${javascriptFile}`);
    }
    if (
      javascriptFile !== 'background/background.js' &&
      /\b(?:XMLHttpRequest|sendBeacon|WebSocket)\b/.test(source)
    ) {
      throw new Error(`Alternative network APIs are not allowed in ${javascriptFile}.`);
    }
  }

  const backgroundSource = fs.readFileSync(
    path.join(directory, 'background', 'background.js'),
    'utf8'
  );
  const fetchCount = (backgroundSource.match(/\bfetch\s*\(/g) || []).length;
  if (fetchCount !== 1 || !backgroundSource.includes(proxyEndpoint)) {
    throw new Error('The background must contain exactly one NVIDIA chat-completions fetch call.');
  }
  const backgroundUrls = backgroundSource.match(/https?:\/\/[^\s'"`]+/g) || [];
  if (backgroundUrls.some((url) => !url.startsWith(proxyEndpoint))) {
    throw new Error('The background may only use the fixed NVIDIA endpoint.');
  }

  const htmlFiles = artifactFiles.filter((filePath) => filePath.endsWith('.html'));
  for (const htmlFile of htmlFiles) {
    const source = fs.readFileSync(path.join(directory, htmlFile), 'utf8');
    const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
    for (const match of source.matchAll(scriptPattern)) {
      if (!/\bsrc\s*=\s*["'][^"']+["']/i.test(match[1]) || match[2].trim()) {
        throw new Error(`Extension HTML contains inline JavaScript: ${htmlFile}`);
      }
    }
    if (/\s+on[a-z]+\s*=/i.test(source)) {
      throw new Error(`Extension HTML contains an inline event handler: ${htmlFile}`);
    }
  }

  const contentScripts = (manifest.content_scripts || []).flatMap((entry) => entry.js || []);
  for (const contentScript of contentScripts) {
    const source = fs.readFileSync(path.join(directory, contentScript), 'utf8');
    if (
      /\bimport\s*\(/i.test(source) ||
      /\bimport\s+[^;]+/i.test(source) ||
      /\bexport\s+/i.test(source)
    ) {
      throw new Error(`Content scripts must be classic scripts: ${contentScript}`);
    }
  }
}

function listFiles(directory, prefix = '') {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const relativePath = prefix ? path.join(prefix, entry.name) : entry.name;
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFiles(absolutePath, relativePath));
    } else if (entry.isFile()) {
      files.push(absolutePath);
    }
  }
  return files;
}

function sameArray(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
