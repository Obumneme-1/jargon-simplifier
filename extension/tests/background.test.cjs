'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');

const { loadBackground } = require('./helpers/load-background.cjs');
const { nvidiaResponse } = require('./helpers/fetch-mock.cjs');

const trustedSender = {
  id: 'test-extension-id',
  url: 'chrome-extension://test-extension-id/popup/popup.html'
};

test('every supported background message returns true and responds once with a success envelope', async () => {
  const cases = [
    {
      name: 'GET_SETTINGS',
      message: { type: 'GET_SETTINGS' },
      setup: {
        initialStorage: {
          jargon_simplifier_settings: { level: 'normal' },
          jargon_simplifier_api_key: 'fake-key'
        }
      },
      validate(data) {
        assert.deepEqual(data, {
          level: 'normal',
          apiKey: 'fake-key',
          hasApiKey: true
        });
      }
    },
    {
      name: 'SAVE_SETTINGS',
      message: { type: 'SAVE_SETTINGS', level: 'very simple', apiKey: '  new-key  ' },
      setup: {},
      validate(data) {
        assert.deepEqual(data, { level: 'very simple', hasApiKey: true });
      }
    },
    {
      name: 'SCAN_PAGE',
      message: { type: 'SCAN_PAGE', tabId: 42 },
      setup: {
        initialStorage: { jargon_simplifier_api_key: 'fake-key' },
        fetchResponder: () => nvidiaResponse('["API", "cache"]')
      },
      validate(data) {
        assert.deepEqual(data, { count: 1, terms: ['API', 'cache'] });
      }
    },
    {
      name: 'CLEAR_PAGE_HIGHLIGHTS',
      message: { type: 'CLEAR_PAGE_HIGHLIGHTS', tabId: 42 },
      setup: {},
      validate(data) {
        assert.deepEqual(data, { cleared: true });
      }
    },
    {
      name: 'GET_EXPLANATION',
      message: { type: 'GET_EXPLANATION', word: ' API ', context: 'An API call.' },
      setup: {
        initialStorage: {
          jargon_simplifier_api_key: 'fake-key',
          jargon_simplifier_settings: { level: 'simple' }
        },
        fetchResponder: () =>
          nvidiaResponse(
            JSON.stringify({
              explanation: 'A way for programs to communicate.',
              comparison: 'Like a restaurant counter and kitchen.'
            })
          )
      },
      validate(data) {
        assert.deepEqual(data, {
          word: 'API',
          explanation: 'A way for programs to communicate.',
          comparison: 'Like a restaurant counter and kitchen.',
          level: 'simple'
        });
      }
    },
    {
      name: 'SAVE_GLOSSARY',
      message: {
        type: 'SAVE_GLOSSARY',
        word: 'API',
        explanation: 'A program interface.',
        comparison: 'Like a service window.',
        level: 'simple'
      },
      setup: {},
      validate(data) {
        assert.deepEqual(
          {
            word: data.word,
            explanation: data.explanation,
            comparison: data.comparison,
            level: data.level
          },
          {
            word: 'API',
            explanation: 'A program interface.',
            comparison: 'Like a service window.',
            level: 'simple'
          }
        );
        assert.equal(Number.isInteger(data.timestamp), true);
      }
    },
    {
      name: 'MARK_KNOWN',
      message: { type: 'MARK_KNOWN', word: ' API ' },
      setup: {},
      validate(data) {
        assert.deepEqual(data, { word: 'api' });
      }
    },
    {
      name: 'GET_GLOSSARY',
      message: { type: 'GET_GLOSSARY' },
      setup: {
        initialStorage: {
          jargon_simplifier_glossary: [
            { word: 'API', explanation: 'Interface', comparison: 'Window', level: 'simple', timestamp: 1 }
          ]
        }
      },
      validate(data) {
        assert.equal(Array.isArray(data), true);
        assert.equal(data[0].word, 'API');
      }
    },
    {
      name: 'GET_KNOWN_WORDS',
      message: { type: 'GET_KNOWN_WORDS' },
      setup: {
        initialStorage: { jargon_simplifier_known_words: [' API ', 'cache', 'API'] }
      },
      validate(data) {
        assert.deepEqual(data, ['api', 'cache']);
      }
    },
    {
      name: 'TEST_AI_CONNECTION',
      message: { type: 'TEST_AI_CONNECTION' },
      setup: {
        initialStorage: { jargon_simplifier_api_key: 'fake-key' },
        fetchResponder: () => nvidiaResponse('OK')
      },
      validate(data) {
        assert.deepEqual(data, { valid: true });
      }
    }
  ];

  for (const testCase of cases) {
    const background = loadBackground(testCase.setup);
    await background.flush();
    const result = await invokeMessage(background, testCase.message);
    assert.equal(result.returned, true, `${testCase.name} listener should return true`);
    assert.equal(result.responseCount, 1, `${testCase.name} should respond once`);
    assert.deepEqual(Object.keys(result.response).sort(), ['data', 'ok'], testCase.name);
    assert.deepEqual(result.response, { ok: true, data: result.response.data }, testCase.name);
    assert.equal(result.response.ok, true, testCase.name);
    testCase.validate(result.response.data);
  }
});

