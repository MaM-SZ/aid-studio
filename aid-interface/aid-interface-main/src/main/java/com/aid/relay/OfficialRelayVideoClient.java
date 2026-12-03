package com.aid.relay;

import com.aid.common.exception.ServiceException;
import com.aid.common.utils.ProviderEndpointUtils;
import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.dto.MediaVideoGenerateRequest;
import com.aid.media.provider.DmcH3VideoRequestBuilder;
import com.aid.media.provider.ProviderErrorSanitizer;
import com.aid.media.provider.ProviderResponseHelper;
import com.aid.media.provider.ProviderSubmissionFailures;
import com.aid.media.provider.ProviderSubmitResult;
import com.aid.media.provider.ProviderTaskResult;
import com.aid.media.provider.VideoProviderClient;
import com.aid.media.util.TrustedMediaProbe;
import com.aid.common.oss.factory.OssFactory;
import com.alibaba.fastjson2.JSON;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Component;

/** 视觉AID独有型号使用本站的异步视频入口，沿用统一媒体任务与计费。 */
@Component
public class OfficialRelayVideoClient implements VideoProviderClient {
    public static final String PROTOCOL = "official-relay-video";
    private static final String HD = "auto-hd";
    private static final Map<String, String> HD_RESOLUTION = Map.of(
            "720p", "1280x720", "1080p", "1920x1080", "2k", "2560x1440", "4k", "3840x2160");
    private static final Set<String> FINISHED = Set.of("completed", "succeeded", "success");
    private static final Set<String> FAILED = Set.of("failed", "cancelled", "canceled", "expired");
    private static final Set<String> PROCESSING = Set.of("queued", "in_progress", "pending", "processing", "running");
    private static final int MAX_JSON = 1_048_576;
    private static final int MAX_VIDEO = 128 * 1024 * 1024;

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8))
            .followRedirects(HttpClient.Redirect.NEVER).build();
    private final TrustedMediaProbe mediaProbe;

    public OfficialRelayVideoClient(TrustedMediaProbe mediaProbe) {
        this.mediaProbe = mediaProbe;
    }

    @Override public String protocol() { return PROTOCOL; }
    @Override public boolean supportsReferenceAudioInput() { return true; }
    @Override public boolean requiresVerifiedMetadataForQuote() { return true; }
    @Override public boolean supportsProviderCode(String code) { return OfficialRelayService.CODE.equals(code); }
    @Override public Integer fallbackMaxReferenceImages(AiModelConfigVo model) { return isHd(model) ? 0 : 9; }
    @Override public Integer fallbackMaxReferenceVideos(AiModelConfigVo model) { return isHd(model) ? 1 : 3; }

    @Override
    public void validateRequest(AiModelConfigVo model, MediaVideoGenerateRequest request) {
        validateRequest(model, request, false);
    }

    @Override
    public void validateRequest(AiModelConfigVo model, MediaVideoGenerateRequest request, boolean planned) {
        requireCredential(model);
        if (isHd(model)) {
            hdTarget(request);
            if (request.sourceVideoIds() == null || request.sourceVideoIds().size() != 1)
                throw new ServiceException("视频高清只接受一个已授权的源视频");
        } else {
            DmcH3VideoRequestBuilder.build(model, request, planned);
        }
    }

    @Override
    public void normalizeRequest(AiModelConfigVo model, MediaVideoGenerateRequest request) {
        if (isHd(model)) return;
        if (request.getDurationSeconds() == null) request.setDurationSeconds(1);
        if (request.getAspectRatio() == null || request.getAspectRatio().isBlank()) request.setAspectRatio("16:9");
    }

    @Override
    public ProviderSubmitResult submit(AiModelConfigVo model, MediaVideoGenerateRequest request) {
        Map<String, Object> payload;
        try {
            validateRequest(model, request, false);
            payload = buildPayload(model, request);
        } catch (ServiceException invalid) {
            return ProviderSubmissionFailures.localPreparationFailure(invalid);
        }
        return submitPayload(model, request, payload);
    }

    private ProviderSubmitResult submitPayload(AiModelConfigVo model, MediaVideoGenerateRequest request, Map<String, Object> payload) {
        String endpoint = model.getApiSuffix();
        String url = ProviderEndpointUtils.buildSubmitUrl(model.getBaseUrl(), endpoint);
        var builder = request(model, url, 30).header("Content-Type", "application/json");
        if (request.getProviderIdempotencyKey() != null && !request.getProviderIdempotencyKey().isBlank())
            builder.header("Idempotency-Key", request.getProviderIdempotencyKey());
        try {
            var response = http.send(builder.POST(HttpRequest.BodyPublishers.ofString(JSON.toJSONString(payload))).build(),
                    HttpResponse.BodyHandlers.ofInputStream());
            try (var body = response.body()) {
                String raw = boundedText(body);
                if (response.statusCode() >= 300)
                    return relaySubmitFailure(response.statusCode(), raw, model.getModelCode());
                JsonNode root = ProviderResponseHelper.readTree(raw);
                if (root == null && response.headers().firstValue("Content-Type").orElse("").contains("text/html")) {
                    return ProviderSubmissionFailures.unknownResponse("Relay 的 " + endpoint + " 返回网页，未收到任务编号");
                }
                String id = ProviderResponseHelper.readText(root, "id", "task_id", "data.id", "data.task_id");
                if (validId(id)) return ProviderSubmitResult.builder().providerTaskId(id).rawResponse(raw).build();
                if (root != null && root.hasNonNull("error"))
                    return ProviderSubmissionFailures.reportedFailure(raw, model.getModelCode());
                return ProviderSubmissionFailures.unknownResponse("视觉AID未返回任务编号");
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return ProviderSubmissionFailures.unknownResponse("视觉AID请求中断，受理状态未知");
        } catch (IOException failure) {
            return ProviderSubmissionFailures.unknownResponse("视觉AID暂未返回可信的提交结果");
        }
    }

    static ProviderSubmitResult relaySubmitFailure(int status, String body, String modelCode) {
        var failure = ProviderSubmissionFailures.httpResponse(status, body, modelCode);
        JsonNode envelope = ProviderResponseHelper.readTree(body);
        String wrappedMessage = ProviderResponseHelper.readText(envelope, "message");
        if (wrappedMessage != null && wrappedMessage.startsWith("{")) {
            JsonNode wrapped = ProviderResponseHelper.readTree(wrappedMessage);
            if (wrapped != null && wrapped.hasNonNull("error")) {
                failure.setSubmissionErrorMessage(ProviderErrorSanitizer.fromHttp(status, wrappedMessage));
            }
        }
        return failure;
    }

    static Map<String, Object> buildPayload(AiModelConfigVo model, MediaVideoGenerateRequest request) {
        Map<String, Object> payload = new LinkedHashMap<>();
        Map<String, Object> metadata = new LinkedHashMap<>();
        payload.put("model", model.getRealModelCode());
        if (isHd(model)) {
            var videos = request.getResolvedReferenceVideos();
            if (videos == null || videos.size() != 1) throw new ServiceException("视频高清缺少已解析的源视频");
            String inputUrl = publicHttps(videos.get(0).getVideoUrl(), 1024).toASCIIString();
            String target = hdTarget(request);
            payload.put("video_url", inputUrl);
            payload.put("size", HD_RESOLUTION.get(target));
            payload.put("prompt", "Upscale the input video to " + target + ".");
            metadata.put("video_url", inputUrl);
            metadata.put("resolution", target);
        } else {
            Map<String, Object> original = DmcH3VideoRequestBuilder.build(model, request, false);
            List<?> content = (List<?>) original.get("content");
            Map<?, ?> text = (Map<?, ?>) content.get(0);
            payload.put("prompt", text.get("text"));
            payload.put("seconds", String.valueOf(request.getDurationSeconds()));
            payload.put("duration", request.getDurationSeconds());
            payload.put("size", h3Size(String.valueOf(original.get("ratio"))));
            metadata.put("duration", request.getDurationSeconds());
            metadata.put("resolution", "768P");
            metadata.put("ratio", original.get("ratio"));
            metadata.put("prompt_optimizer", false);
            if (content.size() > 1) {
                for (Object item : content.subList(1, content.size())) {
                    Map<?, ?> media = (Map<?, ?>) item;
                    Map<?, ?> resource = (Map<?, ?>) media.get(media.get("type"));
                    publicHttps(String.valueOf(resource.get("url")), 4096);
                }
                metadata.put("content", content);
            }
        }
        payload.put("metadata", metadata);
        return payload;
    }

    @Override
    public ProviderTaskResult query(AiModelConfigVo model, String taskId) {
        if (!validId(taskId)) return pending(null, false, "任务编号无效");
        try {
            String url = ProviderEndpointUtils.buildTaskQueryUrl(model.getBaseUrl(), model.getTaskQuerySuffix(), taskId);
            var response = http.send(request(model, url, 20).GET().build(), HttpResponse.BodyHandlers.ofInputStream());
            String raw;
            try (var body = response.body()) {
                if (response.statusCode() != 200) return pending(null, false, "视觉AID任务查询暂不可用");
                raw = boundedText(body);
            }
            JsonNode root = ProviderResponseHelper.readTree(raw);
            if (root == null || !taskId.equals(ProviderResponseHelper.readText(root, "id", "task_id", "data.id", "data.task_id")))
                return pending(null, false, "上游任务编号不一致");
            String status = ProviderResponseHelper.readText(root, "status", "data.status");
            if (status == null) return pending(null, false, "上游未返回任务状态");
            status = status.toLowerCase(Locale.ROOT);
            if (PROCESSING.contains(status)) return pending(status, true, null);
            if (FAILED.contains(status)) {
                return ProviderTaskResult.builder().status("FAILED").providerStatus(status).terminalConfirmed(true)
                        .querySuccessful(true).errorMessage("视觉AID视频生成失败")
                        .rawErrorMessage(ProviderResponseHelper.readText(root, "error.message", "data.error.message", "fail_reason"))
                        .rawResponse(raw).build();
            }
            if (!FINISHED.contains(status)) return pending(status, false, "上游任务状态未知");
            return finish(model, taskId, root, raw, status);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return pending(null, false, "视觉AID查询已中断");
        } catch (IOException | RuntimeException unavailable) {
            return pending(null, false, "视觉AID任务结果暂不可用");
        }
    }

    private ProviderTaskResult finish(AiModelConfigVo model, String taskId, JsonNode root, String raw, String status)
            throws IOException, InterruptedException {
        String artifact = ProviderResponseHelper.readText(root, "video_url", "url", "data.video_url", "data.url",
                "output.video_url", "metadata.video_url");
        BigDecimal billed = positiveDecimal(ProviderResponseHelper.readText(root, "usage.output_seconds",
                "usage.output_video_duration", "data.usage.output_seconds", "data.usage.output_video_duration"));
        if (billed == null && !isHd(model)) billed = positiveDecimal(ProviderResponseHelper.readText(root, "seconds", "duration"));
        var result = ProviderTaskResult.builder().status("SUCCEEDED").providerStatus(status).terminalConfirmed(true)
                .querySuccessful(true).videoBillingDurationSeconds(billed)
                .completionTokens(ProviderResponseHelper.readInt(root, "usage.completion_tokens", "data.usage.completion_tokens"))
                .totalTokens(ProviderResponseHelper.readInt(root, "usage.total_tokens", "data.usage.total_tokens"))
                .inputVideoSeconds(ProviderResponseHelper.readInt(root, "usage.input_video_duration", "data.usage.input_video_duration"))
                .rawResponse(raw);
        if (artifact != null && !model.getBaseUrl().equalsIgnoreCase(origin(publicHttps(artifact, 8192)))
                && (!isHd(model) || billed != null)) {
            return result.resultUrl(artifact).build();
        }
        // The token is sent only to this exact task's fixed-origin content endpoint.
        String contentUrl = model.getBaseUrl() + "/v1/videos/" + taskId + "/content";
        var response = http.send(request(model, contentUrl, 45).GET().build(), HttpResponse.BodyHandlers.ofInputStream());
        try (var body = response.body()) {
            if (response.statusCode() != 200) return pending(status, true, "成片暂未可下载");
            byte[] bytes = body.readNBytes(MAX_VIDEO + 1);
            if (bytes.length > MAX_VIDEO) return pending(status, true, "成片超过转存大小限制");
            var metadata = mediaProbe.video(bytes);
            String url = OssFactory.instance().uploadSuffix(bytes, ".mp4", "video/mp4").getUrl();
            return result.resultUrl(url).persistedResultUrls(List.of(url)).persistedResultMimeTypes(List.of("video/mp4"))
                    .persistedResultFileSizes(List.of(metadata.sizeBytes()))
                    .videoDurationSeconds(Math.toIntExact((metadata.durationMs() + 999) / 1000))
                    .videoBillingDurationSeconds(billed == null && isHd(model)
                            ? BigDecimal.valueOf((metadata.durationMs() + 999) / 1000) : billed).build();
        }
    }

    private HttpRequest.Builder request(AiModelConfigVo model, String url, int seconds) {
        requireCredential(model);
        return HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(seconds))
                .header("Authorization", "Bearer " + model.getApiKey());
    }

    private static void requireCredential(AiModelConfigVo model) {
        if (model == null || model.getOfficialRelayCredentialId() == null
                || model.getBaseUrl() == null || model.getBaseUrl().isBlank()
                || model.getApiKey() == null || model.getApiKey().isBlank())
            throw ProviderSubmissionFailures.notSent("视觉AID中转凭证不可用");
    }

    public static boolean isH3(AiModelConfigVo model) {
        return model != null && PROTOCOL.equals(model.getProtocol()) && "MiniMax-H3".equals(model.getRealModelCode());
    }

    private static boolean isHd(AiModelConfigVo model) { return HD.equals(model.getRealModelCode()); }

    private static String hdTarget(MediaVideoGenerateRequest request) {
        Map<String, Object> options = request.getOptions() == null ? Map.of() : request.getOptions();
        String value = String.valueOf(options.getOrDefault("targetResolution",
                options.getOrDefault("resolution", "720p"))).toLowerCase(Locale.ROOT);
        if (!HD_RESOLUTION.containsKey(value)) throw new ServiceException("视频高清目标分辨率不支持");
        return value;
    }

    private static String h3Size(String ratio) {
        return switch (ratio) {
            case "21:9" -> "1792x768";
            case "4:3" -> "1024x768";
            case "1:1" -> "768x768";
            case "3:4" -> "768x1024";
            case "9:16" -> "768x1360";
            default -> "1360x768";
        };
    }

    private static URI publicHttps(String value, int maxLength) {
        try {
            URI uri = URI.create(value);
            if (value.length() <= maxLength && "https".equalsIgnoreCase(uri.getScheme())
                    && uri.getHost() != null && uri.getUserInfo() == null
                    && uri.getFragment() == null && (uri.getPort() == -1 || uri.getPort() == 443)) return uri;
        } catch (IllegalArgumentException invalid) {
            // Invalid input is reported through the standard validation contract.
        }
        throw new ServiceException("视觉AID要求素材使用有效的 HTTPS 地址");
    }

    private static String origin(URI uri) { return uri.getScheme() + "://" + uri.getHost(); }

    private static boolean validId(String id) { return id != null && id.matches("[A-Za-z0-9_-]{1,200}"); }

    private static String boundedText(java.io.InputStream body) throws IOException {
        byte[] bytes = body.readNBytes(MAX_JSON + 1);
        if (bytes.length > MAX_JSON) throw new IOException("上游响应超过大小限制");
        return new String(bytes, java.nio.charset.StandardCharsets.UTF_8);
    }

    private static BigDecimal positiveDecimal(String value) {
        try {
            BigDecimal parsed = new BigDecimal(value == null ? "0" : value);
            return parsed.signum() > 0 && parsed.compareTo(BigDecimal.valueOf(86_400)) <= 0 ? parsed : null;
        } catch (NumberFormatException invalid) {
            return null;
        }
    }

    private static ProviderTaskResult pending(String status, boolean queried, String message) {
        return ProviderTaskResult.builder().status("PROCESSING").providerStatus(status).errorMessage(message)
                .querySuccessful(queried).terminalConfirmed(false).build();
    }
}
