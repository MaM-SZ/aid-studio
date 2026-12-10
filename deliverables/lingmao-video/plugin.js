const upstreamHost = 'https://lm.sls.cn';
const upstreamPath = '/v2/video/generations';
const arkPath = '/api/v3/contents/generations/tasks';
const pixels = { '480p': 854 * 480, '720p': 1280 * 720, '1080p': 1920 * 1080, '4k': 3840 * 2160 };
const small = ['480p', '720p'];
const hd = [...small, '1080p'];
const uhd = [...hd, '4k'];
const models = {
  'doubao-seedance-2-5-260628': { upstream: 'doubao-seedance-2-5', resolutions: hd, max: 30 },
  'doubao-seedance-2-5-flash-261115': { upstream: 'doubao-seedance-2-5-flash', resolutions: small, max: 30 },
  'doubao-seedance-2-0-260128': { upstream: 'doubao-seedance-2-0', resolutions: uhd, max: 15 },
  'doubao-seedance-2-0-fast-260128': { upstream: 'doubao-seedance-2-0-fast', resolutions: small, max: 15 },
  'doubao-seedance-2-0-mini-260615': { upstream: 'doubao-seedance-2-0-mini', resolutions: small, max: 15 },
  'wan3.0-video': { upstream: 'wan3.0-video', resolutions: hd, max: 15, bySeconds: true },
};

const estimateTokens = (seconds, resolution) => Math.ceil(seconds * pixels[resolution] * 24 / 1024);

export const meta = {
  apiVersion: 1,
  key: 'lingmao-video',
  name: 'Lingmao Video',
  description: { en: 'Lingmao Seedance and Wan video generation', zh: '灵猫智算 Seedance 和万相视频生成' },
  author: { name: 'DreamBuilder' },
  version: '1.0.1',
  baseUrl: upstreamHost,
  auth: 'api_key',
  fetchMode: 'per_task',
  requiredCapabilities: ['duration-auto@1'],
  models: Object.keys(models),
  protocols: [{ name: 'openai_video', models: Object.keys(models) }],
  routes: [
    { method: 'POST', path: arkPath, type: 'submit', decode: 'arkSubmit', render: 'arkCreated' },
    { method: 'GET', path: arkPath + '/:task_id', type: 'query', render: 'arkStatus' },
  ],
  usageProfiles: Object.entries(models).map(([id, profile]) => ({
    models: [id],
    schema: {
      resolution: { enum: profile.resolutions, description: { en: 'Output resolution', zh: '输出视频分辨率' } },
      ...(profile.bySeconds ? { seconds: { type: 'number', unit: 'second' } } : {
        tokens: { type: 'number', unit: 'token' },
        video_input: { enum: ['none', 'video'], description: { en: 'Reference video input', zh: '参考视频输入' } },
      }),
    },
    examples: profile.resolutions.map(resolution => ({
      label: `${resolution} · 5s`,
      facts: profile.bySeconds ? { seconds: 5, resolution } : { tokens: estimateTokens(5, resolution), resolution, video_input: 'none' },
    })),
  })),
};

function text(value) { return typeof value === 'string' ? value.trim() : ''; }
function profileFor(model) {
  if (!Object.prototype.hasOwnProperty.call(models, model)) throw new Error('Unsupported Lingmao model');
  return models[model];
}

