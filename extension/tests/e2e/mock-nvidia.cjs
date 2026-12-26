'use strict';

/**
 * Deterministic mock of https://integrate.api.nvidia.com/v1/chat/completions
 * for Playwright end-to-end tests. No real NVIDIA credentials or network are used.
 */

function jsonBody(content) {
  return JSON.stringify({ choices: [{ message: { content } }] });
}

const SCAN_CONTENT = JSON.stringify({ terms: ['API', 'cache', 'polymorphism'] });
const EXPLANATION_CONTENT = JSON.stringify({
  explanation: 'An application programming interface is a shared contract that lets two programs talk to each other without knowing how each other works.',
  comparison: 'Like a waiter in a restaurant who takes your order to the kitchen and brings your food back.'
});

function createMock(options = {}) {
  const calls = [];
  let scanContent = options.scanContent ?? SCAN_CONTENT;
  let explanationContent = options.explanationContent ?? EXPLANATION_CONTENT;
  let httpFail = false;
  let malformed = false;

  async function handler(route) {
    const request = route.request();
    const call = {
      url: request.url(),
      method: request.method(),
      postData: request.postData() || '',
      headers: request.headers() || {}
    };
    calls.push(call);

    const worker = typeof request.serviceWorker === 'function' ? request.serviceWorker() : null;
    if (worker) {
      call.workerUrl = worker.url();
    }

    if (httpFail) {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'internal server error' })
      });
      return;
    }
    if (malformed) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '{ not valid json'
      });
      return;
    }

    const isExplanation = call.postData.includes('"Term:"');
    const content = isExplanation ? explanationContent : scanContent;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: jsonBody(content)
    });
  }

  return {
    handler,
    calls,
    get lastCall() {
      return calls[calls.length - 1] || {};
    },
    setScanContent(content) {
      scanContent = content;
    },
    setExplanationContent(content) {
      explanationContent = content;
    },
    setHttpFail(value) {
      httpFail = value;
    },
    setMalformed(value) {
      malformed = value;
    },
    clear() {
      calls.length = 0;
    }
  };
}

module.exports = {
  createMock,
  SCAN_CONTENT,
  EXPLANATION_CONTENT
};
