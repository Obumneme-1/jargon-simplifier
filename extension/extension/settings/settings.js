(() => {
  'use strict';

  const elements = {
    form: document.getElementById('settings-form'),
    apiKey: document.getElementById('apiKey'),
    apiKeyState: document.getElementById('api-key-state'),
    explanationLevel: document.getElementById('explanationLevel'),
    saveButton: document.getElementById('save-settings-btn'),
    removeKeyButton: document.getElementById('remove-key-btn'),
    testButton: document.getElementById('test-connection-btn'),
    openGlossaryButton: document.getElementById('open-glossary-btn'),
    status: document.getElementById('settings-status')
  };

  let savePending = false;
  let testPending = false;
  let hasSavedApiKey = false;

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
    elements.removeKeyButton.addEventListener('click', () => void removeKey());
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
      // The stored key is intentionally never echoed back into the form.
      hasSavedApiKey = Boolean(data.hasApiKey);
      updateApiKeyState();
    } catch (error) {
      if (elements.apiKeyState) {
        elements.apiKeyState.textContent = 'Unable to check whether an API key is saved.';
      }
      showStatus('Failed to load settings: ' + (error instanceof Error ? error.message : String(error)), true);
    }
  }

  function updateApiKeyState() {
    if (!elements.apiKeyState) {
      return;
    }
    if (hasSavedApiKey) {
      elements.apiKeyState.textContent =
        'An API key is saved in this browser. Paste a new key only if you want to replace it.';
      elements.apiKey.placeholder = 'API key saved - paste a new key to replace it';
    } else {
      elements.apiKeyState.textContent = 'No API key saved yet.';
      elements.apiKey.placeholder = 'Paste your NVIDIA API key';
    }
  }

  async function saveSettings() {
    if (savePending) {
      return false;
    }

    const explanationLevel = elements.explanationLevel.value;
    const apiKey = elements.apiKey.value.trim();

    if (!explanationLevel) {
      showStatus('Please choose an explanation level.', true);
      return false;
    }
    if (!apiKey && !hasSavedApiKey) {
      showStatus('Please enter your NVIDIA API key.', true);
      return false;
    }

    savePending = true;
    elements.saveButton.disabled = true;
    showStatus('Saving…', false);

    try {
      const message = {
        type: 'SAVE_SETTINGS',
        level: explanationLevel
      };
      if (apiKey) {
        message.apiKey = apiKey;
      }
      const response = await chrome.runtime.sendMessage(message);
      if (!response || response.ok !== true) {
        throw new Error(response && response.error ? response.error : 'Failed to save settings.');
      }
      hasSavedApiKey = Boolean(
        response.data && typeof response.data.hasApiKey === 'boolean'
          ? response.data.hasApiKey
          : apiKey || hasSavedApiKey
      );
      updateApiKeyState();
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

  async function removeKey() {
    if (savePending) {
      return false;
    }
    if (!confirm('Remove your saved NVIDIA API key?')) {
      return false;
    }
    savePending = true;
    elements.saveButton.disabled = true;
    showStatus('Removing key…', false);
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'SAVE_SETTINGS',
        level: elements.explanationLevel.value,
        apiKey: ''
      });
      if (!response || response.ok !== true) {
        throw new Error(response && response.error ? response.error : 'Failed to remove key.');
      }
      showStatus('API key removed.', false);
      hasSavedApiKey = false;
      elements.apiKey.value = '';
      updateApiKeyState();
      return true;
    } catch (error) {
      showStatus('Failed to remove key: ' + (error instanceof Error ? error.message : String(error)), true);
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
