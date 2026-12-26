'use strict';

/**
 * End-to-end verification of the rebuilt Jargon Simplifier against real Chrome
 * with a mocked NVIDIA endpoint. No live API key and no real NVIDIA traffic.
 *
 *   npm run test:e2e
 *
 * Requires an installed Google Chrome. Launches the unpacked artifact at
 * extension/extension/ into a temporary profile, scans a local fixture page,
 * clicks through explain / save / mark-known, verifies persistence across an
 * extension reload, and asserts every NVIDIA call was intercepted and came
 * from the background service worker.
 */

const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { createMock } = require('./mock-nvidia.cjs');

const extensionRoot = path.join(__dirname, '..', '..');
const artifactDir = path.join(extensionRoot, 'extension');
const fixturesDir = path.join(__dirname, 'fixtures');
const nvidiaUrl = 'https://integrate.api.nvidia.com/v1/chat/completions';

async function startFixtureServer(dir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const file = path.join(dir, path.basename(req.url));
      fs.readFile(file, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, port, url: `http://127.0.0.1:${port}` });
    });
  });
}

(async () => {
  const nvidia = createMock();
  const { server, port, url } = await startFixtureServer(fixturesDir);
  const fixtureUrl = `${url}/technical-page.html`;

  const userDataDir = path.join(os.tmpdir(), 'jargon-simplifier-e2e-' + Date.now());
  fs.rmSync(userDataDir, { recursive: true, force: true });
  fs.mkdirSync(userDataDir, { recursive: true });

  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chrome',
    headless: true,
    args: [
      `--load-extension=${artifactDir}`,
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-extensions-except=' + artifactDir
    ]
  });

  let failures = [];

  try {
    // Learn the extension id from the background service worker.
    let worker = context.serviceWorkers()[0];
    if (!worker) {
      worker = await context.waitForEvent('serviceworker', { timeout: 30000 });
    }
    const match = worker.url().match(/^chrome-extension:\/\/([^/]+)\//);
    assert.ok(match, 'Expected the extension service worker URL to reveal the extension id');
    const extensionId = match[1];
    const extensionOrigin = `chrome-extension://${extensionId}`;

    // Intercept every NVIDIA request; record anything that tries to escape.
    await context.route(nvidiaUrl + '**', nvidia.handler);
    const badRequests = [];
    context.on('request', (request) => {
      if (request.url().includes('integrate.api.nvidia.com') && !request.url().startsWith(nvidiaUrl)) {
        badRequests.push(request.url());
      }
    });

    // ---------- 1. Settings: save a fake key, choose a level, test connection ----------
    const settingsPage = await context.newPage();
    await settingsPage.goto(`${extensionOrigin}/settings/settings.html`, {
      waitUntil: 'domcontentloaded'
    });
    await settingsPage.fill('input#apiKey', 'fake-e2e-key-12345');
    await settingsPage.selectOption('select#explanationLevel', 'simple');
    await settingsPage.click('button#save-settings-btn');
    await settingsPage.waitForFunction(() => {
      const el = document.querySelector('#settings-status');
      return el && el.textContent === 'Settings saved.';
    });
    assert.equal(
      await settingsPage.inputValue('input#apiKey'),
      'fake-e2e-key-12345',
      'Saved API key should stay masked in the field instead of disappearing'
    );
    assert.match(
      await settingsPage.textContent('#api-key-state'),
      /saved/i,
      'Settings should show that the API key is saved'
    );
    await settingsPage.click('button#test-connection-btn');
    await settingsPage.waitForFunction(() => {
      const el = document.querySelector('#settings-status');
      return el && el.textContent === 'Connection test succeeded.';
    });
    await settingsPage.close();

    // ---------- 2. Scan the fixture page ----------
    const fixturePage = await context.newPage();
    await fixturePage.goto(fixtureUrl, { waitUntil: 'domcontentloaded' });
    await fixturePage.waitForTimeout(1000); // content script settles

    const popupPage = await context.newPage();
    await popupPage.goto(`${extensionOrigin}/popup/popup.html`, {
      waitUntil: 'domcontentloaded'
    });
    await popupPage.waitForFunction(() => {
      const el = document.querySelector('#status-text');
      return el && el.textContent === 'Ready to scan this page.';
    });

    async function runScan() {
      return popupPage.evaluate(async ({ targetUrl }) => {
        const tabs = await chrome.tabs.query({});
        const target = tabs.find((t) => t.url === targetUrl && Number.isInteger(t.id));
        if (!target) {
          throw new Error('Target tab not found: ' + targetUrl);
        }
        return chrome.runtime.sendMessage({ type: 'SCAN_PAGE', tabId: target.id });
      }, { targetUrl: fixtureUrl });
    }

    const scan = await runScan();
    assert.equal(scan.ok, true, 'Scan must succeed: ' + JSON.stringify(scan));
    assert.equal(scan.data.count, 3, 'Expected three terms underlined on the fixture');
    assert.deepEqual(scan.data.terms.sort(), ['API', 'cache', 'polymorphism']);

    await fixturePage.waitForFunction(() => document.querySelectorAll('.jargon-simplifier-term').length === 3);
    const underlined = await fixturePage.evaluate(() =>
      Array.from(document.querySelectorAll('.jargon-simplifier-term')).map((el) => el.textContent)
    );
    assert.ok(underlined.includes('API'), 'Expected API underlined: ' + underlined.join(','));
    assert.ok(underlined.includes('cache'), 'Expected cache underlined: ' + underlined.join(','));
    assert.ok(
      underlined.some((t) => t.toLowerCase() === 'polymorphism'),
      'Expected polymorphism underlined: ' + underlined.join(',')
    );
    // Whole-word guards: negative controls must not be underlined.
    assert.ok(!underlined.includes('caching'), 'caching must not be underlined: ' + underlined.join(','));
    assert.ok(!underlined.includes('APIs'), 'APIs must not be underlined: ' + underlined.join(','));
    assert.ok(
      !underlined.some((t) => t.toLowerCase() === 'polymorphisms'),
      'polymorphisms must not be underlined: ' + underlined.join(',')
    );

    // ---------- 3. Click a term: explanation panel, save to glossary, mark known ----------
    await fixturePage
      .locator('.jargon-simplifier-term')
      .filter({ hasText: /^API$/ })
      .first()
      .click();
    await fixturePage.waitForFunction(() => {
      const save = document.querySelector('.jargon-simplifier-save');
      return save && !save.disabled;
    });
    const explanationText = await fixturePage.evaluate(() => {
      const el = document.querySelector('.jargon-simplifier-explanation');
      return (el && el.textContent) || '';
    });
    const comparisonText = await fixturePage.evaluate(() => {
      const el = document.querySelector('.jargon-simplifier-comparison');
      return (el && el.textContent) || '';
    });
    assert.ok(explanationText.length > 0, 'The panel must render a plain-language explanation.');
    assert.ok(comparisonText.length > 0, 'The panel must render a real-life comparison.');

    await fixturePage.click('.jargon-simplifier-save');
    await fixturePage.waitForFunction(() => {
      const el = document.querySelector('.jargon-simplifier-status');
      return el && el.textContent === 'Saved to glossary.';
    });

    await fixturePage.click('.jargon-simplifier-known');
    await fixturePage.waitForFunction(() => {
      const el = document.querySelector('.jargon-simplifier-status');
      return el && el.textContent === 'Marked as known.';
    });
    await fixturePage.waitForFunction(() => !document.querySelector('.jargon-simplifier-term[data-jargon-term="API"]'));

    // ---------- 4. Rescan: API stays gone, the other two terms remain ----------
    const scan2 = await runScan();
    assert.equal(scan2.ok, true, 'Rescan must succeed: ' + JSON.stringify(scan2));
    assert.equal(scan2.data.count, 2, 'Expected two terms after marking API known');
    await fixturePage.waitForFunction(() => document.querySelectorAll('.jargon-simplifier-term').length === 2);
    const underlined2 = await fixturePage.evaluate(() =>
      Array.from(document.querySelectorAll('.jargon-simplifier-term')).map((el) => el.textContent)
    );
    assert.ok(!underlined2.includes('API'), 'API must stay un-underlined: ' + underlined2.join(','));
    assert.ok(underlined2.some((t) => t.toLowerCase() === 'cache'), underlined2.join(','));
    assert.ok(
      underlined2.some((t) => t.toLowerCase() === 'polymorphism'),
      underlined2.join(',')
    );

    // ---------- 5. Failure handling: HTTP 500 on scan ----------
    nvidia.setHttpFail(true);
    const scanFail = await runScan();
    assert.equal(scanFail.ok, false, 'A failed NVIDIA call must resolve a failed envelope');
    await popupPage.waitForFunction(() => {
      const el = document.querySelector('#status-text');
      return el && /failed/i.test(el.textContent || '');
    }, { timeout: 10000 });
    nvidia.setHttpFail(false);

    // ---------- 6. Failure handling: malformed model response on explanation ----------
    nvidia.setMalformed(true);
    await fixturePage.locator('.jargon-simplifier-term').filter({ hasText: /^cache$/i }).first().click();
    await fixturePage.waitForFunction(() => {
      const el = document.querySelector('.jargon-simplifier-status.jargon-simplifier-error');
      return el !== null;
    }, { timeout: 10000 });
    nvidia.setMalformed(false);

    // ---------- 7. Reload the extension: settings, key, glossary, known words persist ----------
    await popupPage.evaluate(() => chrome.runtime.reload());
    worker =
      (await context.waitForEvent('serviceworker', { timeout: 30000 })) ||
      context.serviceWorkers().find((w) => w.url().includes(extensionId));
    assert.ok(worker, 'Expected a new service worker after the extension reload');

    const settingsPage2 = await context.newPage();
    await settingsPage2.goto(`${extensionOrigin}/settings/settings.html`, {
      waitUntil: 'domcontentloaded'
    });
    await settingsPage2.waitForFunction(() => {
      const el = document.querySelector('#api-key-state');
      return el && /saved/i.test(el.textContent);
    });
    assert.equal(
      await settingsPage2.inputValue('input#apiKey'),
      '',
      'Stored API key must not be echoed back after reopening settings'
    );

    const getSettings = await settingsPage2.evaluate(() => chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }));
    assert.equal(getSettings.ok, true, 'GET_SETTINGS must succeed after reload');
    assert.equal(getSettings.data.hasApiKey, true, 'The API key must persist after reload');
    assert.equal(getSettings.data.level, 'simple', 'The explanation level must persist after reload');

    const glossary = await settingsPage2.evaluate(() => chrome.runtime.sendMessage({ type: 'GET_GLOSSARY' }));
    assert.equal(glossary.ok, true, 'GET_GLOSSARY must succeed after reload');
    assert.equal(glossary.data.length, 1, 'Exactly one glossary record must persist');
    assert.equal(glossary.data[0].word, 'API');
    assert.ok(glossary.data[0].explanation, 'Glossary record must keep its explanation');
    assert.ok(glossary.data[0].comparison, 'Glossary record must keep its comparison');
    assert.equal(glossary.data[0].level, 'simple');
    assert.ok(Number.isInteger(glossary.data[0].timestamp), 'Glossary record must keep its timestamp');

    const known = await settingsPage2.evaluate(() => chrome.runtime.sendMessage({ type: 'GET_KNOWN_WORDS' }));
    assert.equal(known.ok, true);
    assert.deepEqual(known.data, ['api'], 'Known terms must persist after reload');

    await settingsPage2.close();

    // ---------- 8. Theme colors are visibly used ----------
    async function checkColors(page) {
      const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const accent = await page.evaluate(() => {
        const button = document.querySelector('button.primary-button');
        return button ? getComputedStyle(button).backgroundColor : null;
      });
      assert.equal(bodyBg, 'rgb(248, 250, 252)', 'Expected #F8FAFC background: ' + bodyBg);
      assert.equal(accent, 'rgb(15, 118, 110)', 'Expected #0F766E accent: ' + accent);
    }
    await checkColors(popupPage);
    await checkColors(settingsPage2);
    const panelBg = await fixturePage.evaluate(() => {
      const panel = document.querySelector('.jargon-simplifier-panel');
      return panel ? getComputedStyle(panel).backgroundColor : null;
    });
    assert.equal(panelBg, 'rgb(248, 250, 252)', 'Expected #F8FAFC panel background: ' + panelBg);

    // ---------- 8b. Clear highlights works even on a tab with a stale content script ----------
    const clearPage = await context.newPage();
    await clearPage.goto(`${extensionOrigin}/settings/settings.html`, {
      waitUntil: 'domcontentloaded'
    });
    const clearResult = await clearPage.evaluate(async ({ targetUrl }) => {
      const tabs = await chrome.tabs.query({});
      const target = tabs.find((t) => t.url === targetUrl && Number.isInteger(t.id));
      if (!target) {
        throw new Error('Target tab not found: ' + targetUrl);
      }
      return chrome.runtime.sendMessage({ type: 'CLEAR_PAGE_HIGHLIGHTS', tabId: target.id });
    }, { targetUrl: fixtureUrl });
    assert.equal(clearResult.ok, true, 'Clearing highlights must succeed: ' + JSON.stringify(clearResult));
    assert.deepEqual(clearResult.data, { cleared: true });
    await fixturePage.waitForFunction(() => document.querySelectorAll('.jargon-simplifier-term').length === 0);
    await fixturePage.waitForFunction(() => document.querySelector('.jargon-simplifier-panel') === null);
    await clearPage.close();

    // ---------- 9. NVIDIA request hygiene ----------
    assert.equal(
      badRequests.length,
      0,
      'No unmatched NVIDIA-origin request may leave the browser: ' + JSON.stringify(badRequests)
    );
    const nvidiaCalls = nvidia.calls.filter((call) => call.url === nvidiaUrl);
    assert.ok(nvidiaCalls.length > 0, 'Expected NVIDIA requests to have been intercepted by the mock');
    for (const call of nvidiaCalls) {
      if (call.workerUrl) {
        assert.ok(
          call.workerUrl.endsWith('/background/background.js'),
          'Every NVIDIA request must originate from the background service worker: ' + call.workerUrl
        );
      }
    }
    const chatCall = nvidiaCalls.find((call) => call.postData && call.postData.includes('"Term:"'));
    assert.ok(chatCall, 'Expected at least one explanation-style NVIDIA call');
    const body = JSON.parse(chatCall.postData);
    assert.equal(body.model, 'nvidia/nemotron-3.5-super-vl-120b-a12b');
    assert.equal(body.temperature, 0.3);
    assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
    assert.equal(body.stream, false);
    assert.equal(body.response_format.type, 'json_object');

    console.log('E2E: all checks passed');
  } finally {
    await context.close();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error('E2E FAILED:', error);
  process.exit(1);
});