test('invalid, unknown, and exceptional background requests fail exactly once', async () => {
  const invalidMessages = [
    null,
    {},
    { type: 42 },
    { type: 'SAVE_SETTINGS', level: 'invalid', apiKey: 'key' },
    { type: 'SAVE_SETTINGS', level: 'simple', apiKey: 42 },
    { type: 'SCAN_PAGE', tabId: '42' },
    { type: 'CLEAR_PAGE_HIGHLIGHTS', tabId: '42' },
    { type: 'GET_EXPLANATION', word: '   ' },
    { type: 'GET_EXPLANATION', word: 'API', context: 42 },
    { type: 'SAVE_GLOSSARY', word: 'API', explanation: '', comparison: 'x', level: 'simple' },
    { type: 'MARK_KNOWN', word: '' }
  ];

  for (const message of invalidMessages) {
    const background = loadBackground();
    await background.flush();
    const result = await invokeMessage(background, message);
    assert.equal(result.returned, true);
    assert.equal(result.responseCount, 1);
    assert.deepEqual(Object.keys(result.response).sort(), ['error', 'ok']);
    assert.deepEqual(result.response, { ok: false, error: 'Invalid request.' });
  }

  const unknown = loadBackground();
  await unknown.flush();
  const unknownResult = await invokeMessage(unknown, { type: 'NOT_A_REAL_TYPE' });
  assert.equal(unknownResult.returned, true);
  assert.equal(unknownResult.responseCount, 1);
  assert.deepEqual(unknownResult.response, { ok: false, error: 'Unknown message type.' });

  const exceptional = loadBackground({ storageGetError: new Error('Storage unavailable.') });
  await exceptional.flush();
  const exceptionResult = await invokeMessage(exceptional, { type: 'GET_GLOSSARY' });
  assert.equal(exceptionResult.returned, true);
  assert.equal(exceptionResult.responseCount, 1);
  assert.deepEqual(Object.keys(exceptionResult.response).sort(), ['error', 'ok']);
  assert.deepEqual(exceptionResult.response, { ok: false, error: 'Storage unavailable.' });
});

test('NVIDIA requests use the fixed endpoint, model, temperature, and bearer authorization', async () => {
  const background = loadBackground({
    initialStorage: {
      jargon_simplifier_api_key: 'fake-key',
      jargon_simplifier_settings: { level: 'simple' }
    },
    fetchResponder: () =>
      nvidiaResponse(
        JSON.stringify({ explanation: 'Plain text.', comparison: 'Everyday example.' })
      )
  });
  await background.flush();

  await invokeMessage(background, {
    type: 'GET_EXPLANATION',
    word: 'API',
    context: 'Context'
  });

  assert.equal(background.fetchMock.calls.length, 1);
  const call = background.fetchMock.calls[0];
  assert.equal(call.url, 'https://integrate.api.nvidia.com/v1/chat/completions');
  assert.equal(call.method, 'POST');
  assert.equal(call.headers['Content-Type'], 'application/json');
  assert.equal(call.headers.Authorization, 'Bearer fake-key');
  assert.equal(call.parsedBody.model, 'nvidia/nemotron-3.5-super-vl-120b-a12b');
  assert.equal(call.parsedBody.temperature, 0.3);
  assert.deepEqual(call.parsedBody.chat_template_kwargs, { enable_thinking: false });
  assert.equal(call.parsedBody.stream, false);
  assert.deepEqual(call.parsedBody.response_format, { type: 'json_object' });
  assert.deepEqual(
    Object.keys(call.parsedBody).sort(),
    ['chat_template_kwargs', 'max_tokens', 'messages', 'model', 'response_format', 'stream', 'temperature'].sort()
  );
  assert.equal(call.parsedBody.messages.length, 2);
  assert.equal(call.parsedBody.messages[0].role, 'system');
  assert.equal(call.parsedBody.messages[1].role, 'user');
});

