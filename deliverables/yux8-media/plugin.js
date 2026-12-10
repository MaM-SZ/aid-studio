const seedanceFastModel = "seedance-2.0-anci";
const imagePath = "/yux8-media/images";
const videoPath = "/yux8-media/videos";
const arkVideoPath = "/yux8-media/ark/videos";
const officialVideoPath = "/api/v3/contents/generations/tasks";
const officialVideoModels = {
  "seedance-2.0-guanfang": {
    upstream: "doubao-seedance-2-0-260128", resolutions: ["480p", "720p", "1080p", "4k"],
    maxDuration: 15, imageLimit: 9, videoLimit: 3, audioLimit: 3,
  },
  "seedance-2.5-guanfang": {
    upstream: "doubao-seedance-2-5-260628", resolutions: ["480p", "720p", "1080p"],
    maxDuration: 30, imageLimit: 30, videoLimit: 10, audioLimit: 10,
  },
  "seedance-2.5-flash": {
    upstream: "doubao-seedance-2-5-flash-261115", resolutions: ["480p", "720p"],
    maxDuration: 30, imageLimit: 30, videoLimit: 10, audioLimit: 10,
  },
};
const secondsArkPath = "/api/v3/anmiao/contents/generations/tasks";
const cinematicRatios = ["16:9", "9:16", "1:1", "21:9"];
const mediaVideoRatios = [...cinematicRatios, "4:3", "3:4"];
const secondsVideoModels = {
  "yux8-minimax-h3": {
    upstream: "minimax-h3", transport: "native", resolutions: ["768p", "1080p", "2k", "4k"], uppercaseResolution: true,
    minDuration: 4, maxDuration: 15, ratios: [...mediaVideoRatios, "adaptive"],
    modes: ["shouweizhen", "cankaosheng"], referenceImageLimit: 5, audioLimit: 3,
  },
  "yux8-minimax-h3-max": {
    upstream: "minimax-h3-max", transport: "native", resolutions: ["480p", "768p"], uppercaseResolution: true,
    minDuration: 5, maxDuration: 15, ratios: mediaVideoRatios,
    modes: ["wensheng", "shouweizhen"], followFrameRatio: true,
  },
  "yux8-kling-v4-flash": {
    upstream: "kling-v4-flash", transport: "native", resolutions: ["720p"], minDuration: 3, maxDuration: 20,
    ratios: [...cinematicRatios, "adaptive"], referenceImageLimit: 1,
  },
  "yux8-kling-v4-video": {
    upstream: "kling-v4-video", transport: "native", resolutions: ["720p", "1080p"], minDuration: 3, maxDuration: 30,
    ratios: cinematicRatios, referenceImageLimit: 10,
  },
  "yux8-magi-2": {
    upstream: "magi-2", transport: "native", resolutions: ["1080p"], minDuration: 4, maxDuration: 30,
    ratios: mediaVideoRatios, modes: ["shouweizhen", "cankaosheng"], referenceImageLimit: 10,
    audioLimit: 5, audioOnly: true, generateAudio: true,
  },
  "seedance-2.0-guanfang-anmiao": { ...officialVideoModels["seedance-2.0-guanfang"], transport: "ark" },
  "seedance-2.5-guanfang-anmiao": { ...officialVideoModels["seedance-2.5-guanfang"], transport: "ark" },
  "seedance-2.0-anmiao-quannengcankao": {
    ...officialVideoModels["seedance-2.0-guanfang"], transport: "media", version: "Mini", resolutions: ["480p", "720p"],
  },
  "seedance-2.5-anmiao-quannengcankao": { ...officialVideoModels["seedance-2.5-guanfang"], transport: "media" },
};
const videoPixels = { "480p": 854 * 480, "720p": 1280 * 720, "1080p": 1920 * 1080, "4k": 3840 * 2160 };

function estimateVideoTokens(duration, resolution) {
  return Math.ceil(duration * videoPixels[resolution] * 24 / 1024);
}

function tokenUsageProfile(model, settings) {
  const examples = settings.resolutions.map(resolution => ({
    label: `${resolution} · 5s`,
    facts: { tokens: estimateVideoTokens(5, resolution), resolution, video_input: "none" },
  }));
  examples.push({
    label: "720p · 5s + 4s reference video",
    facts: { tokens: estimateVideoTokens(9, "720p"), resolution: "720p", video_input: "video" },
  });
  return {
    models: [model],
    schema: {
      tokens: { type: "number", unit: "token", description: { en: "Video token unit price", zh: "视频 Token 单价" } },
      resolution: { enum: settings.resolutions, description: { en: "Output video resolution", zh: "输出视频分辨率" } },
      video_input: { enum: ["none", "video"], description: { en: "Reference video input", zh: "参考视频输入" } },
    },
    examples,
  };
}

