package com.aid.media.provider.impl;

import cn.hutool.http.HttpRequest;
import cn.hutool.http.HttpResponse;
import com.aid.common.aid.oss.core.OssTemplate;
import com.aid.common.error.ErrorNormalizer;
import com.aid.common.error.TaskErrorSnapshot;
import com.aid.common.utils.ProviderEndpointUtils;
import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.provider.ProviderMediaAddress;
import com.aid.media.dto.MediaVideoGenerateRequest;
import com.aid.media.dto.ReferenceAudioInput;
import com.aid.media.dto.ReferenceVideoInput;
import com.aid.media.provider.ProviderResponseHelper;
import com.aid.media.provider.ProviderSubmissionFailures;
import com.aid.media.provider.ProviderSubmitResult;
import com.aid.media.provider.ProviderTaskResult;
import com.aid.media.provider.ReferencePromptSanitizer;
import com.aid.media.provider.SubmitTimeoutResolver;
import com.aid.media.provider.VideoProviderClient;
import com.alibaba.fastjson2.JSON;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;

@Component
@RequiredArgsConstructor
@Slf4j
public class SandNativeVideoProviderClient implements VideoProviderClient {
    public static final String PROTOCOL = "sand-native-video";
    private static final String PROCESSING = "PROCESSING";
    private static final Set<String> FRAME_OPTIONS = Set.of("lastFrameImageUrl", "endImageUrl", "end_image_url");

    private final OssTemplate storage;

    @Override
    public String protocol() {
        return PROTOCOL;
    }

    @Override
    public boolean supportsReferenceAudioInput() {
        return true;
    }

    @Override
    public boolean requiresVerifiedMetadataForQuote() {
        return true;
    }

    @Override
    public Integer fallbackMaxReferenceImages(AiModelConfigVo model) {
        return 10;
    }

    @Override
    public Integer fallbackMaxReferenceVideos(AiModelConfigVo model) {
        return 5;
    }

    @Override
    public void normalizeRequest(AiModelConfigVo model, MediaVideoGenerateRequest request) {
        if (request.getDurationSeconds() == null) {
            request.setDurationSeconds(model.getDefaultDurationSeconds());
        }
        if (blank(request.getAspectRatio())) {
            request.setAspectRatio(model.getDefaultAspectRatio());
        }
    }

    @Override
    public void validateRequest(AiModelConfigVo model, MediaVideoGenerateRequest request) {
        validateRequest(model, request, false);
    }

    @Override
    public void validateRequest(AiModelConfigVo model, MediaVideoGenerateRequest request, boolean planned) {
        // Canvas references are authorized storage locators until the shared submission step signs them.
        validate(model, request, planned, storage::isManagedResourceUrl);
    }

    private static List<Map<String, Object>> validate(AiModelConfigVo model, MediaVideoGenerateRequest request,
                                                      boolean planned, Predicate<String> managedResource) {
        if (blank(model.getApiKey())) throw ProviderSubmissionFailures.notSent("请配置 Sand API Key");
        ProviderEndpointUtils.buildSubmitUrl(model.getBaseUrl(), model.getApiSuffix());
        ProviderEndpointUtils.normalizeTaskQueryTemplate(model.getTaskQuerySuffix());
        if ("image_to_video".equals(request.getCapabilityCode())
                || "start_end_to_video".equals(request.getCapabilityCode())
                || FRAME_OPTIONS.stream().anyMatch(key -> option(request, key) != null)) {
            throw ProviderSubmissionFailures.notSent("Sand Native v2 支持参考图，不能指定首帧或尾帧");
        }
        String prompt = request.getPrompt();
        if ((!planned && blank(prompt)) || (prompt != null && prompt.codePointCount(0, prompt.length()) > 15_000)) {
            throw ProviderSubmissionFailures.notSent("Sand 需要 1 至 15000 字符的文本提示词");
        }
        if (request.getDurationSeconds() == null || request.getDurationSeconds() < 1) {
            throw ProviderSubmissionFailures.notSent("Sand 视频时长必须是正整数");
        }
        if (request.getAspectRatio() == null || !request.getAspectRatio().matches("[1-9][0-9]{0,4}:[1-9][0-9]{0,4}")) {
            throw ProviderSubmissionFailures.notSent("Sand 视频画幅格式无效");
        }
        Object resolution = option(request, "resolution");
        if (resolution == null) resolution = option(request, "size");
        if (resolution != null && !"1080p".equalsIgnoreCase(resolution.toString())) {
            throw ProviderSubmissionFailures.notSent("Sand 视频仅支持 1080p");
        }
        seed(request);
        validateOptionalBoolean(option(request, "enhancePrompt"));
        validateOptionalBoolean(option(request, "enhance_prompt"));
        validateOptionalBoolean(option(request, "generateAudio"));
        validateOptionalBoolean(option(request, "generate_audio"));
        return mediaParts(request, managedResource);
    }

