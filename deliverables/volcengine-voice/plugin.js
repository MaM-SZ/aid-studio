const model = 'seed-tts-2.0';
const baseUrl = 'https://openspeech.bytedance.com';
const path = '/api/v3/tts/unidirectional/sse';

export const meta = {
  apiVersion: 1,
  key: 'volcengine-voice',
  name: 'Volcengine Voice',
  description: { en: 'Official Doubao text to speech', zh: '豆包官方语音合成' },
  version: '1.0.0',
  author: { name: 'DreamBuilder' },
  baseUrl,
  auth: 'api_key',
  fetchMode: 'per_task',
  models: [model],
  submitResponseTypes: ['sse'],
  routes: [{ method: 'POST', path, type: 'submit', decode: 'decode', render: 'render', retainResult: false }],
  usageSchema: {
    characters: { type: 'number', unit: 'count', unitLabel: { en: 'character', zh: '字符' } },
  },
  usageExamples: [{ label: '100 characters', facts: { characters: 100 } }],
};

function validateRequest(request) {
  const params = request?.req_params;
  if (request?.model !== undefined && request.model !== model) throw new Error('Unsupported model');
  if (typeof params?.text !== 'string' || !params.text.trim()) throw new Error('req_params.text is required');
  if (typeof params.speaker !== 'string' || !params.speaker.trim()) throw new Error('req_params.speaker is required');
  if (params.ssml !== undefined) throw new Error('Only plain text is supported');
}

export const native = {
  decode(ctx) {
    if (ctx.body?.kind !== 'json') throw new Error('Expected a JSON speech request');
    const requestBody = ctx.body.value;
    validateRequest(requestBody);
    return { kind: 'submit', model, requestBody };
  },
  render(_ctx, task) {
    return { status: task.status, ...task.data };
  },
};

export function buildSubmitRequest(ctx) {
  if (ctx.baseUrl?.replace(/\/+$/, '') !== baseUrl) throw new Error('Invalid Volcengine Voice base URL');
  const key = ctx.apiKey?.trim();
  if (!key || /[\r\n]/.test(key)) throw new Error('A Volcengine Voice API key is required');
  validateRequest(ctx.requestBody);
  const { model: _gatewayModel, ...body } = ctx.requestBody;
  return {
    url: baseUrl + path,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'X-Api-Key': key,
      'X-Api-Resource-Id': model,
      'X-Api-Request-Id': utils.uuid(),
      'X-Control-Require-Usage-Tokens-Return': '*',
    },
    body,
    action: 'text_to_speech',
    responseType: 'sse',
  };
}

export function extractUsage(ctx) {
  validateRequest(ctx.requestBody);
  // Reserve two units per code point. The final event supplies the official count.
  return { characters: 2 * Array.from(ctx.requestBody.req_params.text).length };
}

export function parseSubmitEvent(_ctx, event, previousState) {
  const data = JSON.parse(event.data);
  if (!Number.isInteger(data?.code)) throw new Error('Invalid Volcengine Voice event');
  const hasAudio = previousState?.hasAudio === true ||
    (event.event === '352' && data.code === 0 && typeof data.data === 'string' && data.data.length > 0);

  if (event.event === '151' || event.event === '153' || (data.code !== 0 && data.code !== 20000000)) {
    return { state: { hasAudio, failed: true, code: data.code }, done: true };
  }
  if (event.event === '152' && data.code === 20000000) {
    const count = data.usage?.text_words;
    const usage = Number.isSafeInteger(count) && count >= 0 ? { text_words: count } : null;
    return { state: { hasAudio, finished: true, usage }, done: true };
  }
  return { state: { hasAudio }, done: false };
}

export function parseSubmitResponse(ctx, response) {
  const body = response.body;
  const taskId = ctx.publicTaskId;
  if (response.statusCode < 200 || response.statusCode >= 300 || !taskId || (!body?.finished && !body?.failed)) {
    throw new Error('Unrecognized Volcengine Voice completion'.toLowerCase());
  }
  if (body.failed || !body.hasAudio) {
    return { taskId, taskData: { code: body.code ?? null }, immediate: { status: 'FAILURE', reason: 'Volcengine Voice did not complete synthesis' } };
  }
  return { taskId, taskData: { usage: body.usage }, immediate: { status: 'SUCCESS', progress: '100%' } };
}

export function extractUsageOnComplete(_ctx, result, body) {
  const count = body?.usage?.text_words;
  if (result.status !== 'SUCCESS' || !Number.isSafeInteger(count) || count < 0) return null;
  return { characters: count };
}

// This upstream operation terminates on the original SSE connection.
export function buildQueryRequest() {
  throw new Error('Volcengine Voice synthesis has no query endpoint');
}

export function parseTaskResult() {
  return { status: 'UNKNOWN' };
}