function secondsUsageProfile(model, settings) {
  return {
    models: [model],
    schema: {
      seconds: { type: "number", unit: "second", description: { en: "Video generation unit price", zh: "视频生成每秒单价" } },
      resolution: { enum: settings.resolutions, description: { en: "Output video resolution", zh: "输出视频分辨率" } },
    },
    examples: settings.resolutions.map(resolution => ({ label: `${resolution} · 5s`, facts: { seconds: 5, resolution } })),
  };
}

const standardRatios = ["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3", "21:9"];
const extendedRatios = standardRatios.concat("4:5", "5:4");
const bananaRatios = extendedRatios.concat("1:4", "4:1", "1:8", "8:1");
const modelSettings = {
  "banana-2.1": { family: "banana", ratios: bananaRatios, tiers: ["1K", "2K", "4K"], refs: 14 },
  "banana-2": { family: "banana", ratios: bananaRatios, tiers: ["0.5K", "1K", "2K", "4K"], refs: 14 },
  "banana-pro": { family: "banana", ratios: extendedRatios, tiers: ["1K", "2K", "4K"], refs: 14 },
  "doubao-seedream-5-5-261028": { family: "seedream", ratios: standardRatios, tiers: ["1K", "1.5K", "2K"], refs: 10 },
  "doubao-seedream-5-0-pro-260628": { family: "seedream", ratios: standardRatios, tiers: ["1K", "2K"], refs: 10 },
  "kling-image-v4": { family: "kling", ratios: standardRatios.concat("auto"), tiers: ["2K", "4K", "8K"], refs: 10 },
  "mj_imagine": { family: "midjourney", ratios: extendedRatios, refs: 4 },
  "wan2.6-image": { family: "wan", ratios: standardRatios, refs: 4 },
  "wan2.7-image": { family: "wan", ratios: standardRatios.filter(ratio => ratio !== "21:9"), refs: 4 },
};
const maxReferenceBytes = 10 * 1024 * 1024;

const imageCountSchema = { type: "number", unit: "count", unitLabel: { en: "images", zh: "张" } };
const referenceImageCountSchema = {
  type: "number", unit: "count", unitLabel: { en: "images", zh: "张" },
  description: { en: "Reference image unit price", zh: "参考图单价" },
};
const wan27Qualities = ["standard", "pro"];

function usesReferencePricing(settings) {
  return settings.family === "seedream" || settings.family === "kling";
}

function imageUsageProfiles() {
  const profiles = [];
  for (const [model, settings] of Object.entries(modelSettings)) {
    if (!settings.tiers) continue;
    const schema = {
      image_count: imageCountSchema,
      resolution: { enum: settings.tiers, description: { en: "Output image resolution", zh: "输出图片分辨率" } },
    };
    if (usesReferencePricing(settings)) schema.input_image_count = referenceImageCountSchema;
    const examples = settings.tiers.map(resolution => ({
      label: resolution,
      facts: usesReferencePricing(settings)
        ? { image_count: 1, resolution, input_image_count: 0 }
        : { image_count: 1, resolution },
    }));
    profiles.push({ models: [model], schema, examples });
  }
  profiles.push({
    models: ["wan2.7-image"],
    schema: {
      image_count: imageCountSchema,
      quality: { enum: wan27Qualities, description: { en: "Output image quality", zh: "输出图片画质" } },
    },
    examples: wan27Qualities.map(quality => ({ label: quality, facts: { image_count: 1, quality } })),
  });
  return profiles;
}