    @Override
    public ProviderSubmitResult submit(AiModelConfigVo model, MediaVideoGenerateRequest request) {
        List<Map<String, Object>> media = validate(model, request, false, url -> false);
        String url = ProviderEndpointUtils.buildSubmitUrl(model.getBaseUrl(), model.getApiSuffix());
        ReferencePromptSanitizer.sanitizeInPlaceForIndexedMedia(request, count(media, "reference_image"),
                count(media, "reference_video"), count(media, "reference_audio"));
        HttpRequest post = authorize(HttpRequest.post(url), model)
                .header("Content-Type", "application/json").body(JSON.toJSONString(buildRequest(model, request, media)));
        try (HttpResponse response = post.execute()) {
            return parseSubmission(model, response.getStatus(), response.body(), response.header("Location"));
        } catch (Exception failure) {
            log.warn("Sand 视频提交响应未确认, model={}, type={}", model.getModelCode(), failure.getClass().getSimpleName());
            return ProviderSubmissionFailures.unknownResponse("Sand 提交响应未确认");
        }
    }

    @Override
    public ProviderTaskResult query(AiModelConfigVo model, String taskId) {
        String url = ProviderEndpointUtils.buildTaskQueryUrl(model.getBaseUrl(), model.getTaskQuerySuffix(), taskId);
        try (HttpResponse response = authorize(HttpRequest.get(url), model).execute()) {
            if (response.isOk()) {
                return parseQuery(model, taskId, response.body());
            }
            log.warn("Sand 视频状态查询失败, httpStatus={}, upstreamCode={}", response.getStatus(),
                    readCode(response.body()));
        } catch (Exception failure) {
            log.warn("Sand 视频状态查询异常, type={}", failure.getClass().getSimpleName());
        }
        return pending(null, false);
    }

    private static HttpRequest authorize(HttpRequest request, AiModelConfigVo model) {
        return request.header("Authorization", "Bearer " + model.getApiKey())
                .header("Accept", "application/json")
                .setFollowRedirects(false)
                .timeout(SubmitTimeoutResolver.resolveMs(model, 60_000));
    }

    static Map<String, Object> buildRequest(AiModelConfigVo model, MediaVideoGenerateRequest request) {
        return buildRequest(model, request, mediaParts(request, url -> false));
    }

    private static Map<String, Object> buildRequest(AiModelConfigVo model, MediaVideoGenerateRequest request,
                                                    List<Map<String, Object>> media) {
        List<Map<String, Object>> parts = new ArrayList<>(media.size() + 1);
        parts.add(Map.of("type", "text", "text", request.getPrompt()));
        parts.addAll(media);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("model", model.getRealModelCode());
        body.put("parts", parts);
        body.put("duration", request.getDurationSeconds());
        body.put("aspectRatio", request.getAspectRatio());
        body.put("resolution", "1080p");
        Object audio = request.getAudio();
        if (audio == null) audio = option(request, "generateAudio");
        if (audio == null) audio = option(request, "generate_audio");
        if (audio != null) body.put("generateAudio", audio);
        Object enhance = option(request, "enhancePrompt");
        if (enhance == null) enhance = option(request, "enhance_prompt");
        if (enhance != null) body.put("enhancePrompt", enhance);
        Long seed = seed(request);
        if (seed != null) body.put("seed", seed);
        return body;
    }

