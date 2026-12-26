(() => {
  'use strict';

  const TERM_CLASS = 'jargon-simplifier-term';
  const PANEL_CLASS = 'jargon-simplifier-panel';
  const INVALID_REQUEST_MESSAGE = 'Invalid request.';
  const UNKNOWN_TYPE_MESSAGE = 'Unknown message type.';
  const MAX_TERMS = 500;
  const MAX_TERM_LENGTH = 200;
  const MAX_CONTEXT_LENGTH = 400;
  const MAX_HIGHLIGHT_TERMS = 150;
  const MAX_OCCURRENCES_PER_TERM = 2;
  const EXCLUDED_ANCESTOR_SELECTOR =
    'nav, header, footer, aside, button, [role="navigation"], [role="banner"], ' +
    '[role="contentinfo"], [role="complementary"], [role="search"], ' +
    '[aria-hidden="true"], [hidden]';

  let knownTerms = new Set();
  let explanationRequestId = 0;
  let activePanel = null;
  let activePanelTerm = '';
  let activeExplanation = null;
  let activeExplanationRequestId = 0;

  class RequestError extends Error {}

  const previousState = globalThis.__jargonSimplifierContentState;
  if (previousState && typeof previousState.cleanup === 'function') {
    try {
      previousState.cleanup();
    } catch (error) {
      // Ignore cleanup issues from a previous injection.
    }
  }

  function handleMessage(message, sender, sendResponse) {
    Promise.resolve()
      .then(() => dispatchMessage(message))
      .then(
        (data) => sendResponse({ ok: true, data }),
        (error) => sendResponse({ ok: false, error: toPublicError(error) })
      );

    return true;
  }

  function handleStorageChanged(changes, areaName) {
    if (areaName !== 'local' || !changes || !changes.jargon_simplifier_known_words) {
      return;
    }
    const changedTerms = changes.jargon_simplifier_known_words.newValue;
    if (!Array.isArray(changedTerms)) {
      return;
    }
    for (const term of changedTerms) {
      if (typeof term !== 'string') {
        continue;
      }
      const normalized = term.trim().toLowerCase();
      if (normalized) {
        knownTerms.add(normalized);
        removeUnderlinesForTerm(normalized);
      }
    }
  }

  chrome.runtime.onMessage.addListener(handleMessage);
  document.addEventListener('click', handleDocumentClick, true);
  chrome.storage.onChanged.addListener(handleStorageChanged);

  globalThis.__jargonSimplifierContentInitialized = true;
  globalThis.__jargonSimplifierContentState = {
    cleanup() {
      if (typeof chrome.runtime.onMessage.removeListener === 'function') {
        chrome.runtime.onMessage.removeListener(handleMessage);
      }
      document.removeEventListener('click', handleDocumentClick, true);
      if (typeof chrome.storage.onChanged.removeListener === 'function') {
        chrome.storage.onChanged.removeListener(handleStorageChanged);
      }
      const panels = document.querySelectorAll(`.${PANEL_CLASS}`);
      for (const panel of panels) {
        if (panel.parentNode) {
          panel.parentNode.removeChild(panel);
        }
      }
    }
  };

  async function dispatchMessage(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }
    if (typeof message.type !== 'string' || !message.type) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    switch (message.type) {
      case 'UNDERLINE_JARGON':
        return underlineJargon(message.terms);
      case 'CLEAR_UNDERLINES':
        return clearUnderlines();
      case 'GET_HIGHLIGHT_STATE':
        return getHighlightState();
      case 'REMOVE_KNOWN_TERM':
        return removeKnownTerm(message.word);
      default:
        throw new RequestError(UNKNOWN_TYPE_MESSAGE);
    }
  }

  function toPublicError(error) {
    if (error instanceof RequestError) {
      return error.message;
    }
    if (error instanceof Error && error.message) {
      return error.message;
    }
    return 'Something went wrong.';
  }

  async function underlineJargon(terms) {
    if (!Array.isArray(terms) || terms.length > MAX_TERMS) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    const normalizedTerms = [];
    const seen = new Set();
    for (const term of terms) {
      if (typeof term !== 'string') {
        throw new RequestError(INVALID_REQUEST_MESSAGE);
      }
      const trimmed = term.trim();
      if (!trimmed || trimmed.length > MAX_TERM_LENGTH) {
        throw new RequestError(INVALID_REQUEST_MESSAGE);
      }
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        normalizedTerms.push(trimmed);
      }
    }

    removeAllUnderlines();
    closeExplanationPanel();
    const termsToHighlight = normalizedTerms
      .filter((term) => !knownTerms.has(term.toLowerCase()))
      .slice(0, MAX_HIGHLIGHT_TERMS);
    const count = highlightTerms(termsToHighlight);
    return { count };
  }

  async function clearUnderlines() {
    removeAllUnderlines();
    closeExplanationPanel();
    return { cleared: true };
  }

  async function getHighlightState() {
    const highlights = document.querySelectorAll(`.${TERM_CLASS}`);
    return {
      hasHighlights: highlights.length > 0,
      count: highlights.length
    };
  }

  async function removeKnownTerm(word) {
    if (typeof word !== 'string' || !word.trim()) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }
    const normalized = word.trim().toLowerCase();
    knownTerms.add(normalized);
    removeUnderlinesForTerm(normalized);
    return { word: normalized };
  }

  function highlightTerms(terms) {
    if (!terms.length) {
      return 0;
    }

    const escapedTerms = terms
      .slice()
      .sort((left, right) => right.length - left.length)
      .map(escapeTermPattern);
    const matcher = new RegExp(
      `(?<![\\p{L}\\p{N}_])(?:${escapedTerms.join('|')})(?![\\p{L}\\p{N}_])`,
      'giu'
    );

    const textNodes = collectVisibleTextNodes();
    const underlinedTermCounts = new Map();
    let count = 0;

    for (const node of textNodes) {
      const text = node.nodeValue || '';
      if (!text || !matcher.test(text)) {
        matcher.lastIndex = 0;
        continue;
      }
      matcher.lastIndex = 0;

      const fragment = document.createDocumentFragment();
      let cursor = 0;
      let replaced = false;
      for (const match of text.matchAll(matcher)) {
        const termKey = match[0].trim().replace(/\s+/g, ' ').toLowerCase();
        const seenCount = underlinedTermCounts.get(termKey) || 0;
        if (seenCount >= MAX_OCCURRENCES_PER_TERM) {
          continue;
        }
        underlinedTermCounts.set(termKey, seenCount + 1);
        const matchIndex = match.index;
        if (matchIndex > cursor) {
          fragment.appendChild(document.createTextNode(text.slice(cursor, matchIndex)));
        }

        const termElement = document.createElement('span');
        termElement.className = TERM_CLASS;
        termElement.dataset.jargonTerm = match[0];
        termElement.setAttribute('role', 'button');
        termElement.setAttribute('tabindex', '0');
        termElement.textContent = match[0];
        fragment.appendChild(termElement);
        count += 1;
        cursor = matchIndex + match[0].length;
        replaced = true;
      }

      if (!replaced) {
        continue;
      }
      if (cursor < text.length) {
        fragment.appendChild(document.createTextNode(text.slice(cursor)));
      }
      node.parentNode.replaceChild(fragment, node);
    }

    return count;
  }

  function findContentRoot() {
    const body = document.body;
    if (!body) {
      return null;
    }
    const candidates = [];
    const addCandidate = (element) => {
      if (element && !candidates.includes(element)) {
        candidates.push(element);
      }
    };
    addCandidate(body.querySelector('main'));
    addCandidate(body.querySelector('[role="main"]'));
    for (const article of body.querySelectorAll('article')) {
      addCandidate(article);
    }

    let best = null;
    let bestLength = 0;
    for (const candidate of candidates) {
      const length = (candidate.textContent || '').trim().length;
      if (length > bestLength) {
        best = candidate;
        bestLength = length;
      }
    }
    return best || body;
  }

  function collectVisibleTextNodes() {
    const excludedTags = new Set([
      'script',
      'style',
      'noscript',
      'textarea',
      'input',
      'select',
      'option',
      'br'
    ]);
    const nodes = [];
    const root = findContentRoot();

    if (!root) {
      return nodes;
    }

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      if (
        parent &&
        node.nodeValue &&
        node.nodeValue.trim() &&
        !excludedTags.has(parent.tagName.toLowerCase()) &&
        !parent.closest(`.${TERM_CLASS}, .${PANEL_CLASS}`) &&
        !parent.closest(EXCLUDED_ANCESTOR_SELECTOR)
      ) {
        const style = window.getComputedStyle(parent);
        if (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          style.visibility !== 'collapse' &&
          style.opacity !== '0'
        ) {
          nodes.push(node);
        }
      }
      node = walker.nextNode();
    }

    return nodes;
  }

  function removeAllUnderlines() {
    const elements = Array.from(document.querySelectorAll(`.${TERM_CLASS}`));
    for (const element of elements) {
      replaceTermWithText(element);
    }
  }

  function removeUnderlinesForTerm(term) {
    const normalized = term.trim().toLowerCase();
    const elements = Array.from(document.querySelectorAll(`.${TERM_CLASS}`));
    for (const element of elements) {
      const value = element.dataset.jargonTerm || element.textContent || '';
      if (value.trim().toLowerCase() === normalized) {
        replaceTermWithText(element);
      }
    }
  }

  function replaceTermWithText(element) {
    const parent = element.parentNode;
    if (!parent) {
      return;
    }
    parent.replaceChild(document.createTextNode(element.textContent || ''), element);
    parent.normalize();
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function escapeTermPattern(term) {
    return term
      .trim()
      .split(/\s+/)
      .map(escapeRegExp)
      .join('\\s+');
  }

  async function handleDocumentClick(event) {
    if (!event.isTrusted) {
      return;
    }

    const target = event.target;
    if (!target || typeof target.closest !== 'function') {
      return;
    }

    const termElement = target.closest(`.${TERM_CLASS}`);
    if (termElement) {
      event.preventDefault();
      event.stopPropagation();
      await openExplanation(termElement);
      return;
    }

    const actionButton = target.closest(`.jargon-simplifier-action`);
    if (actionButton && activePanel && activePanel.contains(actionButton)) {
      const currentRequestId = activeExplanationRequestId;
      event.preventDefault();
      event.stopPropagation();
      if (actionButton.dataset.action === 'save') {
        await saveActiveExplanation(currentRequestId);
      } else if (actionButton.dataset.action === 'known') {
        await markActiveTermKnown(currentRequestId);
      }
      return;
    }

    if (activePanel && !target.closest(`.${PANEL_CLASS}`)) {
      closeExplanationPanel();
    }
  }

  async function openExplanation(termElement) {
    const word = (termElement.dataset.jargonTerm || termElement.textContent || '').trim();
    if (!word) {
      return;
    }

    closeExplanationPanel();
    const requestId = ++explanationRequestId;
    activePanelTerm = word;
    activeExplanation = null;
    activeExplanationRequestId = requestId;

    const panel = document.createElement('aside');
    panel.className = PANEL_CLASS;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', `Explanation for ${word}`);

    const heading = document.createElement('h2');
    heading.className = 'jargon-simplifier-panel-title';
    heading.textContent = word;

    const loading = document.createElement('p');
    loading.className = 'jargon-simplifier-loading';
    loading.textContent = 'Loading explanation…';

    const explanationLabel = document.createElement('h3');
    explanationLabel.className = 'jargon-simplifier-section-label';
    explanationLabel.textContent = 'Explanation';

    const explanationText = document.createElement('p');
    explanationText.className = 'jargon-simplifier-explanation';
    explanationText.hidden = true;

    const comparisonLabel = document.createElement('h3');
    comparisonLabel.className = 'jargon-simplifier-section-label';
    comparisonLabel.textContent = 'Real-life comparison';

    const comparisonText = document.createElement('p');
    comparisonText.className = 'jargon-simplifier-comparison';
    comparisonText.hidden = true;

    const status = document.createElement('p');
    status.className = 'jargon-simplifier-status';
    status.setAttribute('role', 'status');

    const actions = document.createElement('div');
    actions.className = 'jargon-simplifier-actions';

    const saveButton = document.createElement('button');
    saveButton.type = 'button';
    saveButton.className = 'jargon-simplifier-action jargon-simplifier-save';
    saveButton.dataset.action = 'save';
    saveButton.textContent = 'Save to glossary';
    saveButton.disabled = true;

    const knownButton = document.createElement('button');
    knownButton.type = 'button';
    knownButton.className = 'jargon-simplifier-action jargon-simplifier-known';
    knownButton.dataset.action = 'known';
    knownButton.textContent = 'I know this';
    knownButton.disabled = true;

    actions.appendChild(saveButton);
    actions.appendChild(knownButton);
    panel.appendChild(heading);
    panel.appendChild(loading);
    panel.appendChild(explanationLabel);
    panel.appendChild(explanationText);
    panel.appendChild(comparisonLabel);
    panel.appendChild(comparisonText);
    panel.appendChild(status);
    panel.appendChild(actions);
    document.documentElement.appendChild(panel);

    activePanel = panel;
    positionPanel(panel, termElement);

    try {
      const response = await sendRuntimeMessage({
        type: 'GET_EXPLANATION',
        word,
        context: getSurroundingContext(termElement, word)
      });

      if (requestId !== explanationRequestId || activePanel !== panel) {
        return;
      }
      if (!response || response.ok !== true || !response.data) {
        throw new Error(
          response && typeof response.error === 'string'
            ? response.error
            : 'Unable to load an explanation.'
        );
      }

      const explanation = response.data.explanation;
      const comparison = response.data.comparison;
      if (
        typeof explanation !== 'string' ||
        !explanation.trim() ||
        typeof comparison !== 'string' ||
        !comparison.trim()
      ) {
        throw new Error('NVIDIA returned an invalid response.');
      }

      activeExplanation = {
        word,
        explanation: explanation.trim(),
        comparison: comparison.trim(),
        level: response.data.level || 'simple'
      };
      loading.hidden = true;
      explanationText.textContent = activeExplanation.explanation;
      explanationText.hidden = false;
      comparisonText.textContent = activeExplanation.comparison;
      comparisonText.hidden = false;
      saveButton.disabled = false;
      knownButton.disabled = false;
    } catch (error) {
      if (requestId !== explanationRequestId || activePanel !== panel) {
        return;
      }
      loading.hidden = true;
      status.classList.add('jargon-simplifier-error');
      status.textContent = error instanceof Error ? error.message : 'Unable to load an explanation.';
    }
  }

  function positionPanel(panel, termElement) {
    const rect = termElement.getBoundingClientRect();
    panel.style.left = `${Math.max(8, rect.left + window.scrollX)}px`;
    panel.style.top = `${Math.max(8, rect.bottom + window.scrollY + 6)}px`;
  }

  function getSurroundingContext(termElement, word) {
    const container = termElement.closest('p, li, blockquote, td, th, section, article') || termElement.parentElement;
    const text = container && container.textContent ? container.textContent.replace(/\s+/g, ' ').trim() : word;
    const index = text.toLowerCase().indexOf(word.toLowerCase());
    if (index < 0) {
      return text.slice(0, MAX_CONTEXT_LENGTH);
    }

    const start = Math.max(0, index - Math.floor(MAX_CONTEXT_LENGTH / 2));
    return text.slice(start, start + MAX_CONTEXT_LENGTH).trim();
  }

  async function saveActiveExplanation(requestId) {
    if (requestId !== activeExplanationRequestId || !activePanel || !activeExplanation) {
      return;
    }

    const button = activePanel.querySelector('.jargon-simplifier-action[data-action="save"]');
    if (!button || button.disabled) {
      return;
    }

    button.disabled = true;
    const status = activePanel.querySelector('.jargon-simplifier-status');
    status.classList.remove('jargon-simplifier-error');
    status.textContent = 'Saving…';

    try {
      const response = await sendRuntimeMessage({
        type: 'SAVE_GLOSSARY',
        word: activeExplanation.word,
        explanation: activeExplanation.explanation,
        comparison: activeExplanation.comparison,
        level: activeExplanation.level
      });
      if (!response || response.ok !== true) {
        throw new Error(
          response && typeof response.error === 'string'
            ? response.error
            : 'Unable to save this explanation.'
        );
      }
      status.textContent = 'Saved to glossary.';
    } catch (error) {
      status.classList.add('jargon-simplifier-error');
      status.textContent = error instanceof Error ? error.message : 'Unable to save this explanation.';
      button.disabled = false;
    }
  }

  async function markActiveTermKnown(requestId) {
    if (requestId !== activeExplanationRequestId || !activePanel || !activeExplanation) {
      return;
    }

    const button = activePanel.querySelector('.jargon-simplifier-action[data-action="known"]');
    if (!button || button.disabled) {
      return;
    }

    button.disabled = true;
    const status = activePanel.querySelector('.jargon-simplifier-status');
    status.classList.remove('jargon-simplifier-error');
    status.textContent = 'Marking as known…';

    try {
      const response = await sendRuntimeMessage({
        type: 'MARK_KNOWN',
        word: activeExplanation.word
      });
      if (!response || response.ok !== true) {
        throw new Error(
          response && typeof response.error === 'string'
            ? response.error
            : 'Unable to mark this term as known.'
        );
      }
      const normalized = activeExplanation.word.toLowerCase();
      knownTerms.add(normalized);
      removeUnderlinesForTerm(normalized);
      status.textContent = 'Marked as known.';
    } catch (error) {
      status.classList.add('jargon-simplifier-error');
      status.textContent = error instanceof Error ? error.message : 'Unable to mark this term as known.';
      button.disabled = false;
    }
  }

  function closeExplanationPanel() {
    explanationRequestId += 1;
    activeExplanationRequestId += 1;
    if (activePanel && activePanel.parentNode) {
      activePanel.parentNode.removeChild(activePanel);
    }
    activePanel = null;
    activePanelTerm = '';
    activeExplanation = null;
  }

  function sendRuntimeMessage(message) {
    return new Promise((resolve, reject) => {
      try {
        const maybePromise = chrome.runtime.sendMessage(message, (response) => {
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message));
            return;
          }
          resolve(response);
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(resolve, reject);
        }
      } catch (error) {
        reject(error);
      }
    });
  }
})();