export const meta = {
  apiVersion: 1,
  key: "yux8-media",
  name: "Yux8 Media",
  description: { en: "Asynchronous Yux8 image and video generation", zh: "yux8 异步生图和视频生成" },
  author: { name: "DreamBuilder" },
  version: "1.4.1",
  baseUrl: "https://api.lk888.ai",
  auth: "api_key",
  fetchMode: "per_task",
  models: [
    "banana-2.1", "banana-2", "banana-pro", "mj_imagine",
    "doubao-seedream-5-5-261028", "doubao-seedream-5-0-pro-260628",
    "kling-image-v4", "wan2.6-image", "wan2.7-image", seedanceFastModel,
    ...Object.keys(officialVideoModels),
    ...Object.keys(secondsVideoModels),
  ],
  routes: [
    { method: "POST", path: imagePath, type: "submit", decode: "decodeImage", render: "imageCreated" },
    { method: "GET", path: imagePath + "/:task_id", type: "query", render: "imageStatus" },
    { method: "POST", path: videoPath, type: "submit", decode: "decodeVideo", render: "videoCreated" },
    { method: "GET", path: videoPath + "/:task_id", type: "query", render: "videoStatus" },
    { method: "POST", path: arkVideoPath, type: "submit", decode: "decodeArkVideo", render: "arkVideoCreated" },
    { method: "GET", path: arkVideoPath + "/:task_id", type: "query", render: "arkVideoStatus" },
  ],
  usageSchema: {
    image_count: imageCountSchema,
  },
  usageProfiles: [
    ...imageUsageProfiles(),
    {
      models: [seedanceFastModel],
      schema: { video_count: { type: "number", unit: "count", unitLabel: { en: "videos", zh: "条" } } },
    },
    ...Object.entries(officialVideoModels).map(([model, settings]) => tokenUsageProfile(model, settings)),
    ...Object.entries(secondsVideoModels).map(([model, settings]) => secondsUsageProfile(model, settings)),
  ],
};

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isHttpUrl(value) {
  return /^https?:\/\/[^\s/?#]+(?:[/?#][^\s]*)?$/i.test(value);
}

function isImageModel(model) {
  return Object.prototype.hasOwnProperty.call(modelSettings, model);
}

function officialVideoSettings(model) {
  return Object.prototype.hasOwnProperty.call(officialVideoModels, model) ? officialVideoModels[model] : undefined;
}

function secondsVideoSettings(model) {
  return Object.prototype.hasOwnProperty.call(secondsVideoModels, model) ? secondsVideoModels[model] : undefined;
}

function isPerVideoTask(ctx) {
  return (ctx.upstreamModel || ctx.model) === seedanceFastModel;
}

function isVideoTask(ctx) {
  const model = ctx.upstreamModel || ctx.model;
  return isPerVideoTask(ctx) || !!officialVideoSettings(model) || !!secondsVideoSettings(model);
}

function requireMediaRoute(model, path) {
  const name = model.toLowerCase();
  if (path === imagePath && isVideoTask({ model: name })) throw new Error("Model requires the video route");
  if (path === videoPath && isImageModel(name)) throw new Error("Model requires the image route");
}

function decodeImage(ctx) {
  const body = ctx.body;
  let request;
  if (body?.kind === "json" && isObject(body.value)) {
    request = body.value;
  } else if (body?.kind === "multipart") {
    const fields = body.fields;
    const images = (body.files || []).map(file => {
      if (!["image", "image[]"].includes(file.field) || !text(file.ref) || file.size > maxReferenceBytes) {
        throw new Error("Invalid image attachment");
      }
      return { __fileRef: file.ref, encoding: "dataUrl", maxBytes: maxReferenceBytes };
    });
    request = { model: fields.model?.[0], prompt: fields.prompt?.[0], size: fields.size?.[0] };
    if (images.length) request.images = images;
  } else {
    throw new Error("Expected a JSON object or multipart image request");
  }
  if (!text(request.model) || !text(request.prompt)) throw new Error("model and prompt are required");
  const model = text(request.model);
  requireMediaRoute(model, imagePath);
  return { kind: "submit", model, requestBody: request };
}

function videoParams(request) {
  if (!text(request?.prompt)) throw new Error("prompt is required");
  if (request.version !== undefined && request.version !== "快速") {
    throw new Error("Only the fast tier is supported");
  }
  if (request.resolution !== undefined && request.resolution !== "720p") {
    throw new Error("resolution must be 720p");
  }
  if ((request.mode !== undefined && request.mode !== "cankaosheng") ||
      (request.n !== undefined && request.n !== 1) ||
      request.referenceVideos?.length || request.referenceAudios?.length) {
    throw new Error("Seedance fast accepts one video task with text and optional reference images");
  }
  const rawDuration = request.duration ?? 5;
  if (!/^(?:[5-9]|1[0-5])$/.test(String(rawDuration))) {
    throw new Error("duration must be an integer from 5 to 15 seconds");
  }
  const ratio = request.ratio ?? request.aspect_ratio ?? "16:9";
  if (!["16:9", "9:16", "1:1", "4:3", "3:4"].includes(ratio)) {
    throw new Error("Unsupported aspect ratio");
  }
  const params = {
    mode: "cankaosheng",
    version: "快速",
    duration: String(rawDuration),
    resolution: "720p",
    aspect_ratio: ratio,
  };
  const images = request.referenceImages ?? request.images ?? [];
  if (!Array.isArray(images) || images.length > 9 || images.some(image => !isHttpUrl(text(image)))) {
    throw new Error("Expected at most nine HTTP reference image URLs");
  }
  if (images.length) params.images = images.map(text);
  return params;
}

function decodeVideo(ctx) {
  const request = ctx.body?.value;
  if (ctx.body?.kind !== "json" || !isObject(request)) throw new Error("Expected a JSON video request");
  const model = text(request.model);
  if (!model) throw new Error("model is required");
  const upstreamModel = ctx.upstreamModel || model;
  requireMediaRoute(upstreamModel, videoPath);
  const settings = officialVideoSettings(upstreamModel);
  const secondsSettings = secondsVideoSettings(upstreamModel);
  if (settings) officialVideoRequest(request, settings);
  else if (secondsSettings) secondsVideoRequest(upstreamModel, request, secondsSettings);
  else if (upstreamModel === seedanceFastModel) videoParams(request);
  else if (!text(request.prompt)) throw new Error("prompt is required");
  return { kind: "submit", model, requestBody: request };
}

function decodeArkVideo(ctx) {
  const request = ctx.body?.value;
  if (ctx.body?.kind !== "json" || !isObject(request)) throw new Error("Expected a JSON video request");
  const model = text(request.model);
  const settings = officialVideoSettings(ctx.upstreamModel || model);
  if (!settings) throw new Error("Ark route only supports Token-priced models");
  if (!Array.isArray(request.content)) throw new Error("Ark content must be an array");
  officialVideoRequest(request, settings);
  return { kind: "submit", model, requestBody: request };
}

function videoReferences(values, limit, kind) {
  if (!Array.isArray(values) || values.length > limit || values.some(value => !isHttpUrl(text(value)))) {
    throw new Error(`Expected at most ${limit} HTTP ${kind} reference URLs`);
  }
  return values.map(text);
}

function officialVideoRequest(request, settings) {
  if (!isObject(request)) throw new Error("Expected a JSON video request");
  if (request.n !== undefined && request.n !== 1) throw new Error("Expected one output video");
  const resolution = text(request.resolution ?? "720p").toLowerCase();
  if (!settings.resolutions.includes(resolution)) throw new Error("Unsupported video resolution");
  const ratio = request.ratio ?? request.aspect_ratio ?? "adaptive";
  if (!["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16", "21:9"].includes(ratio)) {
    throw new Error("Unsupported aspect ratio");
  }
  const rawDuration = String(request.duration ?? 5);
  const duration = Number(rawDuration);
  if (!/^(?:-1|\d{1,2})$/.test(rawDuration) || (duration !== -1 && (duration < 4 || duration > settings.maxDuration))) {
    throw new Error(`duration must be -1 or an integer from 4 to ${settings.maxDuration} seconds`);
  }
  if (Array.isArray(request.content)) {
    return { model: settings.upstream, content: arkVideoContent(request.content, settings), duration, resolution, ratio };
  }
  const prompt = text(request.prompt);
  if (!prompt) throw new Error("prompt is required");
  const images = videoReferences(request.referenceImages ?? request.images ?? [], settings.imageLimit, "image");
  const videos = videoReferences(request.referenceVideos ?? [], settings.videoLimit, "video");
  const audios = videoReferences(request.referenceAudios ?? [], settings.audioLimit, "audio");
  if (settings.maxDuration === 15 && audios.length && !images.length && !videos.length) {
    throw new Error("Reference audio requires an image or video for Seedance 2.0");
  }
  const content = [{ type: "text", text: prompt }];
  for (const [kind, urls] of [["image", images], ["video", videos], ["audio", audios]]) {
    const type = `${kind}_url`;
    for (const url of urls) content.push({ type, role: `reference_${kind}`, [type]: { url } });
  }
  return { model: settings.upstream, content, duration, resolution, ratio };
}

function arkVideoContent(content, settings) {
  const limits = { image_url: settings.imageLimit, video_url: settings.videoLimit, audio_url: settings.audioLimit };
  const roles = {
    image_url: ["first_frame", "last_frame", "reference_image"],
    video_url: ["reference_video"],
    audio_url: ["reference_audio"],
  };
  const counts = { text: 0, image_url: 0, video_url: 0, audio_url: 0 };
  if (!content.length || content.length > 1 + settings.imageLimit + settings.videoLimit + settings.audioLimit) {
    throw new Error("Invalid Ark content count");
  }
  const normalized = content.map(item => {
    const type = item?.type;
    if (type === "text") {
      const prompt = text(item.text);
      if (!prompt || ++counts.text > 1) throw new Error("Expected at most one nonempty Ark text item");
      return { type, text: prompt };
    }
    if (!Object.prototype.hasOwnProperty.call(limits, type)) throw new Error("Unsupported Ark content type");
    const url = text(item[type]?.url);
    const role = item.role ?? (type === "image_url" ? "first_frame" : roles[type][0]);
    if (!roles[type].includes(role) || !isHttpUrl(url) || ++counts[type] > limits[type]) {
      throw new Error("Invalid Ark media reference");
    }
    return { type, role, [type]: { url } };
  });
  if (settings.maxDuration === 15 && counts.audio_url && !counts.image_url && !counts.video_url) {
    throw new Error("Reference audio requires an image or video for Seedance 2.0");
  }
  return normalized;
}

function nativeVideoRequest(request, settings) {
  if (!isObject(request)) throw new Error("Expected a JSON video request");
  if (request.params !== undefined || request.content !== undefined) {
    throw new Error("Use top-level video parameters");
  }
  if (request.n !== undefined && request.n !== 1) throw new Error("Expected one output video");
  const prompt = text(request.prompt);
  if (!prompt) throw new Error("prompt is required");

  const resolution = text(request.resolution ?? settings.resolutions[0]).toLowerCase();
  if (!settings.resolutions.includes(resolution)) throw new Error("Unsupported video resolution");
  const ratio = request.ratio ?? request.aspect_ratio ?? "16:9";
  const rawDuration = String(request.duration ?? 5);
  const duration = Number(rawDuration);
  if (!/^\d{1,2}$/.test(rawDuration) || duration < settings.minDuration || duration > settings.maxDuration) {
    throw new Error(`duration must be an integer from ${settings.minDuration} to ${settings.maxDuration} seconds`);
  }
  if (request.referenceVideos !== undefined || request.video_url !== undefined || request.videos !== undefined) {
    const videoInputs = [request.referenceVideos, request.video_url, request.videos];
    if (videoInputs.some(value => value !== undefined && (!Array.isArray(value) || value.length))) {
      throw new Error("Reference video pricing is unavailable on this seconds route");
    }
  }

  const imageInputs = request.referenceImages ?? request.images ?? request.image_url ?? [];
  const audios = videoReferences(request.referenceAudios ?? request.audio_url ?? [], settings.audioLimit ?? 0, "audio");
  const defaultMode = settings.modes?.includes("wensheng") && imageInputs?.length ? "shouweizhen" : settings.modes?.[0];
  const mode = request.mode ?? defaultMode;
  if (mode !== undefined && !settings.modes?.includes(mode)) throw new Error("Unsupported video mode");
  if (mode === "wensheng" && (imageInputs?.length || audios.length)) throw new Error("Text mode does not allow references");
  const images = videoReferences(imageInputs, mode === "shouweizhen" ? 2 : settings.referenceImageLimit ?? 0, "image");
  if (request.lastFrameImageUrl !== undefined) {
    if (mode !== "shouweizhen" || images.length !== 1) throw new Error("A last frame requires exactly one first frame");
    images.push(...videoReferences([request.lastFrameImageUrl], 1, "last-frame image"));
  }
  if (audios.length && (mode !== "cankaosheng" || (!settings.audioOnly && !images.length))) {
    throw new Error("Reference audio requires reference mode and supported accompanying inputs");
  }

  const followFrameRatio = settings.followFrameRatio && ratio === "adaptive" && images.length && mode === "shouweizhen";
  if (!followFrameRatio && !settings.ratios.includes(ratio)) throw new Error("Unsupported aspect ratio");
  const params = {
    duration: String(duration),
    resolution: settings.uppercaseResolution ? resolution.toUpperCase() : resolution,
    ...(followFrameRatio ? {} : { aspect_ratio: ratio }),
  };
  if (mode) params.mode = mode;
  if (images.length) params[mode === "shouweizhen" ? "images" : "image_url"] = images;
  if (audios.length) params.audio_url = audios;
  if (settings.generateAudio && request.generate_audio !== undefined) {
    if (typeof request.generate_audio !== "boolean") throw new Error("generate_audio must be a boolean");
    params.generate_audio = request.generate_audio;
  }
  return { body: { model: settings.upstream, prompt, params }, duration, resolution };
}

function secondsVideoRequest(model, request, settings) {
  if (settings.transport === "native") return nativeVideoRequest(request, settings);
  const video = officialVideoRequest({ ...request, ratio: request?.ratio ?? request?.aspect_ratio ?? "16:9" }, settings);
  if (video.duration === -1) throw new Error("Seconds pricing requires a fixed duration");
  if (video.content.some(item => item.type === "video_url")) {
    throw new Error("Reference video pricing is unavailable on this seconds route");
  }
  if (settings.transport === "ark") return { body: video, duration: video.duration, resolution: video.resolution };

  const images = video.content.filter(item => item.type === "image_url").map(item => item.image_url.url);
  const audios = video.content.filter(item => item.type === "audio_url").map(item => item.audio_url.url);
  if (!images.length && (settings.version || !audios.length)) throw new Error("This reference video model requires reference media");
  const body = {
    model,
    prompt: video.content.find(item => item.type === "text")?.text || "",
    params: {
      aspect_ratio: video.ratio,
      resolution: video.resolution,
      duration: String(video.duration),
      image_url: images,
      video_url: [],
      audio_url: audios,
      ...(settings.version ? { version: settings.version } : {}),
    },
  };
  return { body, duration: video.duration, resolution: video.resolution };
}

function resolveImageShape(settings, request, params) {
  const size = text(request.size);
  const dimensions = /^(\d{1,5})[x×*](\d{1,5})$/i.exec(size);
  const width = dimensions ? Number(dimensions[1]) : 0;
  const height = dimensions ? Number(dimensions[2]) : 0;
  if (dimensions && (!width || !height)) throw new Error("Invalid image dimensions");
  if (size && size !== "auto" && !dimensions && !/^\d+(?:\.\d+)?(?:K|:\d+)$/i.test(size)) {
    throw new Error("Invalid image size");
  }
  let ratio = text(params.aspectRatio ?? params.aspect_ratio ?? request.aspectRatio ?? request.aspect_ratio);
  if (!ratio && /^\d+:\d+$/.test(size)) ratio = size;
  if (!ratio && settings.family === "wan" && /^\d+:\d+$/.test(text(params.size))) ratio = text(params.size);
  if (!ratio && dimensions) {
    const value = width / height;
    ratio = settings.ratios.find(candidate => {
      const [w, h] = candidate.split(":").map(Number);
      return Math.abs(value / (w / h) - 1) <= 0.035;
    });
    if (!ratio) throw new Error("Unsupported aspect ratio for image dimensions");
  }
  ratio ||= "1:1";
  if (!settings.ratios.includes(ratio)) throw new Error("Unsupported aspect ratio");

  if (!settings.tiers) return { ratio };
  const nativeTier = params.imageSize ?? params.resolution ?? params.size;
  let tier = text(nativeTier ?? request.resolution ?? request.imageSize);
  if (!tier && /K$/i.test(size)) tier = size;
  if (!tier && dimensions) {
    const equivalentSide = Math.sqrt(width * height);
    if (equivalentSide < 750) tier = "0.5K";
    else if (equivalentSide < 1280) tier = "1K";
    else if (equivalentSide < 1792 && settings.tiers.includes("1.5K")) tier = "1.5K";
    else if (equivalentSide < 2816) tier = "2K";
    else if (equivalentSide < 5600) tier = "4K";
    else tier = "8K";
  }
  tier = tier.toUpperCase() || settings.tiers[0];
  if (!settings.tiers.includes(tier)) throw new Error("Unsupported resolution");
  return { ratio, tier };
}

function references(request, params, limit) {
  const input = params.images ?? request.images;
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > limit) throw new Error("Invalid number of reference images");
  return input.map(image => {
    // Opaque refs are resolved by the host against files in this same request.
    if (isObject(image) && text(image.__fileRef)) {
      return { __fileRef: image.__fileRef, encoding: "dataUrl", maxBytes: maxReferenceBytes };
    }
    const url = text(typeof image === "string" ? image : image?.image_url);
    if (!isHttpUrl(url) && !/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(url)) {
      throw new Error("Invalid reference image URL");
    }
    return url;
  });
}