    private static int count(List<Map<String, Object>> media, String type) {
        return (int) media.stream().filter(part -> type.equals(part.get("type"))).count();
    }

    private static List<Map<String, Object>> mediaParts(MediaVideoGenerateRequest request,
                                                        Predicate<String> managedResource) {
        Set<String> images = new LinkedHashSet<>();
        if (!blank(request.getImageUrl())) images.add(request.getImageUrl());
        collectImages(images, option(request, "referenceImages"));
        collectImages(images, option(request, "images"));
        List<ReferenceVideoInput> videos = request.getResolvedReferenceVideos() == null
                ? List.of() : request.getResolvedReferenceVideos();
        List<ReferenceAudioInput> audio = request.getReferenceAudios() == null ? List.of() : request.getReferenceAudios();
        if (images.size() > 10 || videos.size() > 5 || audio.size() > 5) {
            throw ProviderSubmissionFailures.notSent("Sand 参考素材数量超限");
        }
        if ("video_edit".equals(request.getCapabilityCode()) && videos.isEmpty()) {
            throw ProviderSubmissionFailures.notSent("Sand 视频编辑需要参考视频");
        }
        if ("reference_to_video".equals(request.getCapabilityCode())
                && images.isEmpty() && videos.isEmpty() && audio.isEmpty()) {
            throw ProviderSubmissionFailures.notSent("Sand 参考生成需要图片、视频或音频");
        }
        validateDurations(videos.stream().map(ReferenceVideoInput::getDurationMs).toList());
        validateDurations(audio.stream().map(ReferenceAudioInput::getDurationMs).toList());
        List<Map<String, Object>> parts = new ArrayList<>(images.size() + videos.size() + audio.size());
        images.forEach(url -> parts.add(reference("image", url, managedResource)));
        videos.forEach(input -> parts.add(reference("video", input.getVideoUrl(), managedResource)));
        audio.forEach(input -> parts.add(reference("audio", input.getSampleUrl(), managedResource)));
        return parts;
    }

    private static void collectImages(Set<String> images, Object value) {
        if (value instanceof Collection<?> references) {
            for (Object reference : references) {
                if (reference instanceof String url && !url.isBlank()) images.add(url);
                else throw ProviderSubmissionFailures.notSent("Sand 参考图地址无效");
            }
        }
    }

    private static void validateDurations(List<? extends Number> durations) {
        long total = 0;
        for (Number duration : durations) {
            if (duration == null || duration.longValue() < 2_000 || duration.longValue() > 30_000) {
                throw ProviderSubmissionFailures.notSent("Sand 参考视频及音频时长须为 2 至 30 秒");
            }
            total += duration.longValue();
        }
        if (total > 30_000) {
            throw ProviderSubmissionFailures.notSent("Sand 同类型参考视频或音频累计时长不能超过 30 秒");
        }
    }

    private static Map<String, Object> reference(String type, String url, Predicate<String> managedResource) {
        if (url != null && url.startsWith("asset://") && validId(url.substring(8))) {
            return Map.of("type", "reference_" + type, type, Map.of("assetId", url.substring(8)));
        }
        if (blank(url) || url.length() > 8192 || (!ProviderMediaAddress.isWebAddress(url, true, false) && !managedResource.test(url))) {
            throw ProviderSubmissionFailures.notSent("Sand 无法读取参考素材，请检查素材是否可访问");
        }
        return Map.of("type", "reference_" + type, type, Map.of("url", url));
    }

    private static Object option(MediaVideoGenerateRequest request, String key) {
        return request.getOptions() == null ? null : request.getOptions().get(key);
    }

    private static void validateOptionalBoolean(Object value) {
        if (value != null && !(value instanceof Boolean)) {
            throw ProviderSubmissionFailures.notSent("Sand 音画同出和提示词增强参数必须为布尔值");
        }
    }