test('NVIDIA HTTP, network, timeout, and malformed response failures resolve one failed envelope', async () => {
  const cases = [
    {
      name: 'HTTP failure',
      responder: () => nvidiaResponse('', { status: 500 }),
      expected: 'NVIDIA request failed with HTTP 500.'
    },
    {
      name: 'network rejection',
      responder: () => {
        throw new Error('socket closed');
      },
      expected: 'NVIDIA request failed.'
    },
    {
      name: 'timeout',
      responder: () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        throw error;
      },
      expected: 'NVIDIA request timed out.'
    },
    {
      name: 'malformed JSON',
      responder: () => nvidiaResponse('', { invalidJson: true }),
      expected: 'NVIDIA returned an invalid response.'
    },
    {
      name: 'missing choices',
      responder: () => nvidiaResponse('', { payload: {} }),
      expected: 'NVIDIA returned an invalid response.'
    },
    {
      name: 'invalid explanation schema',
      responder: () => nvidiaResponse('{"explanation":"Only one field"}'),
      expected: 'NVIDIA returned an invalid response.'
    }
  ];

  for (const testCase of cases) {
    const background = loadBackground({
      initialStorage: { jargon_simplifier_api_key: 'fake-key' },
      fetchResponder: testCase.responder
    });
    await background.flush();
    const result = await invokeMessage(background, {
      type: 'GET_EXPLANATION',
      word: 'API',
      context: ''
    });
    assert.equal(result.responseCount, 1, testCase.name);
    assert.deepEqual(Object.keys(result.response).sort(), ['error', 'ok'], testCase.name);
    assert.deepEqual(result.response, { ok: false, error: testCase.expected }, testCase.name);
  }
});

test('an invalid scan schema fails before the content script is asked to highlight', async () => {
  const sentMessages = [];
  const background = loadBackground({
    initialStorage: { jargon_simplifier_api_key: 'fake-key' },
    fetchResponder: () => nvidiaResponse('{"not":"an array"}'),
    sendTabMessage(tabId, message) {
      sentMessages.push({ tabId, message });
      return { ok: true, data: { count: 1 } };
    }
  });
  await background.flush();

  const result = await invokeMessage(background, { type: 'SCAN_PAGE', tabId: 7 });
  assert.equal(result.responseCount, 1);
  assert.deepEqual(result.response, { ok: false, error: 'NVIDIA returned an invalid response.' });
  assert.deepEqual(sentMessages, []);
});

test('scan sends the bounded-output prompt, scans up to 12000 characters, and normalizes term whitespace', async () => {
  const longText = 'x'.repeat(30000);
  const sentMessages = [];
  const executed = [];
  const background = loadBackground({
    initialStorage: { jargon_simplifier_api_key: 'fake-key' },
    fetchResponder: () => nvidiaResponse('{"terms":["REST\\n  API","API"]}'),
    executeScript(injection) {
      executed.push(injection);
      if (Array.isArray(injection.files)) {
        return [{ result: null }];
      }
      return [{ result: longText }];
    },
    sendTabMessage(tabId, message) {
      sentMessages.push({ tabId, message });
      return { ok: true, data: { count: 1 } };
    }
  });
  await background.flush();

  const result = await invokeMessage(background, { type: 'SCAN_PAGE', tabId: 11 });
  assert.equal(result.response.ok, true);
  assert.equal(background.fetchMock.calls.length, 1);

  const call = background.fetchMock.calls[0];
  const prompt = call.parsedBody.messages[0].content;
  assert.equal(
    prompt,
    'You identify beginner-unfriendly technical jargon in web page text. ' +
      'Ignore navigation, menus, and generic page labels such as "docs", "documentation", "guide", or "tutorial". ' +
      'Find technical terms, acronyms, and multi-word phrases that a beginner would not understand, such as "REST API", "OAuth 2.0 flow", "SHA-256 attestation", or "MCP server". ' +
      'Copy each term exactly as it appears in the text below so it can be matched on the page. ' +
      'Do not include common everyday words. Return the most important terms first, at most 40 terms. ' +
      'The reader wants explanations at a "simple" level. ' +
      'Respond ONLY with compact JSON of the form {"terms":["term one","term two"]}.'
  );
  assert.equal(call.parsedBody.max_tokens, 256);
  assert.equal(call.parsedBody.messages[1].content.length, 12000);
  assert.deepEqual(JSON.parse(JSON.stringify(executed[1].args)), [12000]);
  assert.deepEqual(JSON.parse(JSON.stringify(sentMessages[0].message)), {
    type: 'UNDERLINE_JARGON',
    terms: ['REST API', 'API']
  });
});