function modelParams(model, request) {
  if (!isImageModel(model)) throw new Error("Unsupported yux8 image model");
  const settings = modelSettings[model];
  const input = isObject(request.params) ? request.params : {};
  if (Number(input.n ?? request.n ?? 1) !== 1) throw new Error("Only n=1 is supported");
  const { ratio, tier } = resolveImageShape(settings, request, input);
  let params;
  switch (settings.family) {
    case "banana": {
      params = { aspectRatio: ratio, imageSize: tier, n: 1 };
      if (model !== "banana-pro" && ["minimal", "high"].includes(input.thinkingLevel)) {
        params.thinkingLevel = input.thinkingLevel;
      }
      break;
    }
    case "seedream": {
      params = { size: tier, aspect_ratio: ratio };
      const format = input.output_format ?? request.output_format;
      if (["jpeg", "png"].includes(format)) params.output_format = format;
      break;
    }
    case "kling":
      params = { resolution: tier, aspect_ratio: ratio, result_type: "single", n: 1 };
      break;
    case "midjourney": {
      const botType = input.botType ?? "MID_JOURNEY";
      if (!["MID_JOURNEY", "NIJI_JOURNEY"].includes(botType)) throw new Error("Unsupported Midjourney botType");
      params = { aspectRatio: ratio, botType, n: 1 };
      break;
    }
    case "wan":
      params = { size: ratio, n: 1 };
      if (model === "wan2.7-image") {
        const quality = input.quality ?? "standard";
        if (!wan27Qualities.includes(quality)) throw new Error("Unsupported Wan quality");
        params.quality = quality;
      } else if (typeof input.prompt_extend === "boolean") {
        params.prompt_extend = input.prompt_extend;
      }
      break;
  }
  const images = references(request, input, settings.refs);
  if (images.length) params.images = images;
  return params;
}

