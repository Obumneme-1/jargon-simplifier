(() => {
  'use strict';

  const elements = {
    statusIndicator: document.getElementById('status-indicator'),
    statusText: document.getElementById('status-text'),
    statGlossary: document.getElementById('stat-glossary'),
    statKnown: document.getElementById('stat-known'),
    scanButton: document.getElementById('scan-btn'),
    clearButton: document.getElementById('clear-btn'),
    openSettingsButton: document.getElementById('open-settings-btn'),
    openGlossaryButton: document.getElementById('open-glossary-btn')
  };

  let activeTab = null;
  let scanPending = false;
  let clearPending = false;

  // Pages where content scripts cannot be injected
  const RESTRICTED_SCHEMES = ['chrome:', 'chrome-extension:', 'edge:', 'moz-extension:', 'about:'];
  function isRestrictedPage(url) {
    if (!url) return true;
    try {
      const u = new URL(url);
      return RESTRICTED_SCHEMES.includes(u.protocol) || u.hostname === 'chrome.google.com';
    } catch {
      return true;
    }
  }

  document.addEventListener('DOMContentLoaded', initialize);

  async function initialize() {
    elements.openSettingsButton.addEventListener('click', openSettings);
    elements.openGlossaryButton.addEventListener('click', openGlossary);
    elements.scanButton.addEventListener('click', scanActiveTab);
    elements.clearButton.addEventListener('click', clearHighlights);

    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      activeTab = tabs && tabs[0] ? tabs[0] : null;
    } catch (error) {
      showError('Unable to identify the active tab.');
      return;
    }

    if (activeTab && isRestrictedPage(activeTab.url)) {
      showError('This page cannot be scanned (restricted page).');
      elements.scanButton.disabled = true;
      elements.clearButton.disabled = true;
    }

    await Promise.all([loadReadiness(), loadCounts()]);
  }

  async function loadReadiness() {
    const response = await sendMessage({ type: 'GET_SETTINGS' });
    if (!response || response.ok !== true) {
      showError(response && response.error ? response.error : 'Unable to load Settings.');
      return;
    }

    if (response.data && response.data.hasApiKey) {
      elements.statusIndicator.className = 'status-indicator ready';
      elements.statusText.textContent = 'Ready to scan this page.';
      elements.scanButton.disabled = false;
    } else {
      elements.statusIndicator.className = 'status-indicator';
      elements.statusText.textContent = 'Add your API key in Settings to start scanning.';
      elements.scanButton.disabled = true;
    }
  }

  async function loadCounts() {
    const [glossaryResponse, knownResponse] = await Promise.all([
      sendMessage({ type: 'GET_GLOSSARY' }),
      sendMessage({ type: 'GET_KNOWN_WORDS' })
    ]);

    const glossaryCount =
      glossaryResponse && glossaryResponse.ok === true && Array.isArray(glossaryResponse.data)
        ? glossaryResponse.data.length
        : 0;
    const knownCount =
      knownResponse && knownResponse.ok === true && Array.isArray(knownResponse.data)
        ? knownResponse.data.length
        : 0;

    elements.statGlossary.textContent = String(glossaryCount);
    elements.statKnown.textContent = String(knownCount);
  }

  async function scanActiveTab() {
    if (scanPending) {
      // User clicked while a scan is in progress: cancel it.
      await cancelScan();
      return;
    }
    if (!activeTab || !Number.isInteger(activeTab.id)) {
      showError('This page cannot be scanned.');
      return;
    }
    if (isRestrictedPage(activeTab.url)) {
      showError('This page cannot be scanned (restricted page).');
      return;
    }

    scanPending = true;
    elements.scanButton.disabled = false;
    elements.scanButton.textContent = 'Cancel scanning';
    elements.clearButton.disabled = true;
    elements.statusIndicator.className = 'status-indicator';
    elements.statusText.textContent = 'Looking for technical terms…';

    try {
      const response = await sendMessage({
        type: 'SCAN_PAGE',
        tabId: activeTab.id
      });
      if (!response || response.ok !== true) {
        throw new Error(response && response.error ? response.error : 'The page scan failed.');
      }

      const count = response.data && Number.isInteger(response.data.count) ? response.data.count : 0;
      elements.statusIndicator.className = count > 0 ? 'status-indicator success' : 'status-indicator ready';
      elements.statusText.textContent =
        count > 0 ? `Underlined ${count} technical term${count === 1 ? '' : 's'}.` : 'No jargon terms found.';
      elements.clearButton.disabled = false;
    } catch (error) {
      if (scanPending) {
        showError(error instanceof Error ? error.message : 'The page scan failed.');
      }
    } finally {
      scanPending = false;
      elements.scanButton.disabled = false;
      elements.scanButton.textContent = 'Scan this page';
      elements.clearButton.disabled = false;
    }
  }

  async function cancelScan() {
    if (!activeTab || !Number.isInteger(activeTab.id)) {
      return;
    }
    scanPending = false;
    elements.scanButton.textContent = 'Scan this page';
    elements.statusText.textContent = 'Scan cancelled.';
    try {
      await sendMessage({
        type: 'ABORT_SCAN',
        tabId: activeTab.id
      });
    } catch (error) {
      // Abort is best-effort.
    }
  }

  async function clearHighlights() {
    if (clearPending) {
      return;
    }
    if (!activeTab || !Number.isInteger(activeTab.id)) {
      showError('This page cannot be updated.');
      return;
    }
    if (isRestrictedPage(activeTab.url)) {
      showError('This page cannot be updated (restricted page).');
      return;
    }

    clearPending = true;
    elements.clearButton.disabled = true;
    try {
      const response = await sendTabMessage(activeTab.id, { type: 'CLEAR_UNDERLINES' });
      if (!response || response.ok !== true) {
        throw new Error(response && response.error ? response.error : 'Unable to clear highlights.');
      }
      elements.statusIndicator.className = 'status-indicator ready';
      elements.statusText.textContent = 'Highlights cleared.';
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Unable to clear highlights.');
    } finally {
      clearPending = false;
      elements.clearButton.disabled = false;
    }
  }

  function showError(message) {
    elements.statusIndicator.className = 'status-indicator error';
    elements.statusText.textContent = message;
  }

  async function openSettings() {
    await chrome.runtime.openOptionsPage();
  }

  async function openGlossary() {
    const url = chrome.runtime.getURL('glossary/glossary.html');
    await chrome.tabs.create({ url });
    window.close();
  }

  function sendMessage(message) {
    return chrome.runtime.sendMessage(message);
  }

  function sendTabMessage(tabId, message) {
    return chrome.tabs.sendMessage(tabId, message);
  }
})();