test('scan recovers complete terms from a length-truncated compact JSON response', async () => {
  const sentMessages = [];
  const background = loadBackground({
    initialStorage: { jargon_simplifier_api_key: 'fake-key' },
    fetchResponder: () =>
      nvidiaResponse('{"terms":["REST API","OAuth 2.0","partial', {
        finishReason: 'length'
      }),
    sendTabMessage(tabId, message) {
      sentMessages.push({ tabId, message });
      return { ok: true, data: { count: 2 } };
    }
  });
  await background.flush();

  const result = await invokeMessage(background, { type: 'SCAN_PAGE', tabId: 7 });
  assert.equal(result.response.ok, true);
  assert.equal(result.response.data.count, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(sentMessages[0].message)), {
    type: 'UNDERLINE_JARGON',
    terms: ['REST API', 'OAuth 2.0']
  });
});

test('scan rejects truncated JSON unless the response hit the token limit', async () => {
  const sentMessages = [];
  const background = loadBackground({
    initialStorage: { jargon_simplifier_api_key: 'fake-key' },
    fetchResponder: () =>
      nvidiaResponse('{"terms":["REST API","partial', { finishReason: 'stop' }),
    sendTabMessage(tabId, message) {
      sentMessages.push({ tabId, message });
      return { ok: true, data: { count: 1 } };
    }
  });
  await background.flush();

  const result = await invokeMessage(background, { type: 'SCAN_PAGE', tabId: 7 });
  assert.deepEqual(result.response, {
    ok: false,
    error: 'NVIDIA returned an invalid response.'
  });
  assert.deepEqual(sentMessages, []);
});

test('background page-text collection prefers article content and skips navigation chrome', async () => {
  const { document, window, NodeFilter, Element } = require('./helpers/fake-dom.cjs');
  while (document.documentElement.firstChild) {
    document.documentElement.removeChild(document.documentElement.firstChild);
  }
  document.body = new Element('body');
  document.documentElement.appendChild(document.body);

  const header = document.createElement('header');
  const headerText = document.createElement('p');
  headerText.appendChild(document.createTextNode('Docs Docs API'));
  header.appendChild(headerText);
  document.body.appendChild(header);

  const nav = document.createElement('nav');
  const navText = document.createElement('p');
  navText.appendChild(document.createTextNode('Docs API docs'));
  nav.appendChild(navText);
  document.body.appendChild(nav);

  const main = document.createElement('main');
  const article = document.createElement('article');
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('API docs explain APIs.'));
  article.appendChild(para);
  const aside = document.createElement('aside');
  const asideText = document.createElement('p');
  asideText.appendChild(document.createTextNode('Docs API docs'));
  aside.appendChild(asideText);
  article.appendChild(aside);
  main.appendChild(article);
  document.body.appendChild(main);

  let collectPageText = null;
  const background = loadBackground({
    initialStorage: { jargon_simplifier_api_key: 'fake-key' },
    executeScript(injection) {
      if (Array.isArray(injection.files)) {
        return [{ result: null }];
      }
      collectPageText = injection.func;
      return [{ result: 'API docs explain APIs.' }];
    },
    sendTabMessage() {
      return { ok: true, data: { count: 1 } };
    }
  });
  await background.flush();
  await invokeMessage(background, { type: 'SCAN_PAGE', tabId: 9 });

  assert.equal(typeof collectPageText, 'function');
  const context = vm.createContext({
    document,
    window,
    NodeFilter,
    Set,
    Number,
    RegExp,
    console
  });
  const collected = vm.runInContext(`(${collectPageText.toString()})(12000)`, context);
  assert.equal(collected, 'API docs explain APIs.');
});