function bearerAuthorization(ctx) {
  const authorization = text(ctx.authHeader) || text(ctx.apiKey);
  if (!authorization) throw new Error("yux8 channel API key is required");
  return /^Bearer\s+/i.test(authorization) ? authorization : "Bearer " + authorization;
}

export function buildSubmitRequest(ctx) {
  const model = ctx.upstreamModel || ctx.model;
  const request = ctx.requestBody;
  const path = text(ctx.path).replace(/\/+$/, "");
  requireMediaRoute(text(model), path);
  const settings = officialVideoSettings(model);
  if (path === arkVideoPath && !settings) throw new Error("Ark route only supports Token-priced models");
  const secondsSettings = secondsVideoSettings(model);
  const prompt = text(request?.prompt);
  if (!settings && !secondsSettings && !prompt) throw new Error("prompt is required");
  let body;
  let upstreamPath = "/v1/media/generate";
  if (settings) {
    body = officialVideoRequest(request, settings);
    upstreamPath = officialVideoPath;
  } else if (secondsSettings) {
    body = secondsVideoRequest(model, request, secondsSettings).body;
    if (secondsSettings.transport === "ark") upstreamPath = secondsArkPath;
  } else {
    body = { model, prompt, params: isPerVideoTask(ctx) ? videoParams(request) : modelParams(model, request) };
  }
  const headers = { Authorization: bearerAuthorization(ctx), "Content-Type": "application/json" };
  return {
    url: ctx.baseUrl.replace(/\/+$/, "") + upstreamPath,
    method: "POST",
    headers,
    body,
  };
}

