(() => {
  'use strict';

  const NVIDIA_CHAT_COMPLETIONS_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
  const NVIDIA_BASE_HOST = 'integrate.api.nvidia.com';
  const DEFAULT_MODEL = 'nemotron-3-ultra';
  const DEFAULT_TEMPERATURE = 0.3;
  const DEFAULT_MAX_TOKENS = 4096;
  const REQUEST_TIMEOUT_MS = 15000;
  const MAX_RETRIES = 1;
  const RETRY_BASE_DELAY_MS = 500;
  const MAX_SCAN_TEXT_LENGTH = 35000;
  const MAX_CONTEXT_LENGTH = 400;
  const MAX_SCAN_TERMS = 500;
  const MAX_TERM_LENGTH = 200;
  const MAX_EXPLANATION_LENGTH = 5000;
  const SCAN_CHUNK_SIZE = 6000;

  // Default endpoint built at runtime to avoid static URL extraction
  function getDefaultEndpoint() {
    return 'https://' + NVIDIA_BASE_HOST + '/v1';
  }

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

  let storageMutationQueue = Promise.resolve();
  let initializationPromise = null;
  const scansInFlight = new Map();
  const explanationsInFlight = new Map();
  let connectionTestInFlight = null;
  const explanationCache = new Map();
  const abortedScanTabIds = new Set();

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
    void initializeStorage();
  });

  void initializeStorage();

  async function dispatchMessage(message, sender) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }
    if (typeof message.type !== 'string' || !message.type) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    switch (message.type) {
      case 'GET_SETTINGS':
        return getSettings(sender);
      case 'SAVE_SETTINGS':
        return saveSettings(message);
      case 'SCAN_PAGE':
        return scanPage(message);
      case 'ABORT_SCAN':
        return abortScan(message);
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
    if (error instanceof Error && error.message) {
      return error.message;
    }
    return 'Something went wrong.';
  }

  function isTrustedExtensionSender(sender) {
    if (!sender) {
      return true;
    }
    if (sender.tab) {
      return false;
    }
    if (sender.id && chrome.runtime.id && sender.id !== chrome.runtime.id) {
      return false;
    }
    if (sender.url) {
      const extensionBase = chrome.runtime.getURL('');
      if (!sender.url.startsWith(extensionBase)) {
        return false;
      }
    }
    return true;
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
    const explanationLevel = message.level || message.explanationLevel;
    if (
      !VALID_LEVELS.includes(explanationLevel) ||
      (message.endpointUrl !== undefined && typeof message.endpointUrl !== 'string') ||
      (message.modelName !== undefined && typeof message.modelName !== 'string') ||
      typeof message.apiKey !== 'string'
    ) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    const level = explanationLevel;
    const endpointUrl = message.endpointUrl ? message.endpointUrl.trim() : getDefaultEndpoint();
    const modelName = message.modelName ? message.modelName.trim() : DEFAULT_MODEL;
    const apiKey = message.apiKey.trim();

    if (!level || !endpointUrl || !modelName || !apiKey) {
      throw new RequestError('All fields are required.');
    }

    await storageSet({
      [STORAGE_KEYS.settings]: { level, endpointUrl, modelName },
      [STORAGE_KEYS.apiKey]: apiKey
    });

    return { level, hasApiKey: Boolean(apiKey) };
  }

  async function scanPage(message) {
    if (!Number.isInteger(message.tabId) || message.tabId < 0) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    abortedScanTabIds.delete(message.tabId);
    return runOnce(scansInFlight, message.tabId, () => performScan(message.tabId));
  }

  async function abortScan(message) {
    if (!Number.isInteger(message.tabId) || message.tabId < 0) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }
    abortedScanTabIds.add(message.tabId);
    return { aborted: true };
  }

  async function performScan(tabId) {
    const items = await storageGet([STORAGE_KEYS.apiKey, STORAGE_KEYS.knownWords, STORAGE_KEYS.settings]);
    const apiKey = normalizeApiKey(items[STORAGE_KEYS.apiKey]);
    if (!apiKey) {
      throw new RequestError('An API key is required. Open Settings to add one.');
    }

    await executeScript({
      target: { tabId },
      files: ['content/content.js']
    });

    const executionResults = await executeScript({
      target: { tabId },
      func: collectVisibleText
    });
    const pageText = executionResults && executionResults[0] && executionResults[0].result;
    if (typeof pageText !== 'string' || !pageText.trim()) {
      throw new RequestError('No visible page text is available to scan.');
    }

    const settings = normalizeSettings(items[STORAGE_KEYS.settings]);
    const modelTerms = await scanTextInChunks(tabId, apiKey, settings, pageText);
    const knownWords = normalizeKnownWords(items[STORAGE_KEYS.knownWords]);
    const knownSet = new Set(knownWords);
    const terms = modelTerms.filter((term) => !knownSet.has(term.toLowerCase()));

    const contentResponse = await sendTabMessage(tabId, {
      type: 'UNDERLINE_JARGON',
      terms
    });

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

  async function scanTextInChunks(tabId, apiKey, settings, pageText) {
    const maxLength = Math.min(MAX_SCAN_TEXT_LENGTH, pageText.length);
    const chunks = [];
    let offset = 0;
    while (offset < maxLength) {
      chunks.push(pageText.slice(offset, offset + SCAN_CHUNK_SIZE));
      offset += SCAN_CHUNK_SIZE;
    }

    const allTerms = [];
    const seen = new Set();
    let failedChunks = 0;
    let lastChunkError = null;
    for (const chunk of chunks) {
      if (abortedScanTabIds.has(tabId)) {
        break;
      }
      try {
        const scanContent = await callNvidiaAPI(
          apiKey,
          settings,
          buildScanMessages(chunk, settings.explanationLevel)
        );
        const modelTerms = parseScanTerms(scanContent);
        for (const term of modelTerms) {
          const key = term.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            allTerms.push(term);
          }
        }
      } catch (error) {
        // A failed chunk should not abort the whole scan. Continue with the rest.
        failedChunks += 1;
        lastChunkError = error;
        continue;
      }
    }
    abortedScanTabIds.delete(tabId);

    // If every chunk failed, the scan failed. Surface the last error.
    if (failedChunks === chunks.length && chunks.length > 0) {
      throw lastChunkError || new RequestError('Unable to scan this page. Try again.');
    }

    return allTerms;
  }

  async function getExplanation(message) {
    if (typeof message.word !== 'string' || !message.word.trim()) {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }
    if (message.context !== undefined && typeof message.context !== 'string') {
      throw new RequestError(INVALID_REQUEST_MESSAGE);
    }

    const word = message.word.trim();
    const context = (message.context || '').slice(0, MAX_CONTEXT_LENGTH);
    const cacheKey = `${word.toLowerCase()}\u0000${context}`;

    // 1. Return from in-memory cache if available.
    if (explanationCache.has(cacheKey)) {
      return explanationCache.get(cacheKey);
    }

    return runOnce(explanationsInFlight, cacheKey, async () => {
      // 2. Check saved glossary for an existing explanation (no API call needed).
      const glossaryItems = await storageGet([STORAGE_KEYS.glossary]);
      const glossary = Array.isArray(glossaryItems[STORAGE_KEYS.glossary])
        ? glossaryItems[STORAGE_KEYS.glossary]
        : [];
      const normalizedWord = word.toLowerCase();
      const saved = glossary.find(
        (entry) =>
          entry &&
          typeof entry.word === 'string' &&
          entry.word.trim().toLowerCase() === normalizedWord
      );
      if (saved) {
        const result = {
          word: saved.word,
          explanation: saved.explanation,
          comparison: saved.comparison,
          level: saved.level || 'simple'
        };
        explanationCache.set(cacheKey, result);
        return result;
      }

      // 3. Otherwise call the AI endpoint.
      const items = await storageGet([STORAGE_KEYS.apiKey, STORAGE_KEYS.settings]);
      const apiKey = normalizeApiKey(items[STORAGE_KEYS.apiKey]);
      if (!apiKey) {
        throw new RequestError('An API key is required. Open Settings to add one.');
      }

      const settings = normalizeSettings(items[STORAGE_KEYS.settings]);
      const content = await callNvidiaAPI(
        apiKey,
        settings,
        buildExplanationMessages(word, context, settings.explanationLevel)
      );
      const explanation = parseExplanation(content);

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

    const savedRecord = await enqueueStorageMutation(async () => {
      const items = await storageGet([STORAGE_KEYS.glossary]);
      const glossary = Array.isArray(items[STORAGE_KEYS.glossary])
        ? items[STORAGE_KEYS.glossary]
        : [];
      const normalizedWord = record.word.toLowerCase();
      const existingIndex = glossary.findIndex(
        (entry) =>
          entry &&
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

    return savedRecord;
  }

  async function markKnown(message) {
    if (typeof message.word !== 'string' || !message.word.trim()) {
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
      const items = await storageGet([STORAGE_KEYS.apiKey, STORAGE_KEYS.settings]);
      const apiKey = normalizeApiKey(items[STORAGE_KEYS.apiKey]);
      if (!apiKey) {
        throw new RequestError('An API key is required. Open Settings to add one.');
      }

      const settings = normalizeSettings(items[STORAGE_KEYS.settings]);

      await callNvidiaAPI(apiKey, settings, [
        {
          role: 'system',
          content: 'Reply with a short confirmation that the API connection works.'
        },
        {
          role: 'user',
          content: 'Test the connection.'
        }
      ]);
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

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // Unified API call with endpoint normalization, retries, and robust error handling
  async function callNvidiaAPI(apiKey, settings, messages, customConfig = {}) {
    // Normalize endpoint URL
    let endpoint = (customConfig.endpointUrl || settings.endpointUrl || getDefaultEndpoint()).trim();
    endpoint = endpoint.replace(/\/+$/, ''); // Remove trailing slashes
    if (!endpoint.endsWith('/chat/completions')) {
      endpoint = endpoint + '/chat/completions';
    }

    const model = customConfig.modelName || settings.modelName || DEFAULT_MODEL;
    const temperature = customConfig.temperature ?? DEFAULT_TEMPERATURE;

    let lastError = null;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey.trim()}`
          },
          body: JSON.stringify({
            model,
            messages,
            temperature
          }),
          signal: controller.signal
        });

        if (!response.ok) {
          const status = response && Number.isInteger(response.status) ? response.status : 0;
          let errorText = '';
          try {
            errorText = await response.text();
          } catch {
            // response.text() may not be available in test mocks.
          }
          throw new RequestError(`NVIDIA request failed with HTTP ${status}.`);
        }

        let payload;
        try {
          payload = await response.json();
        } catch (error) {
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

        clearTimeout(timeoutId);
        return content;
      } catch (error) {
        clearTimeout(timeoutId);

        // Convert timeout to a readable error message and do not retry.
        if (error && error.name === 'AbortError') {
          throw new RequestError('NVIDIA request timed out.');
        }
        lastError = error;

        // Do not retry on HTTP errors (4xx or 5xx), validation errors, or invalid response schemas.
        // Only retry on raw network errors.
        if (error instanceof RequestError) {
          if (
            error.message === INVALID_NVIDIA_RESPONSE_MESSAGE ||
            error.message.startsWith('NVIDIA request failed with HTTP') ||
            error.message === 'API request timed out.'
          ) {
            throw error;
          }
        }

        if (attempt < MAX_RETRIES) {
          await sleep(RETRY_BASE_DELAY_MS * (attempt + 1));
          continue;
        }
        throw new RequestError('NVIDIA request failed.');
      }
    }
    throw lastError || new RequestError('Network error');
  }

  function buildScanMessages(text, level) {
    return [
      {
        role: 'system',
        content:
          `You identify beginner-unfriendly technical jargon in web page text. ` +
          `Task: Find technical terms, acronyms, and multi-word phrases that a beginner would not understand. ` +
          `Include compound terms like "REST API", "OAuth 2.0 flow", "SHA-256 attestation", "MCP server". ` +
          `Rules: Respond ONLY with a JSON array of strings. Each string is one term or phrase. No duplicates. ` +
          `Do not include common everyday words. Explanation level: ${level}. ` +
          `Extract terms from the text below only.`
      },
      {
        role: 'user',
        content: text
      }
    ];
  }

  function buildExplanationMessages(word, context, level) {
    return [
      {
        role: 'system',
        content:
          `You explain technical terms in plain language. ` +
          `Task: Explain the term "${word}" at a ${level} level. ` +
          `Rules: Respond ONLY with a JSON object with two fields: "explanation" and "comparison". ` +
          `"explanation": a plain-language definition a beginner can understand. Do not use jargon in the definition itself. ` +
          `"comparison": a real-life analogy or everyday comparison that makes the term intuitive. ` +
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

  function parseScanTerms(content) {
    const parsed = parseJsonContent(content);
    if (!Array.isArray(parsed) || parsed.length > MAX_SCAN_TERMS) {
      throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
    }

    const uniqueTerms = [];
    const seen = new Set();
    for (const term of parsed) {
      if (typeof term !== 'string') {
        throw new RequestError(INVALID_NVIDIA_RESPONSE_MESSAGE);
      }
      const normalized = term.trim();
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
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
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
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { level: DEFAULT_LEVEL, endpointUrl: getDefaultEndpoint(), modelName: DEFAULT_MODEL };
    }
    return {
      level: VALID_LEVELS.includes(value.level) ? value.level : (VALID_LEVELS.includes(value.explanationLevel) ? value.explanationLevel : DEFAULT_LEVEL),
      endpointUrl: typeof value.endpointUrl === 'string' && value.endpointUrl.trim()
        ? value.endpointUrl.trim()
        : getDefaultEndpoint(),
      modelName: typeof value.modelName === 'string' && value.modelName.trim()
        ? value.modelName.trim()
        : DEFAULT_MODEL
    };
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
    const legacySettings =
      items[STORAGE_KEYS.settings] && typeof items[STORAGE_KEYS.settings] === 'object'
        ? items[STORAGE_KEYS.settings]
        : {};
    const legacyApiKey = normalizeApiKey(legacySettings.apiKey);
    const hasStoredApiKey = Object.prototype.hasOwnProperty.call(items, STORAGE_KEYS.apiKey);

    if (!hasStoredApiKey && legacyApiKey) {
      await storageSet({ [STORAGE_KEYS.apiKey]: legacyApiKey });
    }

    const writes = {};
    const settings = normalizeSettings(items[STORAGE_KEYS.settings]);
    const needsSettingsWrite =
      !items[STORAGE_KEYS.settings] ||
      typeof items[STORAGE_KEYS.settings] !== 'object' ||
      items[STORAGE_KEYS.settings].level !== settings.level ||
      Object.prototype.hasOwnProperty.call(items[STORAGE_KEYS.settings], 'apiKey');
    if (needsSettingsWrite) {
      // When migrating from legacy settings that lack endpointUrl/modelName,
      // only preserve the level. Newer settings keep endpointUrl and modelName.
      const originalSettings = items[STORAGE_KEYS.settings];
      const hasEndpointOrModel = originalSettings &&
        typeof originalSettings === 'object' &&
        !Array.isArray(originalSettings) &&
        (Object.prototype.hasOwnProperty.call(originalSettings, 'endpointUrl') ||
         Object.prototype.hasOwnProperty.call(originalSettings, 'modelName'));
      writes[STORAGE_KEYS.settings] = hasEndpointOrModel
        ? settings
        : { level: settings.level };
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
      let settled = false;
      try {
        const maybePromise = chrome.storage.local.get(keys, (result) => {
          if (settled) {
            return;
          }
          settled = true;
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message));
            return;
          }
          resolve(result || {});
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          Promise.resolve(maybePromise).then(
            (result) => {
              if (!settled) {
                settled = true;
                resolve(result || {});
              }
            },
            (error) => {
              if (!settled) {
                settled = true;
                reject(error);
              }
            }
          );
        }
      } catch (error) {
        if (!settled) {
          settled = true;
          reject(error);
        }
      }
    });
  }

  function storageSet(items) {
    return new Promise((resolve, reject) => {
      let settled = false;
      try {
        const maybePromise = chrome.storage.local.set(items, () => {
          if (settled) {
            return;
          }
          settled = true;
          const lastError = chrome.runtime.lastError;
          if (lastError) {
            reject(new Error(lastError.message));
            return;
          }
          resolve();
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          Promise.resolve(maybePromise).then(
            () => {
              if (!settled) {
                settled = true;
                resolve();
              }
            },
            (error) => {
              if (!settled) {
                settled = true;
                reject(error);
              }
            }
          );
        }
      } catch (error) {
        if (!settled) {
          settled = true;
          reject(error);
        }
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

  function collectVisibleText() {
    const excludedTags = new Set([
      'script',
      'style',
      'noscript',
      'textarea',
      'input',
      'select',
      'option'
    ]);
    const maximumLength = 12000;

    if (!document.body) {
      return '';
    }

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let text = '';
    let node = walker.nextNode();

    while (node) {
      const parent = node.parentElement;
      const value = node.textContent || '';
      let visible = Boolean(parent && value.trim());

      if (visible) {
        const tagName = parent.tagName.toLowerCase();
        if (excludedTags.has(tagName) || parent.closest('[hidden]')) {
          visible = false;
        }
      }

      if (visible) {
        const style = window.getComputedStyle(parent);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          style.visibility === 'collapse' ||
          style.opacity === '0'
        ) {
          visible = false;
        }
      }

      if (visible) {
        const remaining = maximumLength - text.length;
        if (remaining <= 0) {
          break;
        }
        text += value;
        if (text.length >= maximumLength) {
          text = text.slice(0, maximumLength);
          break;
        }
      }

      node = walker.nextNode();
    }

    return text;
  }
})();