test('clearing highlights injects the content script and retries when the tab has no receiver', async () => {
  const injected = [];
  let sendAttempts = 0;
  const background = loadBackground({
    executeScript(injection) {
      injected.push(injection);
      return [{ result: null }];
    },
    sendTabMessage() {
      sendAttempts += 1;
      if (sendAttempts === 1) {
        throw new Error('Could not establish connection. Receiving end does not exist.');
      }
      return { ok: true, data: { cleared: true } };
    }
  });
  await background.flush();

  const result = await invokeMessage(background, {
    type: 'CLEAR_PAGE_HIGHLIGHTS',
    tabId: 21
  });
  assert.equal(result.responseCount, 1);
  assert.deepEqual(result.response, { ok: true, data: { cleared: true } });
  assert.equal(sendAttempts, 2);
  assert.equal(injected.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(injected[0])), {
    target: { tabId: 21 },
    files: ['content/content.js']
  });
});

test('only chrome.storage.local is accessed', async () => {
  const background = loadBackground({
    initialStorage: {
      jargon_simplifier_settings: { level: 'simple' },
      jargon_simplifier_api_key: 'fake-key'
    }
  });
  await background.flush();
  await invokeMessage(background, { type: 'GET_SETTINGS' });
  await invokeMessage(background, { type: 'GET_GLOSSARY' });
  await invokeMessage(background, { type: 'GET_KNOWN_WORDS' });

  assert.ok(background.storageAreasAccessed.length > 0);
  assert.equal(background.storageAreasAccessed.every((area) => area === 'local'), true);
  assert.equal(background.storageAreasAccessed.includes('sync'), false);
});

test('scan filters known terms case-insensitively and returns the content script count', async () => {
  const sentMessages = [];
  const background = loadBackground({
    initialStorage: {
      jargon_simplifier_api_key: 'fake-key',
      jargon_simplifier_known_words: ['api']
    },
    fetchResponder: () => nvidiaResponse('["API", "Cache", "api"]'),
    sendTabMessage(tabId, message) {
      sentMessages.push({ tabId, message });
      return { ok: true, data: { count: 1 } };
    }
  });
  await background.flush();

  const result = await invokeMessage(background, { type: 'SCAN_PAGE', tabId: 9 });
  assert.deepEqual(result.response, {
    ok: true,
    data: { count: 1, terms: ['Cache'] }
  });
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].tabId, 9);
  assert.deepEqual(JSON.parse(JSON.stringify(sentMessages[0].message)), {
    type: 'UNDERLINE_JARGON',
    terms: ['Cache']
  });
});

test('glossary saves upsert case-insensitively and known terms normalize uniquely', async () => {
  const background = loadBackground();
  await background.flush();

  await invokeMessage(background, {
    type: 'SAVE_GLOSSARY',
    word: 'API',
    explanation: 'First explanation.',
    comparison: 'First comparison.',
    level: 'simple'
  });
  await invokeMessage(background, {
    type: 'SAVE_GLOSSARY',
    word: ' api ',
    explanation: 'Updated explanation.',
    comparison: 'Updated comparison.',
    level: 'normal'
  });

  const glossary = await invokeMessage(background, { type: 'GET_GLOSSARY' });
  assert.equal(glossary.response.data.length, 1);
  assert.equal(glossary.response.data[0].explanation, 'Updated explanation.');
  assert.equal(glossary.response.data[0].level, 'normal');

  await invokeMessage(background, { type: 'MARK_KNOWN', word: ' API ' });
  await invokeMessage(background, { type: 'MARK_KNOWN', word: 'api' });
  await invokeMessage(background, { type: 'MARK_KNOWN', word: 'Cache' });
  const known = await invokeMessage(background, { type: 'GET_KNOWN_WORDS' });
  assert.deepEqual(known.response.data, ['api', 'cache']);
});

test('a missing API key fails before any fetch call', async () => {
  let executionCount = 0;
  const background = loadBackground({
    executeScript() {
      executionCount += 1;
      return [{ result: 'Visible text' }];
    }
  });
  await background.flush();

  const result = await invokeMessage(background, { type: 'SCAN_PAGE', tabId: 3 });
  assert.equal(result.responseCount, 1);
  assert.equal(result.response.ok, false);
  assert.equal(background.fetchMock.calls.length, 0);
  assert.equal(executionCount, 0);
});

test('content script messaging failure produces a failed scan envelope', async () => {
  const background = loadBackground({
    initialStorage: { jargon_simplifier_api_key: 'fake-key' },
    fetchResponder: () => nvidiaResponse('["API"]'),
    sendTabMessage() {
      return { ok: false, error: 'The page could not be updated.' };
    }
  });
  await background.flush();

  const result = await invokeMessage(background, { type: 'SCAN_PAGE', tabId: 5 });
  assert.equal(result.responseCount, 1);
  assert.deepEqual(result.response, { ok: false, error: 'The page could not be updated.' });
});

