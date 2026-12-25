(() => {
  'use strict';

  const elements = {
    form: document.getElementById('settings-form'),
    apiKey: document.getElementById('apiKey'),
    endpointUrl: document.getElementById('endpointUrl'),
    modelName: document.getElementById('modelName'),
    explanationLevel: document.getElementById('explanationLevel'),
    saveButton: document.getElementById('save-settings-btn'),
    testButton: document.getElementById('test-connection-btn'),
    openGlossaryButton: document.getElementById('open-glossary-btn'),
    status: document.getElementById('settings-status')
  };

  const STORAGE_KEYS = {
    apiKey: 'jargon_simplifier_api_key',
    settings: 'jargon_simplifier_settings'
  };

  let savePending = false;
  let testPending = false;

  document.addEventListener('DOMContentLoaded', initialize);

  async function initialize() {
    elements.form.addEventListener('submit', (event) => {
      event.preventDefault();
      void saveSettings();
    });
    elements.testButton.addEventListener('click', () => void testConnection());
    elements.openGlossaryButton.addEventListener('click', openGlossary);

    await loadSettings();
  }

  async function loadSettings() {
    try {
      const result = await chrome.storage.local.get([STORAGE_KEYS.settings, STORAGE_KEYS.apiKey]);
      const settings = result[STORAGE_KEYS.settings] || {};
      const apiKey = result[STORAGE_KEYS.apiKey] || '';

      elements.explanationLevel.value = settings.explanationLevel || 'simple';
      elements.endpointUrl.value = settings.endpointUrl || 'https://integrate.api.nvidia.com/v1';
      elements.modelName.value = settings.modelName || 'nvidia/nemotron-3-ultra-550b-a55b';
      elements.apiKey.value = apiKey;
    } catch (error) {
      showStatus('Failed to load settings: ' + (error instanceof Error ? error.message : String(error)), true);
    }
  }

  async function saveSettings() {
    if (savePending) {
      return false;
    }

    const explanationLevel = elements.explanationLevel.value;
    const endpointUrl = elements.endpointUrl.value.trim();
    const modelName = elements.modelName.value.trim();
    const apiKey = elements.apiKey.value.trim();

    if (!explanationLevel || !endpointUrl || !modelName || !apiKey) {
      showStatus('Please fill in all required fields.', true);
      return false;
    }

    savePending = true;
    elements.saveButton.disabled = true;
    showStatus('Saving…', false);

    try {
      await chrome.storage.local.set({
        [STORAGE_KEYS.settings]: {
          explanationLevel,
          endpointUrl,
          modelName
        },
        [STORAGE_KEYS.apiKey]: apiKey
      });

      showStatus('Settings saved successfully.', false);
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

    const saved = await saveSettings();
    if (!saved) {
      testPending = false;
      elements.testButton.disabled = false;
      return;
    }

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