export function parseSubmitResponse(ctx, response) {
  const body = response.body;
  const model = ctx.upstreamModel || ctx.model;
  const official = officialVideoSettings(model) || secondsVideoSettings(model)?.transport === "ark";
  if (response.statusCode < 200 || response.statusCode >= 300 ||
      (official ? (!body || body.error) : Number(body?.code) !== 200)) {
    throw new Error("yux8 rejected task submission");
  }
  const raw = official ? body.id : body.data?.task_id;
  const taskId = Number.isSafeInteger(raw) && raw > 0 ? String(raw) : text(raw);
  if ((official && !/^[A-Za-z0-9_-]{1,128}$/.test(taskId)) ||
      (!official && isVideoTask(ctx) && !/^\d{1,32}$/.test(taskId))) {
    throw new Error("yux8 response has no valid video task ID");
  }
  if (!taskId || taskId.length > 128) throw new Error("yux8 response has no valid task ID");
  return { taskId };
}

export function buildQueryRequest(ctx) {
  const model = ctx.upstreamModel || ctx.model;
  let queryPath = "/v1/media/status?task_id=";
  if (officialVideoSettings(model)) queryPath = officialVideoPath + "/";
  else if (secondsVideoSettings(model)?.transport === "ark") queryPath = secondsArkPath + "/";
  return {
    url: ctx.baseUrl.replace(/\/+$/, "") + queryPath + encodeURIComponent(ctx.taskId),
    method: "GET",
    headers: { Authorization: bearerAuthorization(ctx) },
  };
}

