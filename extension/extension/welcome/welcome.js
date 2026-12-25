(() => {
  'use strict';

  const openSettingsButton = document.getElementById('open-settings-btn');
  const openGlossaryButton = document.getElementById('open-glossary-btn');

  document.addEventListener('DOMContentLoaded', () => {
    openSettingsButton.addEventListener('click', openSettings);
    openGlossaryButton.addEventListener('click', openGlossary);
  });

  async function openSettings() {
    await chrome.runtime.openOptionsPage();
  }

  async function openGlossary() {
    const url = chrome.runtime.getURL('glossary/glossary.html');
    await chrome.tabs.create({ url });
  }
})();
