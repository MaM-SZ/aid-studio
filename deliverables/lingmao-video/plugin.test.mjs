import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('./plugin.js', import.meta.url), 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return '';
});
const plugin = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const seedance = 'doubao-seedance-2-0-260128';
const wan = 'wan3.0-video';
const body = { prompt: 'moving clouds', duration: 5, resolution: '720p', ratio: '16:9' };
const ctx = { model: seedance, requestBody: body, apiKey: 'fixture', baseUrl: 'https://lm.sls.cn' };
const done = { code: 'success', data: { status: 'SUCCESS', total_tokens: 50638, result_url: 'https://example.com/video.mp4', resolution: '480P', duration: 5 } };

test('only the requested models are declared under the independent plugin key', () => {
  assert.deepEqual(plugin.meta?.models, [
    'doubao-seedance-2-5-260628', 'doubao-seedance-2-5-flash-261115', seedance,
    'doubao-seedance-2-0-fast-260128', 'doubao-seedance-2-0-mini-260615', wan,
  ]);
  assert.equal(plugin.meta.key, 'lingmao-video');
});

test('native Ark content and model alias reach the documented submit endpoint', () => {
  assert.equal(typeof plugin.buildSubmitRequest, 'function');
  const requestBody = { ...body, content: [
    { type: 'text', text: 'move the camera' },
    { type: 'video_url', role: 'reference_video', video_url: { url: 'https://example.com/reference.mp4' } },
  ] };
  const outbound = plugin.buildSubmitRequest({ ...ctx, requestBody });
  assert.equal(outbound.url, 'https://lm.sls.cn/v2/video/generations');
  assert.equal(outbound.body.model, 'doubao-seedance-2-0');
  assert.equal(outbound.body.prompt, 'move the camera');
  assert.equal(outbound.body.aspect_ratio, '16:9');
  assert.equal(outbound.body.content[0].type, 'video_url');
  assert.equal(plugin.extractUsage({ ...ctx, requestBody }).video_input, 'video');
});

test('Wan meters duration and resolution instead of tokens', () => {
  assert.equal(typeof plugin.extractUsage, 'function');
  const context = { ...ctx, model: wan };
  assert.deepEqual(plugin.extractUsage(context), { seconds: 5, resolution: '720p' });
  assert.equal(plugin.buildSubmitRequest(context).body.resolution, '720P');
  assert.deepEqual(plugin.extractUsageOnComplete(context, { status: 'SUCCESS' }, done), { seconds: 5, resolution: '480p' });
});

test('Wan converts an Ark first frame into Lingmao media and keeps per-second usage', () => {
  const firstFrame = 'https://example.com/frame.png?signature=fixture';
  const request = { ...ctx, model: wan, requestBody: { model: wan, resolution: '480p', duration: 5, ratio: 'adaptive', content: [
    { type: 'image_url', role: 'first_frame', image_url: { url: firstFrame } },
    { type: 'text', text: 'Make the windmill turn' },
  ] } };
  const decoded = plugin.native.arkSubmit({ model: wan, body: { kind: 'json', value: request.requestBody } });
  const submit = plugin.buildSubmitRequest({ ...request, requestBody: decoded.requestBody });
  assert.equal(submit.action, 'image_to_video');
  assert.deepEqual(submit.body, {
    model: wan, prompt: 'Make the windmill turn', duration: 5, resolution: '480P',
    aspect_ratio: 'adaptive', media: [{ type: 'first_frame', url: firstFrame }],
  });
  assert.deepEqual(plugin.extractUsage(request), { seconds: 5, resolution: '480p' });
});

test('Wan rejects an Ark first frame without a URL instead of generating from text', () => {
  const requestBody = { ...body, content: [{ type: 'image_url', role: 'first_frame', image_url: {} }] };
  assert.throws(() => plugin.buildSubmitRequest({ ...ctx, model: wan, requestBody }), /Wan.*image URL/i);
});

test('Wan rejects unsupported Ark media roles and multiple first frames', () => {
  const first = { type: 'image_url', role: 'first_frame', image_url: { url: 'https://example.com/frame.png' } };
  for (const content of [[{ ...first, role: 'last_frame' }], [first, first]]) {
    assert.throws(() => plugin.buildSubmitRequest({ ...ctx, model: wan, requestBody: { ...body, content } }), /Wan.*one first frame/i);
  }
});

test('Wan keeps existing text-only and native media requests compatible', () => {
  const context = { ...ctx, model: wan };
  assert.equal(plugin.buildSubmitRequest(context).action, 'text_to_video');
  const media = [{ type: 'first_frame', url: 'https://example.com/frame.png' }];
  const submit = plugin.buildSubmitRequest({ ...context, requestBody: { ...body, media } });
  assert.equal(submit.action, 'image_to_video');
  assert.deepEqual(submit.body.media, media);
});

test('query retains the task ID and settles on provider token usage', () => {
  assert.equal(typeof plugin.parseTaskResult, 'function');
  assert.deepEqual(plugin.parseSubmitResponse(ctx, { statusCode: 200, body: { task_id: 'vid_fixture' } }), { taskId: 'vid_fixture' });
  assert.equal(plugin.buildQueryRequest({ ...ctx, taskId: 'vid_fixture' }).url, 'https://lm.sls.cn/v2/video/generations/vid_fixture');
  const task = plugin.parseTaskResult(ctx, done, {status: 200});
  assert.equal(task.status, 'SUCCESS');
  assert.equal(task.url, 'https://example.com/video.mp4');
  assert.deepEqual(plugin.extractUsageOnComplete(ctx, task, done), { tokens: 50638, resolution: '480p' });
  assert.equal(plugin.native.arkStatus(ctx, { task_id: 'task_fixture', status: 'SUCCESS', data: done }).content.video_url, task.url);
  assert.equal(plugin.parseTaskResult(ctx, { code: 'success', data: { ...done.data, total_tokens: 0 } }).status, 'IN_PROGRESS');
});

test('client input cannot select a different model or send channel keys to another host', () => {
  assert.equal(typeof plugin.buildSubmitRequest, 'function');
  assert.throws(() => plugin.buildSubmitRequest({ ...ctx, baseUrl: 'https://other.example' }), /base URL/);
  assert.equal(plugin.buildSubmitRequest({ ...ctx, requestBody: { ...body, model: 'other' } }).body.model, 'doubao-seedance-2-0');
});

test('OpenAI video content proxies the result without channel credentials', () => {
  assert.equal(typeof plugin.listArtifacts, 'function');
  assert.deepEqual(plugin.listArtifacts({ status: 'SUCCESS', data: done }), [{ key: 'video', type: 'video' }]);
  assert.deepEqual(plugin.listArtifacts({ status: 'QUEUED', data: done }), []);
  assert.deepEqual(plugin.buildContentRequest({ data: done, artifactKey: 'video', clientRequest: { method: 'GET' } }), {
    method: 'GET', url: done.data.result_url, credentialless: true,
  });
  assert.throws(() => plugin.buildContentRequest({ data: done, artifactKey: 'other', clientRequest: { method: 'GET' } }), /artifact_not_found/);
});