function progressNumber(raw) {
  const match = /^(\d{1,3})%?$/.exec(String(raw ?? ""));
  return match ? Math.min(100, Number(match[1])) : undefined;
}

function billableVideoTokens(body) {
  const tokens = body?.usage?.completion_tokens;
  return Number.isSafeInteger(tokens) && tokens > 0 && tokens <= 2147483647 ? tokens : undefined;
}

function parseOfficialVideoTask(body, requiresTokens = true) {
  if (body?.status === "queued") return { status: "QUEUED" };
  if (body?.status === "running") return { status: "IN_PROGRESS" };
  if (["failed", "expired", "cancelled", "canceled"].includes(body?.status)) {
    return { status: "FAILURE", progress: "100%", reason: text(body.error?.message).slice(0, 240) || "yux8 task failed" };
  }
  if (body?.status === "succeeded") {
    const url = text(body.content?.video_url);
    if (!isHttpUrl(url)) return { status: "UNKNOWN", reason: "yux8 has not returned a video URL" };
    if (requiresTokens && billableVideoTokens(body) === undefined) {
      return { status: "UNKNOWN", reason: "yux8 has not returned billable video tokens" };
    }
    return { status: "SUCCESS", progress: "100%", url };
  }
  return { status: "UNKNOWN", reason: "Unrecognized yux8 task state" };
}

export function parseTaskResult(ctx, body, response) {
  if (response.status < 200 || response.status >= 300) {
    return { status: "UNKNOWN", reason: "yux8 task query failed" };
  }
  const model = ctx.upstreamModel || ctx.model;
  if (officialVideoSettings(model)) return parseOfficialVideoTask(body);
  if (secondsVideoSettings(model)?.transport === "ark") return parseOfficialVideoTask(body, false);
  if (body?.is_final === true && body.state === "success") {
    const url = text(body.result_url);
    if (!isHttpUrl(url)) {
      const reason = isVideoTask(ctx) ? "yux8 has not returned a video URL" : "yux8 has not returned an image URL";
      return { status: "UNKNOWN", reason };
    }
    return { status: "SUCCESS", progress: "100%", url };
  }
  if (body?.is_final === true && body.state === "failed") {
    return { status: "FAILURE", progress: "100%", reason: text(body.error).slice(0, 240) || "yux8 task failed" };
  }
  if (body?.is_final === false && (body.state === "pending" || body.state === "running")) {
    const progress = progressNumber(body.progress);
    const status = body.state === "pending" ? "QUEUED" : "IN_PROGRESS";
    return progress === undefined ? { status } : { status, progress: `${progress}%` };
  }
  return { status: "UNKNOWN", reason: "Unrecognized yux8 task state" };
}