test('GET_SETTINGS does not expose the API key to a content-script sender', async () => {
  const background = loadBackground({
    initialStorage: { jargon_simplifier_api_key: 'must-not-leak' }
  });
  await background.flush();
  const result = await invokeMessage(
    background,
    { type: 'GET_SETTINGS' },
    {
      id: 'test-extension-id',
      tab: { id: 4 },
      url: 'https://example.com/article'
    }
  );
  assert.equal(result.responseCount, 1);
  assert.deepEqual(result.response, { ok: false, error: 'Invalid request.' });
});

test('GET_SETTINGS allows the Settings page when it is open in a browser tab', async () => {
  const background = loadBackground({
    initialStorage: { jargon_simplifier_api_key: 'saved-key' }
  });
  await background.flush();
  const result = await invokeMessage(
    background,
    { type: 'GET_SETTINGS' },
    {
      id: 'test-extension-id',
      tab: { id: 8, url: 'chrome-extension://test-extension-id/settings/settings.html' },
      url: 'chrome-extension://test-extension-id/settings/settings.html'
    }
  );
  assert.equal(result.responseCount, 1);
  assert.deepEqual(result.response, {
    ok: true,
    data: { level: 'simple', apiKey: 'saved-key', hasApiKey: true }
  });
});

test('legacy local data migrates without losing level, glossary, or known terms', async () => {
  const legacyGlossary = [
    { word: 'Legacy', explanation: 'Old explanation.', level: 'normal', timestamp: 10 }
  ];
  const background = loadBackground({
    initialStorage: {
      jargon_simplifier_settings: {
        level: 'normal',
        apiKey: '  legacy-fake-key  ',
        endpoint: 'https://example.invalid'
      },
      jargon_simplifier_glossary: legacyGlossary,
      jargon_simplifier_known_words: ['legacy']
    }
  });
  await background.flush();

  assert.deepEqual(background.storage.jargon_simplifier_settings, { level: 'normal' });
  assert.equal(background.storage.jargon_simplifier_api_key, 'legacy-fake-key');
  assert.deepEqual(background.storage.jargon_simplifier_glossary, legacyGlossary);
  assert.deepEqual(background.storage.jargon_simplifier_known_words, ['legacy']);
});

test('overlapping glossary and known-term mutations preserve every submission', async () => {
  const background = loadBackground();
  await background.flush();

  const results = await Promise.all([
    invokeMessage(background, {
      type: 'SAVE_GLOSSARY',
      word: 'First',
      explanation: 'First explanation.',
      comparison: 'First comparison.',
      level: 'simple'
    }),
    invokeMessage(background, {
      type: 'SAVE_GLOSSARY',
      word: 'Second',
      explanation: 'Second explanation.',
      comparison: 'Second comparison.',
      level: 'simple'
    }),
    invokeMessage(background, { type: 'MARK_KNOWN', word: 'First' }),
    invokeMessage(background, { type: 'MARK_KNOWN', word: 'Second' })
  ]);

  assert.equal(results.every((result) => result.response.ok === true), true);
  const glossary = await invokeMessage(background, { type: 'GET_GLOSSARY' });
  const known = await invokeMessage(background, { type: 'GET_KNOWN_WORDS' });
  assert.deepEqual(
    glossary.response.data.map((record) => record.word).sort(),
    ['First', 'Second']
  );
  assert.deepEqual(known.response.data.slice().sort(), ['first', 'second']);
});

async function invokeMessage(background, message, sender = trustedSender) {
  const responses = [];
  const returned = background.messageListener(message, sender, (response) => {
    responses.push(response);
  });
  assert.equal(returned, true, 'The listener should synchronously return true.');

  if (responses.length === 0) {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('Response channel unresolved sentinel.')),
        1000
      );
      const check = () => {
        if (responses.length > 0) {
          clearTimeout(timeout);
          resolve();
          return;
        }
        setTimeout(check, 2);
      };
      check();
    });
  }

  await new Promise((resolve) => setTimeout(resolve, 15));
  return {
    returned,
    response: responses[0] === undefined ? undefined : JSON.parse(JSON.stringify(responses[0])),
    responseCount: responses.length
  };
}
