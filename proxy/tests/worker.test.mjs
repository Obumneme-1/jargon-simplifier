import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const BASE_URL = 'http://127.0.0.1:0';
const { default: worker } = await import('../src/worker.js');
const originalFetch = globalThis.fetch;

function makeEnv(overrides = {}) {
  return {
    NVIDIA_API_KEY: 'test-nvidia-key',
    NVIDIA_ENDPOINT: 'http://127.0.0.1:9999/v1/chat/completions',
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    ...overrides
  };
}

async function startMockServer(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        try {
          const result = handler(req, body);
          if (result && typeof result.then === 'function') {
            result.then(r => {
              res.writeHead(r.status, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(r.body));
            }).catch(err => {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: err.message }));
            });
          } else {
            res.writeHead(result.status, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(result.body));
          }
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: err.message }));
        }
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, port, url: `http://127.0.0.1:${port}` });
    });
  });
}

test('GET /health returns ok', async () => {
  globalThis.fetch = originalFetch;
  const response = await worker.fetch(new Request(`${BASE_URL}/health`, { method: 'GET' }), makeEnv());
  assert.equal(response.status, 200);
  const json = await response.json();
  assert.equal(json.ok, true);
});

test('POST /scan forwards to local NVIDIA mock and returns content', async () => {
  const { server, port, url } = await startMockServer((req, body) => {
    assert.equal(req.method, 'POST');
    assert.equal(req.url, '/v1/chat/completions');
    const parsed = JSON.parse(body);
    assert.equal(parsed.model, 'nvidia/nemotron-3.5-super-vl-120b-a12b');
    assert.equal(parsed.temperature, 0.3);
    assert.equal(parsed.stream, false);
    assert.deepEqual(parsed.chat_template_kwargs, { enable_thinking: false });
    assert.deepEqual(parsed.response_format, { type: 'json_object' });
    assert.equal(parsed.max_tokens, 768);
    assert.equal(parsed.messages[0].role, 'system');
    assert.equal(parsed.messages[1].role, 'user');
    assert.ok(parsed.messages[1].content.includes('API docs'));
    return {
      status: 200,
      body: { choices: [{ message: { content: '{"terms":["API","cache"]}' }, finish_reason: 'stop' }] }
    };
  });

  try {
    globalThis.fetch = async (input) => {
      assert.equal(input, `${url}/v1/chat/completions`);
      return new Response(JSON.stringify({
        choices: [{ message: { content: '{"terms":["API","cache"]}' }, finish_reason: 'stop' }]
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const env = makeEnv({ NVIDIA_ENDPOINT: `${url}/v1/chat/completions` });
    const response = await worker.fetch(
      new Request(`${BASE_URL}/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'API docs explain APIs.', level: 'simple' })
      }),
      env
    );
    assert.equal(response.status, 200);
    const json = await response.json();
    assert.equal(json.content, '{"terms":["API","cache"]}');
    assert.equal(json.finishReason, 'stop');
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('POST /scan rejects missing text', async () => {
  globalThis.fetch = originalFetch;
  const response = await worker.fetch(
    new Request(`${BASE_URL}/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    }),
    makeEnv()
  );
  assert.equal(response.status, 400);
  const json = await response.json();
  assert.equal(json.error, 'Invalid scan request.');
});

test('POST /explain forwards to local NVIDIA mock and returns content', async () => {
  const { server, port, url } = await startMockServer((req, body) => {
    const parsed = JSON.parse(body);
    assert.equal(parsed.max_tokens, 1024);
    assert.ok(parsed.messages[0].content.includes('at a "normal" explanation level'));
    assert.ok(parsed.messages[1].content.includes('Term: API'));
    return {
      status: 200,
      body: { choices: [{ message: { content: '{"explanation":"An API is a contract.","comparison":"Like a waiter."}' }, finish_reason: 'stop' }] }
    };
  });

  try {
    globalThis.fetch = async (input) => {
      assert.equal(input, `${url}/v1/chat/completions`);
      return new Response(JSON.stringify({
        choices: [{ message: { content: '{"explanation":"An API is a contract.","comparison":"Like a waiter."}' }, finish_reason: 'stop' }]
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const env = makeEnv({ NVIDIA_ENDPOINT: `${url}/v1/chat/completions` });
    const response = await worker.fetch(
      new Request(`${BASE_URL}/explain`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ word: 'API', context: 'The REST API', level: 'normal' })
      }),
      env
    );
    assert.equal(response.status, 200);
    const json = await response.json();
    assert.equal(json.content, '{"explanation":"An API is a contract.","comparison":"Like a waiter."}');
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('POST /explain rejects missing word', async () => {
  globalThis.fetch = originalFetch;
  const response = await worker.fetch(
    new Request(`${BASE_URL}/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    }),
    makeEnv()
  );
  assert.equal(response.status, 400);
  const json = await response.json();
  assert.equal(json.error, 'Invalid explanation request.');
});

test('POST /test calls NVIDIA and returns valid', async () => {
  const { server, port, url } = await startMockServer((req, body) => {
    const parsed = JSON.parse(body);
    assert.equal(parsed.max_tokens, 32);
    assert.equal(parsed.messages[0].content, 'Reply with the single word OK.');
    return {
      status: 200,
      body: { choices: [{ message: { content: 'OK' } }] }
    };
  });

  try {
    globalThis.fetch = async (input) => {
      assert.equal(input, `${url}/v1/chat/completions`);
      return new Response(JSON.stringify({
        choices: [{ message: { content: 'OK' } }]
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const env = makeEnv({ NVIDIA_ENDPOINT: `${url}/v1/chat/completions` });
    const response = await worker.fetch(
      new Request(`${BASE_URL}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      }),
      env
    );
    assert.equal(response.status, 200);
    const json = await response.json();
    assert.equal(json.valid, true);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('missing NVIDIA_API_KEY returns 500', async () => {
  globalThis.fetch = originalFetch;
  const env = makeEnv({ NVIDIA_API_KEY: '' });
  const response = await worker.fetch(
    new Request(`${BASE_URL}/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'API', level: 'simple' })
    }),
    env
  );
  assert.equal(response.status, 500);
  const json = await response.json();
  assert.equal(json.error, 'The explanation service is not configured.');
});

test('rate limiter blocks when configured', async () => {
  globalThis.fetch = originalFetch;
  const env = makeEnv({
    RATE_LIMITER: { limit: async () => ({ success: false }) }
  });
  const response = await worker.fetch(
    new Request(`${BASE_URL}/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'API', level: 'simple' })
    }),
    env
  );
  assert.equal(response.status, 429);
  const json = await response.json();
  assert.equal(json.error, 'Too many requests. Please wait a moment and try again.');
});

test('OPTIONS preflight returns 204', async () => {
  globalThis.fetch = originalFetch;
  const response = await worker.fetch(new Request(`${BASE_URL}/scan`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://example.com' }
  }), makeEnv());
  assert.equal(response.status, 204);
});

test('unknown path returns 404', async () => {
  globalThis.fetch = originalFetch;
  const response = await worker.fetch(
    new Request(`${BASE_URL}/unknown`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    }),
    makeEnv()
  );
  assert.equal(response.status, 404);
});

test('GET non-health returns 405', async () => {
  globalThis.fetch = originalFetch;
  const response = await worker.fetch(new Request(`${BASE_URL}/scan`, { method: 'GET' }), makeEnv());
  assert.equal(response.status, 405);
});

globalThis.fetch = originalFetch;
