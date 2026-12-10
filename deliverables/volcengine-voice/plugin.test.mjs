import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('./plugin.js', import.meta.url), 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return '';
});
const plugin = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
globalThis.utils = { uuid: randomUUID };
const model = 'seed-tts-2.0';
const baseUrl = 'https://openspeech.bytedance.com';
const requestBody = { req_params: { text: '你好，语音测试', speaker: 'zh_female_vv_uranus_bigtts', audio_params: { format: 'mp3' } } };
const ctx = { model, baseUrl, requestBody, apiKey: 'fixture', publicTaskId: 'task_fixture' };
const event = (id, body) => ({ event: String(id), data: JSON.stringify(body) });
const frame = event(352, { code: 0, data: 'YWJj' });
const complete = count => event(152, { code: 20000000, data: null, usage: { text_words: count } });
const status = state => plugin.parseSubmitResponse(ctx, { statusCode: 200, body: state });

test('pins the model and sends the channel credential only to the official SSE endpoint', () => {
  assert.deepEqual(plugin.meta?.models, [model]);
  assert.deepEqual(plugin.native.decode({ body: { kind: 'json', value: requestBody } }), { kind: 'submit', model, requestBody });
  const request = plugin.buildSubmitRequest(ctx);
  assert.equal(request.url, `${baseUrl}/api/v3/tts/unidirectional/sse`);
  assert.equal(request.headers['X-Api-Key'], 'fixture');
  assert.equal(request.headers['X-Api-Resource-Id'], model);
  assert.equal(request.headers['X-Control-Require-Usage-Tokens-Return'], '*');
  assert.match(request.headers['X-Api-Request-Id'], /^[0-9a-f-]{36}$/);
  assert.equal(request.responseType, 'sse');
  assert.deepEqual(request.body, requestBody);
  assert.throws(() => plugin.buildSubmitRequest({ ...ctx, baseUrl: 'https://other.example' }), /base URL/);
  assert.throws(() => plugin.native.decode({ body: { kind: 'json', value: { ...requestBody, model: 'other' } } }), /model/);
});

test('settles the official final count, including zero, without retaining audio in task state', () => {
  const audio = plugin.parseSubmitEvent(ctx, frame, null);
  assert.equal(audio.done, false);
  assert.equal(JSON.stringify(audio.state).includes('YWJj'), false);
  assert.deepEqual(plugin.extractUsage(ctx), { characters: 14 });
  for (const count of [0, 7]) {
    const finish = plugin.parseSubmitEvent(ctx, complete(count), audio.state);
    assert.equal(finish.done, true);
    const task = status(finish.state);
    assert.equal(task.immediate.status, 'SUCCESS');
    assert.deepEqual(plugin.extractUsageOnComplete(ctx, task.immediate, task.taskData), { characters: count });
  }
});

test('vendor failure settles as FAILURE, and missing or malformed usage cannot settle to zero', () => {
  const failed = plugin.parseSubmitEvent(ctx, event(153, { code: 45000000, message: 'error' }), null);
  assert.equal(failed.done, true);
  assert.equal(status(failed.state).immediate.status, 'FAILURE');
  const audio = plugin.parseSubmitEvent(ctx, frame, null);
  for (const count of [undefined, -1, 1.5, '7']) {
    const end = plugin.parseSubmitEvent(ctx, complete(count), audio.state);
    const task = status(end.state);
    assert.equal(task.immediate.status, 'SUCCESS');
    assert.equal(plugin.extractUsageOnComplete(ctx, task.immediate, task.taskData), null);
  }
  assert.equal(status(plugin.parseSubmitEvent(ctx, complete(0), null).state).immediate.status, 'FAILURE');
  assert.throws(() => status(null), /unrecognized/);
});