export function extractUsage(ctx = {}) {
  const model = ctx.upstreamModel || ctx.model;
  const secondsSettings = secondsVideoSettings(model);
  if (secondsSettings) {
    if (ctx.usagePurpose === "billing_ratios") throw new Error("This model requires per-second pricing");
    const request = secondsVideoRequest(model, ctx.requestBody, secondsSettings);
    return { seconds: request.duration, resolution: request.resolution };
  }
  const settings = officialVideoSettings(model);
  if (settings) {
    if (ctx.usagePurpose === "billing_ratios") throw new Error("This model requires Token pricing");
    const request = officialVideoRequest(ctx.requestBody, settings);
    const seconds = request.duration === -1 ? settings.maxDuration : request.duration;
    return {
      // The request provides reference URLs rather than trusted input durations.
      // Reserve the output estimate and settle on the provider's billable total.
      tokens: estimateVideoTokens(seconds, request.resolution),
      resolution: request.resolution,
      video_input: request.content.some(item => item.type === "video_url") ? "video" : "none",
    };
  }
  if (isImageModel(model)) {
    const imageSettings = modelSettings[model];
    const params = modelParams(model, ctx.requestBody ?? {});
    const usage = { image_count: 1 };
    if (imageSettings.tiers) usage.resolution = params.imageSize ?? params.resolution ?? params.size;
    if (usesReferencePricing(imageSettings)) usage.input_image_count = params.images?.length ?? 0;
    if (model === "wan2.7-image") usage.quality = params.quality;
    return usage;
  }
  return isPerVideoTask(ctx) ? { video_count: 1 } : { image_count: 1 };
}

export function extractUsageOnComplete(ctx, result, body) {
  if (result.status !== "SUCCESS" || !isHttpUrl(text(result.url))) return null;
  const model = ctx.upstreamModel || ctx.model;
  // Fixed image usage is frozen at submission, as is the duration on per-second video routes.
  if (isImageModel(model) || secondsVideoSettings(model)) return null;
  const settings = officialVideoSettings(model);
  if (!settings) return extractUsage(ctx);
  const tokens = billableVideoTokens(body);
  if (body?.status !== "succeeded" || tokens === undefined) return null;
  const resolution = text(body.resolution).toLowerCase();
  return settings.resolutions.includes(resolution) ? { tokens, resolution } : { tokens };
}

function renderCreated(_ctx, task) {
  return { task_id: task.task_id, status: "queued" };
}

function renderStatus(task, url) {
  const task_id = task.task_id;
  if (task.status === "FAILURE") {
    return { task_id, status: "failed", progress: 100, error: { message: text(task.fail_reason) || "yux8 task failed" } };
  }
  if (task.status === "SUCCESS" && isHttpUrl(url)) {
    return { task_id, status: "completed", progress: 100, url };
  }
  const status = ["NOT_START", "SUBMITTED", "QUEUED"].includes(task.status) ? "queued" : "in_progress";
  return { task_id, status, progress: Math.min(99, progressNumber(task.progress) ?? 0) };
}

function renderArkVideoStatus(_ctx, task) {
  const id = task.task_id;
  const body = task.data;
  if (task.status === "FAILURE") {
    return { id, status: "failed", error: { message: text(task.fail_reason) || "yux8 task failed" } };
  }
  if (task.status === "SUCCESS") {
    const url = text(body?.content?.video_url);
    const tokens = billableVideoTokens(body);
    if (isHttpUrl(url) && tokens !== undefined) {
      const total = body.usage.total_tokens;
      const validTotal = Number.isSafeInteger(total) && total >= tokens && total <= 2147483647;
      const duration = Number.isSafeInteger(body.duration) && body.duration > 0 ? body.duration : undefined;
      return {
        id, status: "succeeded", ...(duration === undefined ? {} : { duration }),
        content: { video_url: url },
        usage: { completion_tokens: tokens, ...(validTotal ? { total_tokens: total } : {}) },
      };
    }
  }
  return { id, status: ["NOT_START", "SUBMITTED", "QUEUED"].includes(task.status) ? "queued" : "running" };
}

export const native = {
  decodeArkVideo,
  arkVideoCreated: (_ctx, task) => ({ id: task.task_id }),
  arkVideoStatus: renderArkVideoStatus,
  decodeImage,
  decodeVideo,
  imageCreated: renderCreated,
  videoCreated: renderCreated,
  imageStatus: (_ctx, task) => renderStatus(task, text(task.data?.result_url)),
  videoStatus: (_ctx, task) => renderStatus(task, text(task.data?.result_url) || text(task.data?.content?.video_url)),
};