    private static Long seed(MediaVideoGenerateRequest request) {
        Object value = option(request, "seed");
        if (value == null) return null;
        try {
            if (value instanceof Number || value instanceof String) {
                long seed = Long.parseLong(value.toString());
                if (seed >= -1 && seed <= 4_294_967_295L) return seed;
            }
        } catch (NumberFormatException ignored) {
            // Let the user correct the seed without starting a generation.
        }
        throw ProviderSubmissionFailures.notSent("Sand 种子须为 -1 或 0 至 4294967295 的整数");
    }

    static ProviderSubmitResult parseSubmission(AiModelConfigVo model, int status, String raw, String location) {
        JsonNode root = ProviderResponseHelper.readTree(raw);
        String id = root == null ? null : ProviderResponseHelper.readText(root,
                status >= 200 && status < 300 ? "id" : "details.generation_id");
        if (blank(id) && status == 202 && location != null && location.startsWith("/v2/generations/")) {
            id = location.substring("/v2/generations/".length());
        }
        // A relay may expose its own opaque, path-safe identifier for the same Sand task.
        if (validId(id) || (model.getOfficialRelayCredentialId() != null
                && id != null && id.matches("[A-Za-z0-9_-]{1,128}"))) {
            return ProviderSubmitResult.builder().providerTaskId(id).build();
        }
        if (status >= 300 && status <= 599) {
            ProviderSubmitResult failure = ProviderSubmissionFailures.httpResponse(status, raw, model.getModelCode());
            if (failure.getConfirmedFailureCode() != null) {
                var error = ErrorNormalizer.classify(model.getProviderCode(), model.getModelCode(), status, raw);
                failure.setErrorDetailJson(TaskErrorSnapshot.write(error));
                failure.setSubmissionErrorMessage(error.getUserMessage());
            }
            log.warn("Sand 视频提交被拒绝, httpStatus={}, upstreamCode={}", status, readCode(raw));
            return failure;
        }
        return ProviderSubmissionFailures.unknownResponse("Sand 未返回有效的生成 ID");
    }

    static ProviderTaskResult parseQuery(AiModelConfigVo model, String expectedId, String raw) {
        JsonNode root = ProviderResponseHelper.readTree(raw);
        if (root == null || !expectedId.equals(ProviderResponseHelper.readText(root, "id"))) {
            return pending(null, false);
        }
        String state = root.path("status").asText("");
        return switch (state) {
            case "queued", "processing" -> pending(state, true);
            case "succeeded" -> {
                String url = ProviderResponseHelper.readText(root, "output.videoUrl");
                yield !ProviderMediaAddress.isWebAddress(url, true, false) ? pending(state, false)
                        : ProviderTaskResult.builder().status("SUCCEEDED").providerStatus(state)
                            .querySuccessful(true).terminalConfirmed(true).resultUrl(url).build();
            }
            case "failed", "canceled" -> {
                var error = ErrorNormalizer.classify(model.getProviderCode(), model.getModelCode(), -1, raw);
                yield ProviderTaskResult.builder().status("FAILED").providerStatus(state)
                        .querySuccessful(true).terminalConfirmed(true).taskError(error)
                        .errorMessage(error.getUserMessage()).errorDetailJson(TaskErrorSnapshot.write(error)).build();
            }
            default -> pending(state, false);
        };
    }

    private static ProviderTaskResult pending(String state, boolean valid) {
        return ProviderTaskResult.builder().status(PROCESSING).providerStatus(state)
                .querySuccessful(valid).terminalConfirmed(false).build();
    }

    private static String readCode(String raw) {
        JsonNode node = ProviderResponseHelper.readTree(raw);
        String code = node == null ? null : ProviderResponseHelper.readText(node, "code", "error.code");
        return code != null && code.matches("[A-Za-z0-9_.-]{1,64}") ? code : null;
    }

    private static boolean validId(String id) {
        if (id == null || !id.matches("[1-9][0-9]{0,18}")) return false;
        return id.length() < 19 || id.compareTo(Long.toString(Long.MAX_VALUE)) <= 0;
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }
}