function requestOptions(ctx) {
  const profile = profileFor(ctx.model);
  const request = ctx.requestBody || {};
  const fields = { ...(request.metadata || {}), ...request };
  const content = Array.isArray(fields.content) ? fields.content : [];
  const media = Array.isArray(fields.media) ? fields.media : [];
  const contentPrompt = content.filter(item => item?.type === 'text').map(item => text(item.text)).filter(Boolean).join('\n');
  const prompt = contentPrompt || text(fields.prompt);
  if (!prompt) throw new Error('A video prompt is required');
  if (fields.n !== undefined && Number(fields.n) !== 1) throw new Error('Only one output video is supported');
  const resolution = text(fields.resolution ?? fields.size ?? '720p').toLowerCase();
  if (!profile.resolutions.includes(resolution)) throw new Error('Unsupported resolution');
  const duration = Number(fields.seconds ?? fields.duration ?? 5);
  if (!(duration === -1 && !profile.bySeconds) && (!Number.isInteger(duration) || duration < 4 || duration > profile.max)) {
    throw new Error('Unsupported duration');
  }
  const body = { model: profile.upstream, prompt, duration, resolution: profile.bySeconds ? resolution.toUpperCase() : resolution };
  const ratio = text(fields.aspect_ratio ?? fields.ratio);
  if (ratio) body.aspect_ratio = ratio;
  const references = content.filter(item => item && item.type !== 'text');
  const imageURLs = Array.isArray(fields.images) ? fields.images : [];
  const images = imageURLs.map(url => ({ type: 'image', url, role: 'reference_image' }));
  if (references.length && profile.bySeconds) {
    const [frame] = references;
    if (references.length !== 1 || frame.type !== 'image_url' || frame.role !== 'first_frame' || media.length || images.length) {
      throw new Error('Wan accepts only one first frame in Ark content');
    }
    const url = text(frame.image_url?.url);
    if (!url) throw new Error('Wan first frame requires an image URL');
    body.media = [{ type: 'first_frame', url }];
  } else if (references.length) {
    body.content = [...references, { type: 'text', text: prompt }];
  } else if (media.length || images.length) {
    body.media = [...media, ...images];
  }
  const optionalFields = profile.bySeconds
    ? ['negative_prompt', 'prompt_extend', 'watermark']
    : ['generate_audio', 'audio', 'watermark', 'seed', 'camera_fixed', 'return_last_frame', 'web_search', 'tools', 'output_format', 'omni_reference_task_type'];
  for (const field of optionalFields) {
    if (fields[field] !== undefined) body[field] = fields[field];
  }
  const videoInput = references.some(item => item.type === 'video_url') || media.some(item => item?.type === 'video' || item?.type === 'reference_video' || item?.role === 'reference_video');
  return { body, profile, resolution, videoInput };
}

function authorization(ctx) {
  if (text(ctx.baseUrl || upstreamHost).replace(/\/+$/, '') !== upstreamHost) throw new Error('Invalid Lingmao base URL');
  const key = text(ctx.apiKey || ctx.authHeader);
  if (!key) throw new Error('Missing Lingmao API key');
  return /^Bearer\s/i.test(key) ? key : 'Bearer ' + key;
}

export function buildSubmitRequest(ctx) {
  const { body, videoInput } = requestOptions(ctx);
  return {
    url: upstreamHost + upstreamPath, method: 'POST',
    headers: { Authorization: authorization(ctx), 'Content-Type': 'application/json' },
    body, rewriteModel: body.model,
    action: body.media?.length || body.content?.length || videoInput ? 'image_to_video' : 'text_to_video',
  };
}

function safeTaskID(raw) {
  const id = text(raw);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid Lingmao task ID');
  return id;
}

export function parseSubmitResponse(_ctx, response) {
  const body = response.body;
  if (response.statusCode < 200 || response.statusCode >= 300 || body?.error) {
    throw new Error('Lingmao rejected video submission');
  }
  return { taskId: safeTaskID(body?.task_id ?? body?.data?.task_id ?? body?.id) };
}

export function buildQueryRequest(ctx) {
  return {
    url: upstreamHost + upstreamPath + '/' + safeTaskID(ctx.taskId),
    method: 'GET', headers: { Authorization: authorization(ctx) },
  };
}

function resultData(body) { return body?.code === 'success' ? body.data : undefined; }
function positiveInteger(value) { return Number.isSafeInteger(value) && value > 0; }
function videoURL(data) {
  const url = text(data?.result_url);
  return /^https?:\/\/[^/\s]+/i.test(url) ? url : '';
}

