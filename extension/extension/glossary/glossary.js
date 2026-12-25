(() => {
  'use strict';

  const elements = {
    glossaryList: document.getElementById('glossary-list'),
    glossaryEmpty: document.getElementById('glossary-empty'),
    knownList: document.getElementById('known-list'),
    knownEmpty: document.getElementById('known-empty'),
    glossaryCount: document.getElementById('glossary-count'),
    knownCount: document.getElementById('known-count'),
    openSettingsButton: document.getElementById('open-settings-btn'),
    status: document.getElementById('glossary-status')
  };

  document.addEventListener('DOMContentLoaded', initialize);

  async function initialize() {
    elements.openSettingsButton.addEventListener('click', openSettings);
    await loadLibrary();
  }

  async function loadLibrary() {
    try {
      const [glossaryResponse, knownResponse] = await Promise.all([
        chrome.runtime.sendMessage({ type: 'GET_GLOSSARY' }),
        chrome.runtime.sendMessage({ type: 'GET_KNOWN_WORDS' })
      ]);

      if (!glossaryResponse || glossaryResponse.ok !== true) {
        throw new Error(
          glossaryResponse && glossaryResponse.error
            ? glossaryResponse.error
            : 'Unable to load the glossary.'
        );
      }
      if (!knownResponse || knownResponse.ok !== true) {
        throw new Error(
          knownResponse && knownResponse.error
            ? knownResponse.error
            : 'Unable to load known terms.'
        );
      }

      const glossary = Array.isArray(glossaryResponse.data) ? glossaryResponse.data : [];
      const knownWords = Array.isArray(knownResponse.data) ? knownResponse.data : [];
      renderGlossary(glossary);
      renderKnownWords(knownWords);
      showStatus('', false);
    } catch (error) {
      showStatus(error instanceof Error ? error.message : 'Unable to load the glossary.', true);
    }
  }

  function renderGlossary(records) {
    elements.glossaryList.replaceChildren();
    elements.glossaryCount.textContent = String(records.length);

    for (const record of records) {
      if (!record || typeof record !== 'object' || typeof record.word !== 'string') {
        continue;
      }

      const entry = document.createElement('article');
      entry.className = 'glossary-entry';

      const header = document.createElement('div');
      header.className = 'entry-header';

      const word = document.createElement('span');
      word.className = 'entry-word';
      word.textContent = record.word;

      const level = document.createElement('span');
      level.className = 'entry-level';
      level.textContent = formatLevel(record.level);

      header.appendChild(word);
      header.appendChild(level);
      entry.appendChild(header);

      entry.appendChild(
        createEntrySection('Explanation', record.explanation || 'No explanation available.')
      );
      entry.appendChild(
        createEntrySection(
          'Real-life comparison',
          record.comparison || 'No comparison available.'
        )
      );
      elements.glossaryList.appendChild(entry);
    }

    elements.glossaryEmpty.hidden = records.length > 0;
  }

  function createEntrySection(title, text) {
    const section = document.createElement('section');
    section.className = 'entry-section';

    const heading = document.createElement('h3');
    heading.textContent = title;

    const content = document.createElement('p');
    content.textContent = text;

    section.appendChild(heading);
    section.appendChild(content);
    return section;
  }

  function renderKnownWords(words) {
    elements.knownList.replaceChildren();
    elements.knownCount.textContent = String(words.length);

    for (const word of words) {
      if (typeof word !== 'string' || !word.trim()) {
        continue;
      }
      const item = document.createElement('li');
      item.textContent = word;
      elements.knownList.appendChild(item);
    }

    elements.knownEmpty.hidden = words.length > 0;
  }

  function formatLevel(level) {
    const labels = {
      'very simple': 'Very simple',
      simple: 'Simple',
      normal: 'Normal'
    };
    return labels[level] || 'Simple';
  }

  function showStatus(message, isError) {
    elements.status.textContent = message;
    elements.status.classList.toggle('error', Boolean(isError));
  }

  async function openSettings() {
    await chrome.runtime.openOptionsPage();
  }
})();
