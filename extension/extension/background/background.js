(() => {
  'use strict';

  const NVIDIA_CHAT_COMPLETIONS_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
  const NVIDIA_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
  const NVIDIA_TEMPERATURE = 0.3;
  const REQUEST_TIMEOUT_MS = 25000;
  const MAX_SCAN_TEXT_LENGTH = 16000;
  const MAX_CONTEXT_LENGTH = 400;
  const MAX_SCAN_TERMS = 500;
  const MAX_TERM_LENGTH = 200;
  const MAX_EXPLANATION_LENGTH = 5000;
  const SCAN_MAX_TOKENS = 768;
  const EXPLANATION_MAX_TOKENS = 1024;
  const TEST_MAX_TOKENS = 32;

  const STORAGE_KEYS = Object.freeze({
    settings: 'jargon_simplifier_settings',
    apiKey: 'jargon_simplifier_api_key',
    glossary: 'jargon_simplifier_glossary',
    knownWords: 'jargon_simplifier_known_words'
  });

  const VALID_LEVELS = Object.freeze(['very simple', 'simple', 'normal']);
  const DEFAULT_LEVEL = 'simple';
  const INVALID_REQUEST_MESSAGE = 'Invalid request.';
  const UNKNOWN_TYPE_MESSAGE = 'Unknown message type.';
  const INVALID_NVIDIA_RESPONSE_MESSAGE = 'NVIDIA returned an invalid response.';
  const JSON_RESPONSE_FORMAT = Object.freeze({ type: 'json_object' });

  let storageMutationQueue = Promise.resolve();
  let initializationPromise = null;
  const scansInFlight = new Map();
  const explanationsInFlight = new Map();
  let connectionTestInFlight = null;
  const explanationCache = new Map();

  class RequestError extends Error {}

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    (async () => {
      try {
        const data = await dispatchMessage(message, sender);
        sendResponse({ ok: true, data });
      } catch (error) {
        sendResponse({ ok: false, error: toPublicError(error) });
      }
    })();
    return true;
  });

  chrome.runtime.onInstalled.addListener(() => {
    initializeStorage().catch(() => undefined);
  });

  initializeStorage().catch(() => undefined);

  async function dispatchMessage(message, sender) {
    if (!isPlainObject(message)) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }
    if (typeof message.type !== 'string' || !message.type) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    await initializeStorage();

    switch (message.type) {
      case 'GET_SETTINGS':
        return getSettings(sender);
      case 'SAVE_SETTINGS':
        return saveSettings(message);
      case 'SCAN_PAGE':
        return scanPage(message);
      case 'CLEAR_PAGE_HIGHLIGHTS':
        return clearPageHighlights(message);
      case 'GET_EXPLANATION':
        return getExplanation(message);
      case 'SAVE_GLOSSARY':
        return saveGlossary(message);
      case 'MARK_KNOWN':
        return markKnown(message);
      case 'GET_GLOSSARY':
        return getGlossary();
      case 'GET_KNOWN_WORDS':
        return getKnownWords();
      case 'TEST_AI_CONNECTION':
        return testAiConnection();
      default:
        throw new RequestError(UNKNOWN_TYPE_MESSAGE);
    }
  }

  function toPublicError(error) {
    if (error instanceof RequestError) {
      return error.message;
    }
    if (error && typeof error === 'object' && typeof error.message === 'string' && error.name !== 'AbortError') {
      return error.message;
    }
    return 'Something went wrong.';
  }

  function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function isTrustedExtensionSender(sender) {
    if (!sender) {
      return true;
    }
    if (sender.id && chrome.runtime.id && sender.id !== chrome.runtime.id) {
      return false;
    }
    if (typeof sender.url === 'string' && sender.url) {
      const extensionBase = chrome.runtime.getURL('');
      return sender.url.startsWith(extensionBase);
    }
    // A sender without a URL that comes from a tab is a content script.
    return !sender.tab;
  }

  async function getSettings(sender) {
    if (!isTrustedExtensionSender(sender)) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    const items = await storageGet([STORAGE_KEYS.settings, STORAGE_KEYS.apiKey]);
    const settings = normalizeSettings(items[STORAGE_KEYS.settings]);
    const apiKey = normalizeApiKey(items[STORAGE_KEYS.apiKey]);

    return {
      level: settings.level,
      apiKey,
      hasApiKey: Boolean(apiKey)
    };
  }

  async function saveSettings(message) {
    if (!VALID_LEVELS.includes(message.level)) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }
    const hasApiKeyField = Object.prototype.hasOwnProperty.call(message, 'apiKey');
    if (hasApiKeyField && typeof message.apiKey !== 'string') {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    const level = message.level;
    let existingApiKey = '';
    if (!hasApiKeyField) {
      const existing = await storageGet([STORAGE_KEYS.apiKey]);
      existingApiKey = normalizeApiKey(existing[STORAGE_KEYS.apiKey]);
    }

    const updates = {
      [STORAGE_KEYS.settings]: { level }
    };
    if (hasApiKeyField) {
      updates[STORAGE_KEYS.apiKey] = message.apiKey.trim();
    }

    await storageSet(updates);
    explanationCache.clear();

    const effectiveApiKey = hasApiKeyField
      ? updates[STORAGE_KEYS.apiKey]
      : existingApiKey;

    return { level, hasApiKey: Boolean(effectiveApiKey) };
  }

  async function scanPage(message) {
    if (!Number.isInteger(message.tabId) || message.tabId < 0) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    return runOnce(scansInFlight, message.tabId, () => performScan(message.tabId));
  }

  async function performScan(tabId) {
    const items = await storageGet([
      STORAGE_KEYS.apiKey,
      STORAGE_KEYS.knownWords,
      STORAGE_KEYS.settings
    ]);
    const apiKey = normalizeApiKey(items[STORAGE_KEYS.apiKey]);
    if (!apiKey) {
      throw new RequestError('An API key is required. Open Settings to add one.');
    }

    try {
      await executeScript({
        target: { tabId },
        files: ['content/content.js']
      });
    } catch (error) {
      throw new RequestError('Unable to scan this page.');
    }

    let executionResults;
    try {
      executionResults = await executeScript({
        target: { tabId },
        func: collectVisibleText,
        args: [MAX_SCAN_TEXT_LENGTH]
      });
    } catch (error) {
      throw new RequestError('Unable to scan this page.');
    }

    const pageText = executionResults && executionResults[0] && executionResults[0].result;
    if (typeof pageText !== 'string' || !pageText.trim()) {
      throw new RequestError('No visible page text is available to scan.');
    }

    const settings = normalizeSettings(items[STORAGE_KEYS.settings]);
    const scanResponse = await callNvidiaAPI(
      apiKey,
      buildScanMessages(pageText.slice(0, MAX_SCAN_TEXT_LENGTH), settings.level),
      {
        maxTokens: SCAN_MAX_TOKENS,
        responseFormat: JSON_RESPONSE_FORMAT
      }
    );
    const modelTerms = parseScanTerms(scanResponse.content, {
      allowPartial: scanResponse.finishReason === 'length'
    });
    const knownWords = normalizeKnownWords(items[STORAGE_KEYS.knownWords]);
    const knownSet = new Set(knownWords);
    const terms = modelTerms.filter((term) => !knownSet.has(term.toLowerCase()));

    let contentResponse;
    try {
      contentResponse = await sendTabMessage(tabId, {
        type: 'UNDERLINE_JARGON',
        terms
      });
    } catch (error) {
      throw new RequestError('The page could not be updated. Reload the page and try again.');
    }

    if (!contentResponse || contentResponse.ok !== true) {
      throw new RequestError(
        contentResponse && typeof contentResponse.error === 'string'
          ? contentResponse.error
          : 'Unable to highlight jargon on this page.'
      );
    }
    if (!contentResponse.data || !Number.isInteger(contentResponse.data.count)) {
      throw new RequestError('The page did not return a valid highlight count.');
    }

    return {
      count: contentResponse.data.count,
      terms
    };
  }

  async function clearPageHighlights(message) {
    if (!Number.isInteger(message.tabId) || message.tabId < 0) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    let response = null;
    try {
      response = await sendTabMessage(message.tabId, { type: 'CLEAR_UNDERLINES' });
    } catch (error) {
      response = null;
    }

    if (!response || response.ok !== true) {
      try {
        await executeScript({
          target: { tabId: message.tabId },
          files: ['content/content.js']
        });
        response = await sendTabMessage(message.tabId, { type: 'CLEAR_UNDERLINES' });
      } catch (error) {
        throw new RequestError('Unable to clear highlights on this page.');
      }
    }

    if (!response || response.ok !== true) {
      throw new RequestError(
        response && typeof response.error === 'string'
          ? response.error
          : 'Unable to clear highlights on this page.'
      );
    }
    return { cleared: true };
  }

  async function getExplanation(message) {
    if (typeof message.word !== 'string' || !message.word.trim()) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }
    const word = message.word.trim();
    if (word.length > MAX_TERM_LENGTH) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }
    if (message.context !== undefined && typeof message.context !== 'string') {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    const context = (message.context || '').slice(0, MAX_CONTEXT_LENGTH);
    const items = await storageGet([
      STORAGE_KEYS.apiKey,
      STORAGE_KEYS.settings,
      STORAGE_KEYS.glossary
    ]);
    const settings = normalizeSettings(items[STORAGE_KEYS.settings]);
    const cacheKey = `${word.toLowerCase()}\u0000${context}\u0000${settings.level}`;

    if (explanationCache.has(cacheKey)) {
      return explanationCache.get(cacheKey);
    }

    return runOnce(explanationsInFlight, cacheKey, async () => {
      const normalizedWord = word.toLowerCase();
      const glossary = Array.isArray(items[STORAGE_KEYS.glossary])
        ? items[STORAGE_KEYS.glossary]
        : [];
      const saved = glossary.find(
        (entry) =>
          isPlainObject(entry) &&
          typeof entry.word === 'string' &&
          entry.word.trim().toLowerCase() === normalizedWord &&
          entry.level === settings.level &&
          typeof entry.explanation === 'string' &&
          entry.explanation.trim() &&
          typeof entry.comparison === 'string' &&
          entry.comparison.trim()
      );
      if (saved) {
        const savedResult = {
          word: saved.word.trim(),
          explanation: saved.explanation.trim(),
          comparison: saved.comparison.trim(),
          level: settings.level
        };
        explanationCache.set(cacheKey, savedResult);
        return savedResult;
      }

      const apiKey = normalizeApiKey(items[STORAGE_KEYS.apiKey]);
      if (!apiKey) {
        throw new RequestError('An API key is required. Open Settings to add one.');
      }

      const explanationResponse = await callNvidiaAPI(
        apiKey,
        buildExplanationMessages(word, context, settings.level),
        {
          maxTokens: EXPLANATION_MAX_TOKENS,
          responseFormat: JSON_RESPONSE_FORMAT
        }
      );
      const explanation = parseExplanation(explanationResponse.content);

      const result = {
        word,
        explanation: explanation.explanation,
        comparison: explanation.comparison,
        level: settings.level
      };
      explanationCache.set(cacheKey, result);
      return result;
    });
  }

  async function saveGlossary(message) {
    if (
      typeof message.word !== 'string' ||
      !message.word.trim() ||
      message.word.trim().length > MAX_TERM_LENGTH ||
      typeof message.explanation !== 'string' ||
      !message.explanation.trim() ||
      typeof message.comparison !== 'string' ||
      !message.comparison.trim() ||
      !VALID_LEVELS.includes(message.level)
    ) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    const explanation = message.explanation.trim();
    const comparison = message.comparison.trim();
    if (
      explanation.length > MAX_EXPLANATION_LENGTH ||
      comparison.length > MAX_EXPLANATION_LENGTH
    ) {
      throw new RequestError('The explanation is too large to save.');
    }

    const record = {
      word: message.word.trim(),
      explanation,
      comparison,
      level: message.level,
      timestamp: Date.now()
    };

    return enqueueStorageMutation(async () => {
      const items = await storageGet([STORAGE_KEYS.glossary]);
      const glossary = Array.isArray(items[STORAGE_KEYS.glossary])
        ? items[STORAGE_KEYS.glossary]
        : [];
      const normalizedWord = record.word.toLowerCase();
      const existingIndex = glossary.findIndex(
        (entry) =>
          isPlainObject(entry) &&
          typeof entry.word === 'string' &&
          entry.word.trim().toLowerCase() === normalizedWord
      );

      if (existingIndex >= 0) {
        glossary[existingIndex] = record;
      } else {
        glossary.push(record);
      }

      await storageSet({ [STORAGE_KEYS.glossary]: glossary });
      return record;
    });
  }

  async function markKnown(message) {
    if (
      typeof message.word !== 'string' ||
      !message.word.trim() ||
      message.word.trim().length > MAX_TERM_LENGTH
    ) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    const word = message.word.trim().toLowerCase();
    await enqueueStorageMutation(async () => {
      const items = await storageGet([STORAGE_KEYS.knownWords]);
      const knownWords = normalizeKnownWords(items[STORAGE_KEYS.knownWords]);
      if (!knownWords.includes(word)) {
        knownWords.push(word);
        await storageSet({ [STORAGE_KEYS.knownWords]: knownWords });
      }
    });

    await broadcastKnownTerm(word);
    return { word };
  }

  async function getGlossary() {
    const items = await storageGet([STORAGE_KEYS.glossary]);
    return Array.isArray(items[STORAGE_KEYS.glossary]) ? items[STORAGE_KEYS.glossary] : [];
  }

  async function getKnownWords() {
    const items = await storageGet([STORAGE_KEYS.knownWords]);
    return normalizeKnownWords(items[STORAGE_KEYS.knownWords]);
  }

  async function testAiConnection() {
    if (connectionTestInFlight) {
      return connectionTestInFlight;
    }

    connectionTestInFlight = (async () => {
      const items = await storageGet([STORAGE_KEYS.apiKey]);
      const apiKey = normalizeApiKey(items[STORAGE_KEYS.apiKey]);
      if (!apiKey) {
        throw new RequestError('An API key is required. Open Settings to add one.');
      }

      const testResponse = await callNvidiaAPI(
        apiKey,
        [
          {
            role: 'system',
            content: 'Reply with the single word OK.'
          },
          {
            role: 'user',
            content: 'Connection test.'
          }
        ],
        { maxTokens: TEST_MAX_TOKENS }
      );
      if (!testResponse.content.trim()) {
        throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
      }
      return { valid: true };
    })();

    try {
      return await connectionTestInFlight;
    } finally {
      connectionTestInFlight = null;
    }
  }

  function runOnce(map, key, operation) {
    if (map.has(key)) {
      return map.get(key);
    }

    const promise = Promise.resolve().then(operation).finally(() => {
      map.delete(key);
    });
    map.set(key, promise);
    return promise;
  }

  async function callNvidiaAPI(apiKey, messages, options = {}) {
    const requestBody = {
      model: NVIDIA_MODEL,
      messages,
      temperature: NVIDIA_TEMPERATURE,
      max_tokens: options.maxTokens || EXPLANATION_MAX_TOKENS,
      chat_template_kwargs: { enable_thinking: false },
      stream: false
    };
    if (options.responseFormat) {
      requestBody.response_format = options.responseFormat;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      let response;
      try {
        response = await fetch(NVIDIA_CHAT_COMPLETIONS_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey.trim()}`
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal
        });
      } catch (error) {
        if (error && error.name === 'AbortError') {
          throw new RequestError('NVIDIA request timed out.');
        }
        throw new RequestError('NVIDIA request failed.');
      }

      if (!response || !response.ok) {
        const status = response && Number.isInteger(response.status) ? response.status : 0;
        throw new RequestError(`NVIDIA request failed with HTTP ${status}.`);
      }

      let payload;
      try {
        payload = await response.json();
      } catch (error) {
        if (error && error.name === 'AbortError') {
          throw new RequestError('NVIDIA request timed out.');
        }
        throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
      }

      const content =
        payload &&
        payload.choices &&
        payload.choices[0] &&
        payload.choices[0].message &&
        payload.choices[0].message.content;
      if (typeof content !== 'string') {
        throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
      }
      const finishReason =
        payload.choices[0] && typeof payload.choices[0].finish_reason === 'string'
          ? payload.choices[0].finish_reason
          : '';
      return { content, finishReason };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  function buildScanMessages(text, level) {
    const explanationLevel = VALID_LEVELS.includes(level) ? level : DEFAULT_LEVEL;
    return [
      {
        role: 'system',
        content:
          `You identify beginner-unfriendly technical jargon in web page text. ` +
          `Ignore navigation, menus, and generic page labels such as "docs", "documentation", "guide", or "tutorial". ` +
          `Be thorough and list every distinct technical term, acronym, multi-word phrase, and tool/library/framework name a beginner would not understand, without inventing terms. ` +
          `Copy each term exactly as it appears in the text below so it can be matched on the page. ` +
          `Do not include common everyday words. Return the most important terms first, at most 120 terms. ` +
          `The reader wants explanations at a "${explanationLevel}" level. ` +
          `Respond ONLY with compact JSON of the form {"terms":["term one","term two"]}.`
      },
      {
        role: 'user',
        content: text
      }
    ];
  }

  function buildExplanationMessages(word, context, level) {
    const explanationLevel = VALID_LEVELS.includes(level) ? level : DEFAULT_LEVEL;
    return [
      {
        role: 'system',
        content:
          `You explain technical terms to a curious beginner at a "${explanationLevel}" explanation level. ` +
          `Explain the given term clearly and accurately using everyday language, without repeating jargon in the definition. ` +
          `Then give a concrete real-life comparison or analogy that makes the term intuitive. ` +
          `Keep each field to at most 80 words. ` +
          `Respond ONLY with a JSON object of the form {"explanation": "plain-language definition", "comparison": "real-life analogy"}. ` +
          `Both fields must be non-empty strings.`
      },
      {
        role: 'user',
        content: context ? `Term: ${word}\nContext: ${context}` : `Term: ${word}`
      }
    ];
  }

  function parseJsonContent(content) {
    let jsonText = content.trim();
    const fenced = jsonText.match(
      /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i
    );
    if (fenced) {
      jsonText = fenced[1].trim();
    } else if (jsonText.includes('```')) {
      throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
    }

    try {
      return JSON.parse(jsonText);
    } catch (error) {
      throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
    }
  }

  function parseScanTerms(content, options = {}) {
    let rawTerms;
    try {
      const parsed = parseJsonContent(content);
      if (Array.isArray(parsed)) {
        rawTerms = parsed;
      } else if (isPlainObject(parsed) && Array.isArray(parsed.terms)) {
        rawTerms = parsed.terms;
      } else {
        throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
      }
    } catch (error) {
      if (!options.allowPartial) {
        throw error;
      }
      rawTerms = parsePartialTermStrings(content);
      if (!rawTerms.length) {
        throw error;
      }
    }
    return normalizeScanTerms(rawTerms);
  }

  function parsePartialTermStrings(content) {
    let arrayStart = -1;
    const termsArray = /"terms"\s*:\s*\[/.exec(content);
    if (termsArray) {
      arrayStart = termsArray.index + termsArray[0].lastIndexOf('[');
    } else if (/^\s*\[/.test(content)) {
      arrayStart = content.indexOf('[');
    }
    if (arrayStart < 0) {
      return [];
    }

    const terms = [];
    let index = arrayStart + 1;
    while (index < content.length) {
      while (index < content.length && /[\s,]/.test(content[index])) {
        index += 1;
      }
      if (index >= content.length || content[index] === ']') {
        break;
      }
      if (content[index] !== '"') {
        break;
      }
      const start = index;
      index += 1;
      let escaped = false;
      let closed = false;
      while (index < content.length) {
        const character = content[index];
        if (escaped) {
          escaped = false;
        } else if (character === '\\') {
          escaped = true;
        } else if (character === '"') {
          index += 1;
          closed = true;
          break;
        }
        index += 1;
      }
      if (!closed) {
        break;
      }
      try {
        const value = JSON.parse(content.slice(start, index));
        if (typeof value === 'string') {
          terms.push(value);
        }
      } catch (error) {
        break;
      }
    }
    return terms;
  }

  function normalizeScanTerms(rawTerms) {
    if (!Array.isArray(rawTerms) || rawTerms.length > MAX_SCAN_TERMS) {
      throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
    }

    const uniqueTerms = [];
    const seen = new Set();
    for (const term of rawTerms) {
      if (typeof term !== 'string') {
        throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
      }
      const normalized = term.trim().replace(/\s+/g, ' ');
      if (!normalized || normalized.length > MAX_TERM_LENGTH) {
        throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
      }
      const key = normalized.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        uniqueTerms.push(normalized);
      }
    }
    return uniqueTerms;
  }

  function parseExplanation(content) {
    const parsed = parseJsonContent(content);
    if (!isPlainObject(parsed)) {
      throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
    }
    if (
      typeof parsed.explanation !== 'string' ||
      !parsed.explanation.trim() ||
      typeof parsed.comparison !== 'string' ||
      !parsed.comparison.trim()
    ) {
      throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
    }

    const explanation = parsed.explanation.trim();
    const comparison = parsed.comparison.trim();
    if (
      explanation.length > MAX_EXPLANATION_LENGTH ||
      comparison.length > MAX_EXPLANATION_LENGTH
    ) {
      throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
    }

    return { explanation, comparison };
  }

  function normalizeSettings(value) {
    if (!isPlainObject(value)) {
      return { level: DEFAULT_LEVEL };
    }
    if (VALID_LEVELS.includes(value.level)) {
      return { level: value.level };
    }
    if (VALID_LEVELS.includes(value.explanationLevel)) {
      return { level: value.explanationLevel };
    }
    return { level: DEFAULT_LEVEL };
  }

  function normalizeApiKey(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function normalizeKnownWords(value) {
    if (!Array.isArray(value)) {
      return [];
    }
    const known = [];
    const seen = new Set();
    for (const term of value) {
      if (typeof term !== 'string') {
        continue;
      }
      const normalized = term.trim().toLowerCase();
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        known.push(normalized);
      }
    }
    return known;
  }

  function initializeStorage() {
    if (!initializationPromise) {
      initializationPromise = initializeStorageOnce().catch((error) => {
        initializationPromise = null;
        throw error;
      });
    }
    return initializationPromise;
  }

  async function initializeStorageOnce() {
    const items = await storageGet(Object.values(STORAGE_KEYS));
    const rawSettings = items[STORAGE_KEYS.settings];
    const settings = normalizeSettings(rawSettings);
    const rawSettingsObject = isPlainObject(rawSettings) ? rawSettings : {};
    const legacyApiKey = normalizeApiKey(rawSettingsObject.apiKey);
    const hasStoredApiKey = Object.prototype.hasOwnProperty.call(items, STORAGE_KEYS.apiKey);

    if (!hasStoredApiKey && legacyApiKey) {
      await storageSet({ [STORAGE_KEYS.apiKey]: legacyApiKey });
    }

    const writes = {};
    const settingsHasExtraFields =
      Object.keys(rawSettingsObject).some((key) => key !== 'level') ||
      rawSettingsObject.level !== settings.level;
    if (!isPlainObject(rawSettings) || settingsHasExtraFields) {
      writes[STORAGE_KEYS.settings] = { level: settings.level };
    }

    if (!hasStoredApiKey && !legacyApiKey) {
      writes[STORAGE_KEYS.apiKey] = '';
    }
    if (!Object.prototype.hasOwnProperty.call(items, STORAGE_KEYS.glossary)) {
      writes[STORAGE_KEYS.glossary] = [];
    }
    if (!Object.prototype.hasOwnProperty.call(items, STORAGE_KEYS.knownWords)) {
      writes[STORAGE_KEYS.knownWords] = [];
    }

    if (Object.keys(writes).length > 0) {
      await storageSet(writes);
    }
  }

  function enqueueStorageMutation(operation) {
    const result = storageMutationQueue.then(operation, operation);
    storageMutationQueue = result.catch(() => undefined);
    return result;
  }

  function storageGet(keys) {
    return new Promise((resolve, reject) => {
      try {
        const maybePromise = chrome.storage.local.get(keys, (result) => {
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message));
            return;
          }
          resolve(result || {});
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(resolve, reject);
        }
      } catch (error) {
        reject(error);
      }
    });
  }

  function storageSet(items) {
    return new Promise((resolve, reject) => {
      try {
        const maybePromise = chrome.storage.local.set(items, () => {
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message));
            return;
          }
          resolve();
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(() => resolve(), reject);
        }
      } catch (error) {
        reject(error);
      }
    });
  }

  function executeScript(injection) {
    return new Promise((resolve, reject) => {
      try {
        const maybePromise = chrome.scripting.executeScript(injection, (results) => {
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message));
            return;
          }
          resolve(results || []);
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(resolve, reject);
        }
      } catch (error) {
        reject(error);
      }
    });
  }

  function sendTabMessage(tabId, message) {
    return new Promise((resolve, reject) => {
      try {
        const maybePromise = chrome.tabs.sendMessage(tabId, message, (response) => {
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

  async function broadcastKnownTerm(word) {
    try {
      const tabs = await queryTabs({});
      await Promise.all(
        tabs.map(async (tab) => {
          if (!Number.isInteger(tab.id)) {
            return;
          }
          try {
            await sendTabMessage(tab.id, {
              type: 'REMOVE_KNOWN_TERM',
              word
            });
          } catch (error) {
            // A tab without the content script is not an error for this operation.
          }
        })
      );
    } catch (error) {
      // Broadcast is best-effort; the local tab also handles the successful result.
    }
  }

  function queryTabs(queryInfo) {
    return new Promise((resolve, reject) => {
      try {
        const maybePromise = chrome.tabs.query(queryInfo, (tabs) => {
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message));
            return;
          }
          resolve(tabs || []);
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(resolve, reject);
        }
      } catch (error) {
        reject(error);
      }
    });
  }

  function collectVisibleText(maximumLength) {
    const excludedTags = new Set([
      'script',
      'style',
      'noscript',
      'textarea',
      'input',
      'select',
      'option'
    ]);
    const excludedAncestorSelector =
      'nav, header, footer, aside, button, [role="navigation"], [role="banner"], ' +
      '[role="contentinfo"], [role="complementary"], [role="search"], ' +
      '[aria-hidden="true"], [hidden]';
    const limit =
      Number.isInteger(maximumLength) && maximumLength > 0 ? maximumLength : 16000;

    if (!document.body) {
      return '';
    }

    function isVisible(element) {
      if (!element || typeof element.getClientRects !== 'function') {
        return false;
      }
      if (element.getClientRects().length === 0) {
        return false;
      }
      const style = window.getComputedStyle(element);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse' ||
        style.opacity === '0'
      ) {
        return false;
      }
      return true;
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

    const root = findContentRoot();
    if (!root) {
      return '';
    }

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts = [];
    let length = 0;
    let previousParent = null;
    let previousEndedWithSpace = true;
    let node = walker.nextNode();

    while (node) {
      const parent = node.parentElement;
      const value = node.textContent || '';
      if (
        parent &&
        value.trim() &&
        !excludedTags.has(parent.tagName.toLowerCase()) &&
        !parent.closest('.jargon-simplifier-panel') &&
        !parent.closest(excludedAncestorSelector) &&
        isVisible(parent)
      ) {
        const remaining = limit - length;
        if (remaining <= 0) {
          break;
        }
        let piece = value;
        if (length > 0 && !previousEndedWithSpace && parent !== previousParent && !/^\s/.test(piece)) {
          piece = ' ' + piece;
        }
        if (piece.length > remaining) {
          piece = piece.slice(0, remaining);
        }
        parts.push(piece);
        length += piece.length;
        previousEndedWithSpace = /\s$/.test(piece);
        previousParent = parent;
        if (length >= limit) {
          break;
        }
      }
      node = walker.nextNode();
    }

    return parts.join('');
  }
})();
