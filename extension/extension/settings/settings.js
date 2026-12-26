(() => {
  'use strict';

  const elements = {
    form: document.getElementById('settings-form'),
    explanationLevel: document.getElementById('explanationLevel'),
    saveButton: document.getElementById('save-settings-btn'),
    testButton: document.getElementById('test-connection-btn'),
    openGlossaryButton: document.getElementById('open-glossary-btn'),
    status: document.getElementById('settings-status')
  };

  let savePending = false;
  let testPending = false;

  document.addEventListener('DOMContentLoaded', initialize);

  async function initialize() {
    elements.form.addEventListener('submit', (event) => {
      event.preventDefault();
      void saveSettings();
    });
    elements.saveButton.addEventListener('click', (event) => {
      event.preventDefault();
      void saveSettings();
    });
    elements.testButton.addEventListener('click', () => void testConnection());
    elements.openGlossaryButton.addEventListener('click', openGlossary);

    await loadSettings();
  }

  async function loadSettings() {
    try {
      const response = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
      if (!response || response.ok !== true) {
        throw new Error(response && response.error ? response.error : 'Unable to load settings.');
      }
      const data = response.data || {};
      elements.explanationLevel.value = data.level || 'simple';
      showStatus('Settings loaded.', false);
    } catch (error) {
      showStatus('Failed to load settings: ' + (error instanceof Error ? error.message : String(error)), true);
    }
  }

  async function saveSettings() {
    if (savePending) {
      return false;
    }

    const explanationLevel = elements.explanationLevel.value;

    if (!explanationLevel) {
      showStatus('Please choose an explanation level.', true);
      return false;
    }

    savePending = true;
    elements.saveButton.disabled = true;
    showStatus('Saving…', false);

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'SAVE_SETTINGS',
        level: explanationLevel
      });
      if (!response || response.ok !== true) {
        throw new Error(response && response.error ? response.error : 'Failed to save settings.');
      }
      showStatus('Settings saved.', false);
      return true;
    } catch (error) {
      showStatus('Failed to save settings: ' + (error instanceof Error ? error.message : String(error)), true);
      return false;
    } finally {
      savePending = false;
      elements.saveButton.disabled = false;
    }
  }

  async function testConnection() {
    if (testPending) {
      return;
    }
    testPending = true;
    elements.testButton.disabled = true;
    showStatus('Testing connection…', false);

    try {
      const response = await chrome.runtime.sendMessage({ type: 'TEST_AI_CONNECTION' });
      if (!response || response.ok !== true) {
        throw new Error(response && response.error ? response.error : 'Connection test failed');
      }
      showStatus('Connection test succeeded.', false);
    } catch (error) {
      showStatus('Connection test failed: ' + (error instanceof Error ? error.message : String(error)), true);
    } finally {
      testPending = false;
      elements.testButton.disabled = false;
    }
  }

  function showStatus(message, isError) {
    elements.status.textContent = message;
    elements.status.classList.toggle('error', Boolean(isError));
  }

  async function openGlossary() {
    const url = chrome.runtime.getURL('glossary/glossary.html');
    await chrome.tabs.create({ url });
  }
})();