export function parseTaskResult(ctx, body) {
  const data = resultData(body);
  if (!data) return { status: 'UNKNOWN', reason: 'Invalid Lingmao task response' };
  if (data.status === 'FAILURE') return { status: 'FAILURE', progress: '100%', reason: text(data.fail_reason).slice(0, 240) || 'Lingmao task failed' };
  if (data.status === 'SUCCESS') {
    const bySeconds = profileFor(ctx.model).bySeconds;
    const url = videoURL(data);
    const validUsage = bySeconds ? positiveInteger(data.duration) : positiveInteger(data.total_tokens);
    if (!url || !validUsage) return { status: 'IN_PROGRESS', progress: '99%' };
    return { status: 'SUCCESS', progress: '100%', url, ...(!bySeconds && { totalTokens: data.total_tokens }) };
  }
  if (['NOT_START', 'SUBMITTED', 'QUEUED'].includes(data.status)) return { status: 'QUEUED' };
  if (data.status === 'IN_PROGRESS') return { status: 'IN_PROGRESS', progress: /^\d{1,2}%$/.test(data.progress) ? data.progress : '50%' };
  return { status: 'UNKNOWN', reason: 'Unrecognized Lingmao task status' };
}

export function extractUsage(ctx) {
  const { body, profile, resolution, videoInput } = requestOptions(ctx);
  if (profile.bySeconds) return { seconds: body.duration, resolution };
  const seconds = body.duration === -1 ? profile.max : body.duration;
  return { tokens: estimateTokens(seconds, resolution), resolution, video_input: videoInput ? 'video' : 'none' };
}

export function extractUsageOnComplete(ctx, result, body) {
  const data = resultData(body);
  if (result.status !== 'SUCCESS' || data?.status !== 'SUCCESS') return null;
  const profile = profileFor(ctx.model);
  const resolution = text(data.resolution).toLowerCase();
  const settlement = profile.bySeconds ? { seconds: data.duration } : { tokens: data.total_tokens };
  if (profile.resolutions.includes(resolution)) settlement.resolution = resolution;
  return settlement;
}

function decode(ctx) {
  const request = ctx.body?.value;
  if (ctx.body?.kind !== 'json' || !request || typeof request !== 'object' || Array.isArray(request)) throw new Error('Expected a JSON video request');
  const model = ctx.model || text(request.model);
  requestOptions({ model, requestBody: request });
  return { kind: 'submit', model, requestBody: request };
}

function arkStatus(_ctx, task) {
  const id = task.task_id;
  if (task.status === 'FAILURE') return { id, status: 'failed', error: { message: text(task.fail_reason) || 'Lingmao task failed' } };
  if (task.status === 'SUCCESS') {
    const data = resultData(task.data);
    if (videoURL(data)) {
      const usage = positiveInteger(data.total_tokens) ? { completion_tokens: data.total_tokens, total_tokens: data.total_tokens } : undefined;
      return { id, status: 'succeeded', content: { video_url: videoURL(data) }, duration: data.duration, resolution: data.resolution, usage };
    }
  }
  return { id, status: task.status === 'IN_PROGRESS' ? 'running' : 'queued' };
}

export const native = { arkSubmit: decode, arkCreated: (_ctx, task) => ({ id: task.task_id }), arkStatus };

export const protocols = {
  openai_video: {
    decodeRequest: decode,
    render(ctx, task) {
      const ark = arkStatus(ctx, task);
      const statuses = { succeeded: 'completed', running: 'in_progress', queued: 'queued', failed: 'failed' };
      return { id: ark.id, object: 'video', status: statuses[ark.status], model: task.properties?.origin_model_name, created_at: task.created_at, url: ark.content?.video_url, error: ark.error };
    },
  },
};

export function listArtifacts(task) {
  if (task.status !== 'SUCCESS' || !videoURL(resultData(task.data))) return [];
  return [{ key: 'video', type: 'video' }];
}

export function buildContentRequest(ctx) {
  const url = videoURL(resultData(ctx.data));
  if (ctx.artifactKey !== 'video' || !url) throw new Error('artifact_not_found');
  return { url, method: ctx.clientRequest.method, credentialless: true };
}
