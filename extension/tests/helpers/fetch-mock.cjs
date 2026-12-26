'use strict';

function createFetchMock(responder) {
  const calls = [];
  const fetch = async (url, options) => {
    const call = {
      url,
      options,
      method: options && options.method,
      headers: options && options.headers ? { ...options.headers } : {},
      body: options && options.body,
      parsedBody:
        options && typeof options.body === 'string' ? JSON.parse(options.body) : undefined
    };
    calls.push(call);

    if (typeof responder === 'function') {
      return responder(call, calls.length);
    }
    if (responder !== undefined) {
      return responder;
    }
    return nvidiaResponse('["api", "cache"]');
  };
  fetch.calls = calls;
  return fetch;
}

function nvidiaResponse(content, options = {}) {
  const status = options.status || 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      if (options.invalidJson) {
        throw new SyntaxError('Unexpected token');
      }
      if (options.payload !== undefined) {
        return options.payload;
      }
      return {
        choices: [
          {
            message: {
              content
            },
            finish_reason: options.finishReason || 'stop'
          }
        ]
      };
    }
  };
}

function proxyResponse(content, options = {}) {
  const status = options.status || 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      if (options.invalidJson) {
        throw new SyntaxError('Unexpected token');
      }
      if (options.payload !== undefined) {
        return options.payload;
      }
      return {
        content,
        finishReason: options.finishReason || 'stop'
      };
    }
  };
}

module.exports = {
  createFetchMock,
  nvidiaResponse,
  proxyResponse
};
