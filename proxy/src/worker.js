const NVIDIA_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
const NVIDIA_TEMPERATURE = 0.3;
const DEFAULT_NVIDIA_ENDPOINT = 'https://integrate.api.nvidia.com/v1/chat/completions';
const REQUEST_TIMEOUT_MS = 25000;
const MAX_SCAN_TEXT_LENGTH = 16000;
const MAX_TERM_LENGTH = 200;
const MAX_CONTEXT_LENGTH = 400;
const MAX_BODY_BYTES = 128 * 1024;
const SCAN_MAX_TOKENS = 768;
const EXPLANATION_MAX_TOKENS = 1024;
const TEST_MAX_TOKENS = 32;
const VALID_LEVELS = new Set(['very simple', 'simple', 'normal']);
const DEFAULT_LEVEL = 'simple';
const JSON_RESPONSE_FORMAT = { type: 'json_object' };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({ ok: true });
    }
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed.' }, 405);
    }

    try {
      const rate = await checkRateLimit(request, env);
      if (!rate.allowed) {
        return jsonResponse(
          { error: 'Too many requests. Please wait a moment and try again.' },
          429
        );
      }

      if (url.pathname === '/scan') {
        const body = await readJson(request);
        const text = requireScanText(body);
        const level = requireLevel(body.level);
        return await callNvidiaApi(env, buildScanMessages(text, level), {
          maxTokens: SCAN_MAX_TOKENS,
          responseFormat: JSON_RESPONSE_FORMAT
        });
      }

      if (url.pathname === '/explain') {
        const body = await readJson(request);
        const { word, context } = requireExplanationInput(body);
        const level = requireLevel(body.level);
        return await callNvidiaApi(env, buildExplanationMessages(word, context, level), {
          maxTokens: EXPLANATION_MAX_TOKENS,
          responseFormat: JSON_RESPONSE_FORMAT
        });
      }

      if (url.pathname === '/test') {
        await readJson(request);
        await callNvidiaApi(
          env,
          [
            { role: 'system', content: 'Reply with the single word OK.' },
            { role: 'user', content: 'Connection test.' }
          ],
          { maxTokens: TEST_MAX_TOKENS }
        );
        return jsonResponse({ valid: true });
      }

      return jsonResponse({ error: 'Not found.' }, 404);
    } catch (error) {
      if (error instanceof HttpError) {
        return jsonResponse({ error: error.message }, error.status);
      }
      return jsonResponse({ error: 'Something went wrong.' }, 500);
    }
  }
};

async function checkRateLimit(request, env) {
  if (!env.RATE_LIMITER || typeof env.RATE_LIMITER.limit !== 'function') {
    return { allowed: true };
  }
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const result = await env.RATE_LIMITER.limit({ key: `jargon-simplifier:${ip}` });
  return { allowed: Boolean(result && result.success) };
}

async function readJson(request) {
  const contentLength = request.headers.get('content-length');
  if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
    throw new HttpError(413, 'Request is too large.');
  }

  let raw;
  try {
    raw = await request.text();
  } catch (error) {
    throw new HttpError(400, 'Invalid request.');
  }
  if (raw.length > MAX_BODY_BYTES) {
    throw new HttpError(413, 'Request is too large.');
  }

  let parsed;
  try {
    parsed = JSON.parse(raw || '{}');
  } catch (error) {
    throw new HttpError(400, 'Invalid request.');
  }
  if (!isPlainObject(parsed)) {
    throw new HttpError(400, 'Invalid request.');
  }
  return parsed;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function requireScanText(body) {
  if (
    typeof body.text !== 'string' ||
    !body.text.trim() ||
    body.text.length > MAX_SCAN_TEXT_LENGTH
  ) {
    throw new HttpError(400, 'Invalid scan request.');
  }
  return body.text;
}

function requireExplanationInput(body) {
  if (
    typeof body.word !== 'string' ||
    !body.word.trim() ||
    body.word.trim().length > MAX_TERM_LENGTH
  ) {
    throw new HttpError(400, 'Invalid explanation request.');
  }
  if (
    body.context !== undefined &&
    (typeof body.context !== 'string' || body.context.length > MAX_CONTEXT_LENGTH)
  ) {
    throw new HttpError(400, 'Invalid explanation request.');
  }
  return {
    word: body.word.trim(),
    context: body.context || ''
  };
}

function requireLevel(value) {
  if (value === undefined) {
    return DEFAULT_LEVEL;
  }
  if (typeof value !== 'string' || !VALID_LEVELS.has(value)) {
    throw new HttpError(400, 'Invalid explanation level.');
  }
  return value;
}

function buildScanMessages(text, level) {
  const explanationLevel = VALID_LEVELS.has(level) ? level : DEFAULT_LEVEL;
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
  const explanationLevel = VALID_LEVELS.has(level) ? level : DEFAULT_LEVEL;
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

async function callNvidiaApi(env, messages, options = {}) {
  const apiKey = typeof env.NVIDIA_API_KEY === 'string' ? env.NVIDIA_API_KEY.trim() : '';
  if (!apiKey) {
    throw new HttpError(500, 'The explanation service is not configured.');
  }

  const nvidiaEndpoint = typeof env.NVIDIA_ENDPOINT === 'string' && env.NVIDIA_ENDPOINT.trim()
    ? env.NVIDIA_ENDPOINT.trim()
    : DEFAULT_NVIDIA_ENDPOINT;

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
  let response;
  try {
    response = await fetch(nvidiaEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal
    });
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new HttpError(504, 'The AI service timed out.');
    }
    throw new HttpError(502, 'The AI service could not be reached.');
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response || !response.ok) {
    const status = response && Number.isInteger(response.status) ? response.status : 0;
    throw new HttpError(502, `The AI service failed with HTTP ${status}.`);
  }

  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    throw new HttpError(502, 'The AI service returned an invalid response.');
  }

  const choice = payload && Array.isArray(payload.choices) ? payload.choices[0] : null;
  const content =
    choice && choice.message && typeof choice.message.content === 'string'
      ? choice.message.content
      : null;
  if (content === null) {
    throw new HttpError(502, 'The AI service returned an invalid response.');
  }
  const finishReason =
    choice && typeof choice.finish_reason === 'string' ? choice.finish_reason : '';
  return jsonResponse({ content, finishReason });
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  };
}
