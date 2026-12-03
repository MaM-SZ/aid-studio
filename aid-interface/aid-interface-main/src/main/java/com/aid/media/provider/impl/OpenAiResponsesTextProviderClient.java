package com.aid.media.provider.impl;

import com.aid.common.exception.ServiceException;
import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.dto.MediaTextGenerateRequest;
import com.aid.media.provider.OpenAiResponsesProtocol;
import com.aid.media.provider.ProviderSubmissionOutcomeUnknownException;
import com.aid.media.provider.ProviderSubmitResult;
import com.aid.media.provider.ProviderTaskResult;
import com.aid.media.provider.ReasoningContentSanitizer;
import com.aid.media.provider.StructuredOutputSupport;
import com.aid.media.provider.TextChatOpenAiPayloadBuilder;
import com.aid.tokendance.provider.common.TokenDancePayloadSupport;
import com.aid.tokendance.provider.common.TokenDanceEndpoints;
import com.aid.tokendance.provider.common.TokenDanceHttpResponse;
import com.aid.tokendance.provider.common.TokenDanceResponseMapper;
import com.aid.tokendance.provider.common.TokenDanceTransport;
import com.aid.tokendance.provider.text.TokenDanceResponsesTextProviderClient;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Component;

@Component
public class OpenAiResponsesTextProviderClient extends TokenDanceResponsesTextProviderClient {
    private static final long MAX_DOCUMENT_BYTES = 50L * 1024L * 1024L;
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String BATCH_ITEM_ID = "aid-text";
    private static final String BATCH_PATH = "/v1/batches";
    private static final Set<String> SUPPORTED_OPTIONS;
    private final TokenDanceTransport openAiTransport;

    static {
        var options = new HashSet<>(REQUEST_OPTION_KEYS);
        options.addAll(Set.of("response_format", "service_tier", "prompt_cache_key", "prompt_cache_options",
                "background", "background_options", "openai_previous_task_id", "openai_batch", "batch_options",
                OpenAiResponsesProtocol.WEB_SEARCH_OPTION, OpenAiResponsesProtocol.WEB_SEARCH_LIMIT,
                StructuredOutputSupport.NATIVE_SCHEMA_KEY));
        SUPPORTED_OPTIONS = Set.copyOf(options);
    }

    public OpenAiResponsesTextProviderClient(TokenDanceTransport transport) {
        super(transport, OpenAiResponsesProtocol.NAME, "/v1/responses");
        openAiTransport = transport;
    }

    @Override
    public boolean supportsNativeJsonSchema() {
        return true;
    }

    @Override
    protected void validateOptions(AiModelConfigVo config, MediaTextGenerateRequest request) {
        if (!OpenAiResponsesProtocol.isOfficialRoute(config)) throw new ServiceException("模型配置错误");
        long totalDocumentBytes = 0;
        if (request.getMessages() != null) for (var message : request.getMessages()) {
            if (message == null || message.getParts() == null) continue;
            for (var part : message.getParts()) {
                if (part == null || !"document".equalsIgnoreCase(part.getType())) continue;
                Long bytes = part.getSizeBytes();
                if (bytes == null || bytes <= 0 || bytes >= MAX_DOCUMENT_BYTES
                        || bytes + totalDocumentBytes > MAX_DOCUMENT_BYTES)
                    throw new ServiceException("单个文件须小于 50 MB，同次文件总大小须在 50 MB 内");
                totalDocumentBytes += bytes;
            }
        }
        TokenDancePayloadSupport.rejectUnknownRequestOptions(config, request.getOptions(), SUPPORTED_OPTIONS);
        if (request.getOptions() != null) {
            var options = request.getOptions();
            TokenDancePayloadSupport.rejectUnpricedHostedTools(options.get("tools"));
            String id = config.getRealModelCode();
            Object tier = options.get("service_tier");
            if (tier != null && (!(tier instanceof String value) || !OpenAiResponsesProtocol.isReportedTier(value)
                    || ("flex".equals(value) && !Set.of("gpt-6.1-sol", "gpt-6.1-terra").contains(id))
                    || ("ultrafast".equals(value) && "gpt-6.1-terra".equals(id)))) {
                throw new ServiceException("该模型不支持所选服务档位");
            }
            Object cache = options.get("prompt_cache_options");
            if (cache != null && (!(cache instanceof Map<?, ?> cacheOptions)
                    || !(cacheOptions.get("ttl") instanceof String ttl)
                    || !Set.of("30m", "12h").contains(ttl) || cacheOptions.size() != 1)) {
                throw new ServiceException("缓存参数无效，请选择 30m 或 12h");
            }
            if (OpenAiResponsesProtocol.isSpecialized(id)) {
                if (tier != null && !"default".equals(tier)
                        && !(OpenAiResponsesProtocol.supportsSpecializedFast(id) && Set.of("fast", "priority").contains(tier))) {
                    throw new ServiceException("专项模型不支持所选服务档位");
                }
                if (cache instanceof Map<?, ?> settings && "12h".equals(settings.get("ttl"))
                        && ("gpt-6.1-sol-healthcare".equals(id) || tier != null && !"default".equals(tier))) {
                    throw new ServiceException("专项模型的所选档位未提供 12h 缓存价格");
                }
            }
            validateBackground(request, options, id);
            validateBatch(config, request, options);
            validateWebSearch(config, request, options);
            if ("eu.api.openai.com".equals(OpenAiResponsesProtocol.officialHost(config))
                    && id != null && id.startsWith("gpt-6.2-") && "ultrafast".equals(tier)) {
                throw new ServiceException("所选型号的 Ultrafast 仅支持美国区域处理");
            }
            if (Boolean.TRUE.equals(request.getStream()) && OpenAiResponsesProtocol.backgroundRequested(options))
                throw new ServiceException("后台任务请使用异步文本提交入口");
        }
    }

    private void validateWebSearch(AiModelConfigVo config, MediaTextGenerateRequest request, Map<String, Object> options) {
        Object raw = options.get(OpenAiResponsesProtocol.WEB_SEARCH_OPTION);
        if (raw == null && !options.containsKey(OpenAiResponsesProtocol.WEB_SEARCH_LIMIT)) return;
        if (!(raw instanceof Map<?, ?> web) || OpenAiResponsesProtocol.webSearchLimit(options) == 0
                || !Set.of("filters", "user_location", "search_context_size", "external_web_access",
                        "return_token_budget", "search_content_types", "image_settings").containsAll(web.keySet())) {
            throw new ServiceException("网页搜索配置无效，max_tool_calls 须在 1 至 8 之间");
        }
        if (!OpenAiResponsesProtocol.supportsBatch(config.getRealModelCode()) || Boolean.TRUE.equals(request.getStream())
                || OpenAiResponsesProtocol.batchRequested(options) || options.get("tools") != null
                || options.get("openai_previous_task_id") != null) {
            throw new ServiceException("网页搜索请使用支持该工具的非流式独立 Responses 请求");
        }
        if (web.containsKey("search_context_size") && (!(web.get("search_context_size") instanceof String size)
                || !Set.of("low", "medium", "high").contains(size)))
            throw new ServiceException("网页搜索上下文档位无效");
        if (web.containsKey("external_web_access") && !(web.get("external_web_access") instanceof Boolean))
            throw new ServiceException("external_web_access 须为布尔值");
        if (web.containsKey("return_token_budget") && (!(web.get("return_token_budget") instanceof String budget)
                || !Set.of("default", "unlimited").contains(budget)))
            throw new ServiceException("网页搜索返回 Token 预算无效");
    }

    private void validateBatch(AiModelConfigVo config, MediaTextGenerateRequest request, Map<String, Object> options) {
        Object enabled = options.get("openai_batch");
        Object parameters = options.get("batch_options");
        if (enabled != null && !(enabled instanceof Boolean)) throw new ServiceException("Batch 开关须为布尔值");
        if (!OpenAiResponsesProtocol.batchRequested(options)) {
            if (parameters != null) throw new ServiceException("请先启用 Batch");
            return;
        }
        if (!OpenAiResponsesProtocol.supportsBatch(config.getRealModelCode())
                || Boolean.TRUE.equals(request.getStream()) || OpenAiResponsesProtocol.backgroundRequested(options)
                || options.get("tools") != null || options.get("previous_response_id") != null
                || !"default".equals(options.getOrDefault("service_tier", "default"))) {
            throw new ServiceException("Batch 当前仅接受受支持型号的非流式独立 Responses 请求");
        }
        if (parameters != null && (!(parameters instanceof Map<?, ?> values) || values.size() != 1
                || !"24h".equals(values.get("completion_window")))) {
            throw new ServiceException("Batch 完成窗口须为 24h");
        }
        String host = OpenAiResponsesProtocol.officialHost(config);
        if (host.matches("[a-z]{2}\\.api\\.openai\\.com")
                && !Set.of("us.api.openai.com", "eu.api.openai.com").contains(host)) {
            throw new ServiceException("Batch 区域处理仅支持美国和欧洲");
        }
    }

    private void validateBackground(MediaTextGenerateRequest request, Map<String, Object> options, String model) {
        Object background = options.get("background");
        if (background != null && !(background instanceof Boolean)) throw new ServiceException("后台模式必须是布尔值");
        Object settings = options.get("background_options");
        if (!OpenAiResponsesProtocol.backgroundRequested(options)) {
            if (settings != null || options.containsKey("openai_previous_task_id"))
                throw new ServiceException("请先启用后台模式再设置续轮参数");
            return;
        }
        if (options.get("tools") != null || options.get("previous_response_id") != null)
            throw new ServiceException("后台任务仅接受已鉴权的文本续轮");
        if (options.containsKey("openai_previous_task_id") && request.getOpenAiOwnedPreviousResponseId() == null)
            throw new ServiceException("无法核对上一次后台任务");
        if (settings == null) return;
        if (!(settings instanceof Map<?, ?> entries) || entries.isEmpty()
                || !Set.of("completion_window", "continuation_id").containsAll(entries.keySet())
                || entries.containsKey("continuation_id") && request.getOpenAiContinuationKey() == null)
            throw new ServiceException("后台续轮参数无效");
        Object window = entries.containsKey("completion_window") ? entries.get("completion_window") : "soonest";
        if (!(window instanceof String) || !Set.of("soonest", "2h", "8h").contains(window))
            throw new ServiceException("后台完成窗口须为 soonest、2h 或 8h");
        if (!"soonest".equals(window) && (!OpenAiResponsesProtocol.supportsDiscountedBackground(model)
                || !"default".equals(options.getOrDefault("service_tier", "default"))))
            throw new ServiceException("折扣后台窗口仅适用受支持模型的标准档");
    }

    @Override
    protected Map<String, Object> additionalInput(MediaTextGenerateRequest.TextContentPart part, String type) {
        if (!"document".equals(type) || part.getUrl() == null || part.getUrl().isBlank()) {
            return super.additionalInput(part, type);
        }
        var file = new LinkedHashMap<String, Object>();
        file.put("type", "input_file");
        file.put("file_url", part.getUrl());
        if ("application/pdf".equalsIgnoreCase(part.getMimeType()) && part.getDetail() != null) {
            if (!Set.of("low", "high", "auto").contains(part.getDetail()))
                throw new ServiceException("PDF 解析精度须为 auto、low 或 high");
            file.put("detail", part.getDetail());
        }
        return file;
    }

    @Override
    protected void applyResponseOptions(AiModelConfigVo config, MediaTextGenerateRequest request,
                                        Map<String, Object> body, boolean stream) {
        var options = request.getOptions() == null ? new LinkedHashMap<String, Object>()
                : new LinkedHashMap<>(request.getOptions());
        TokenDancePayloadSupport.copyAllowlisted(body, options,
                Set.of("service_tier", "prompt_cache_options", "prompt_cache_key", "background", "background_options"));
        if (body.get("background_options") instanceof Map<?, ?> settings && request.getOpenAiContinuationKey() != null) {
            var scoped = new LinkedHashMap<Object, Object>(settings);
            scoped.put("continuation_id", request.getOpenAiContinuationKey());
            body.put("background_options", scoped);
        }
        if (request.getOpenAiOwnedPreviousResponseId() != null)
            body.put("previous_response_id", request.getOpenAiOwnedPreviousResponseId());
        if (options.get(OpenAiResponsesProtocol.WEB_SEARCH_OPTION) instanceof Map<?, ?> web) {
            var tool = new LinkedHashMap<Object, Object>(web);
            tool.put("type", "web_search");
            body.put("tools", List.of(tool));
            body.put(OpenAiResponsesProtocol.WEB_SEARCH_LIMIT, OpenAiResponsesProtocol.webSearchLimit(options));
            body.put("include", List.of("web_search_call.action.sources"));
        }
        if (stream && OpenAiResponsesProtocol.backgroundRequested(options))
            throw new ServiceException("后台任务请使用异步文本提交入口");
        body.putIfAbsent("service_tier", "default");
        if (!(body.get("reasoning") instanceof Map<?, ?> reasoning) || !"none".equals(reasoning.get("effort"))) {
            body.remove("temperature");
            body.remove("top_p");
        }
        var formatted = StructuredOutputSupport.applyJsonModeIfSupported(config,
                TextChatOpenAiPayloadBuilder.buildMessageMaps(config, request, true), options, stream);
        if (formatted != null && formatted.get("response_format") instanceof Map<?, ?> declaration) {
            var format = new LinkedHashMap<String, Object>();
            format.put("type", declaration.get("type"));
            if ("json_schema".equals(declaration.get("type")) && declaration.get("json_schema") instanceof Map<?, ?> schema) {
                for (String key : Set.of("name", "description", "schema", "strict")) {
                    if (schema.containsKey(key)) format.put(key, schema.get(key));
                }
            }
            body.put("text", Map.of("format", format));
        }
    }

    @Override
    protected ProviderSubmitResult parseSync(TokenDanceHttpResponse response, String auditBody) {
        JsonNode root = TokenDanceResponseMapper.readTree(response.bodyUtf8());
        if (root == null) return super.parseSync(response, auditBody);
        String status = root.path("status").asText();
        String id = root.path("id").asText();
        if (root.path("background").asBoolean(false) && isResponseId(id)
                && ("queued".equals(status) || "in_progress".equals(status))) {
            return ProviderSubmitResult.builder().providerTaskId(id).build();
        }
        ProviderSubmitResult result = super.parseSync(response, auditBody);
        result.setUsage(responsesUsage(root, root.path("model").asText()));
        return result;
    }

    @Override
    public ProviderTaskResult query(AiModelConfigVo config, String id) {
        if (isBatchId(id)) return exchangeBatch(config, id, false);
        return exchangeBackground(config, id, false);
    }

    @Override
    public ProviderTaskResult cancel(AiModelConfigVo config, String id) {
        if (isBatchId(id)) return exchangeBatch(config, id, true);
        return exchangeBackground(config, id, true);
    }

    @Override
    public ProviderSubmitResult chatSync(AiModelConfigVo config, MediaTextGenerateRequest request) {
        if (!OpenAiResponsesProtocol.batchRequested(request.getOptions())) return super.chatSync(config, request);
        validateProviderConfiguration(config, request);
        validateRequest(config, request);
        String inputFile;
        try {
            String body = com.aid.model.definition.ModelConfiguredRequestBody.applyJsonAfterRuntimeNormalization(
                    config, buildBody(config, request, false), request, runtimeNormalization());
            byte[] jsonl = JSON.writeValueAsBytes(Map.of("custom_id", BATCH_ITEM_ID, "method", "POST",
                    "url", "/v1/responses", "body", JSON.readTree(body)));
            if (jsonl.length > 16 * 1024 * 1024) throw new ServiceException("Batch 单条输入超过站内上传限制");
            String boundary = "AidBatch" + UUID.randomUUID().toString().replace("-", "");
            String upload = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"purpose\""
                    + "\r\n\r\nbatch\r\n--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; "
                    + "filename=\"aid-input.jsonl\"\r\nContent-Type: application/jsonl\r\n\r\n"
                    + new String(jsonl, StandardCharsets.UTF_8) + "\n\r\n--" + boundary + "--\r\n";
            TokenDanceHttpResponse uploaded = openAiTransport.exchangeMultipart(config, "/v1/files",
                    upload.getBytes(StandardCharsets.UTF_8), boundary);
            JsonNode file = TokenDanceResponseMapper.readTree(uploaded.bodyUtf8());
            inputFile = file == null ? "" : file.path("id").asText();
            if (!uploaded.isSuccessful() || !isFileId(inputFile)) return batchReject(uploaded, "OpenAI Batch 输入文件上传失败");
        } catch (IOException error) {
            return ProviderSubmitResult.builder().rawResponse("OpenAI Batch 未创建，输入文件上传失败").build();
        }
        try {
            var create = Map.of("input_file_id", inputFile, "endpoint", "/v1/responses",
                    "completion_window", "24h", "output_expires_after", Map.of("anchor", "created_at", "seconds", 604800));
            TokenDanceHttpResponse accepted = openAiTransport.exchange("POST", config, BATCH_PATH, JSON.writeValueAsBytes(create));
            JsonNode root = TokenDanceResponseMapper.readTree(accepted.bodyUtf8());
            String id = root == null ? "" : root.path("id").asText();
            if (accepted.isSuccessful() && isBatchId(id)) return ProviderSubmitResult.builder().providerTaskId(id).build();
            if (accepted.getStatusCode() >= 500 || accepted.isSuccessful())
                throw new ProviderSubmissionOutcomeUnknownException("OpenAI Batch 受理状态待确认");
            return batchReject(accepted, "OpenAI Batch 创建失败");
        } catch (IOException error) {
            throw new ProviderSubmissionOutcomeUnknownException("OpenAI Batch 受理状态待确认");
        }
    }

    private ProviderTaskResult exchangeBatch(AiModelConfigVo config, String id, boolean cancel) {
        if (!OpenAiResponsesProtocol.isOfficialRoute(config)) return unavailable();
        String path = TokenDanceEndpoints.queryPath(cancel ? "/v1/batches/%s/cancel" : "/v1/batches/%s", id);
        try {
            TokenDanceHttpResponse response = openAiTransport.exchange(cancel ? "POST" : "GET", config, path, null, Map.of());
            JsonNode root = TokenDanceResponseMapper.readTree(response.bodyUtf8());
            if (!response.isSuccessful() || root == null || !id.equals(root.path("id").asText())) return unavailable();
            String status = root.path("status").asText();
            var result = ProviderTaskResult.builder().querySuccessful(true).providerStatus(status);
            if (Set.of("validating", "in_progress", "finalizing", "cancelling").contains(status)) {
                return result.status("PROCESSING").terminalConfirmed(false).build();
            }
            if (!Set.of("completed", "expired", "failed", "cancelled").contains(status)) return unavailable();
            String output = root.path("output_file_id").asText();
            if (!isFileId(output)) {
                if (root.path("request_counts").path("completed").asInt() > 0) return unavailable();
                return result.status("cancelled".equals(status) ? "CANCELLED" : "FAILED").terminalConfirmed(true)
                        .errorMessage("OpenAI Batch 未返回已完成结果").build();
            }
            String filePath = TokenDanceEndpoints.queryPath("/v1/files/%s/content", output);
            TokenDanceHttpResponse contents = openAiTransport.exchangeBounded("GET", config, filePath, null, Map.of(), 8 * 1024 * 1024);
            if (!contents.isSuccessful()) return unavailable();
            for (String line : contents.bodyUtf8().split("\\R")) {
                JsonNode row = TokenDanceResponseMapper.readTree(line);
                if (row == null || !BATCH_ITEM_ID.equals(row.path("custom_id").asText())) continue;
                JsonNode entry = row.path("response");
                JsonNode body = entry.path("body");
                Map<String, Object> usage = TokenDanceResponseMapper.usage(body);
                if (entry.path("status_code").asInt() != 200 || !"completed".equals(body.path("status").asText())) {
                    return result.status("FAILED").terminalConfirmed(true).usage(usage)
                            .errorMessage("OpenAI Batch 请求项执行失败").build();
                }
                TokenDanceHttpResponse single = new TokenDanceHttpResponse(200, "application/json", JSON.writeValueAsBytes(body), null);
                ProviderSubmitResult parsed = super.parseSync(single, null);
                String content = parsed.getDirectText();
                boolean present = content != null && !content.isBlank();
                return result.status(present ? "SUCCEEDED" : "FAILED").terminalConfirmed(true)
                        .resultText(present ? content : null).usage(usage)
                        .errorMessage(present ? null : "OpenAI Batch 未返回正文").build();
            }
            return unavailable();
        } catch (IOException error) {
            return unavailable();
        }
    }

    private static ProviderSubmitResult batchReject(TokenDanceHttpResponse response, String fallback) {
        String message = TokenDanceResponseMapper.errorMessage(response, fallback);
        String detail = com.aid.media.provider.TextFailureBillingPolicy.httpFailureSnapshot(
                response.getStatusCode(), message, null, null);
        return ProviderSubmitResult.builder().errorDetailJson(detail).rawResponse(message).build();
    }

    private static boolean isBatchId(String id) {
        return id != null && id.matches("batch_[A-Za-z0-9_-]{1,200}");
    }

    private static boolean isFileId(String id) {
        return id != null && id.matches("file-[A-Za-z0-9_-]{1,200}");
    }

    private ProviderTaskResult exchangeBackground(AiModelConfigVo config, String id, boolean cancel) {
        if (!OpenAiResponsesProtocol.isOfficialRoute(config) || !isResponseId(id)) return unavailable();
        String path = TokenDanceEndpoints.queryPath(cancel ? "/v1/responses/%s/cancel" : "/v1/responses/%s", id);
        try {
            TokenDanceHttpResponse response = openAiTransport.exchange(cancel ? "POST" : "GET", config, path, null, Map.of());
            JsonNode root = TokenDanceResponseMapper.readTree(response.bodyUtf8());
            if (!response.isSuccessful() || root == null || !id.equals(root.path("id").asText())) return unavailable();
            String status = root.path("status").asText();
            var result = ProviderTaskResult.builder().querySuccessful(true).providerStatus(status);
            return switch (status) {
                case "queued", "in_progress" -> result.status("PROCESSING").terminalConfirmed(false).build();
                case "completed" -> {
                    ProviderSubmitResult parsed = super.parseSync(response, null);
                    String content = parsed.getDirectText();
                    boolean valid = content != null && !content.isBlank() && parsed.getToolMessage() == null;
                    yield result.status(valid ? "SUCCEEDED" : "FAILED").terminalConfirmed(true)
                            .resultText(valid ? content : null).errorMessage(valid ? null : "模型未返回正文")
                            .usage(responsesUsage(root, config.getRealModelCode())).build();
                }
                case "cancelled", "canceled" -> result.status("CANCELLED").terminalConfirmed(true)
                        .errorMessage("上游确认任务已取消").usage(responsesUsage(root, config.getRealModelCode())).build();
                case "failed", "incomplete" -> result
                        .status("FAILED").terminalConfirmed(true).errorMessage("OpenAI 后台任务未完成")
                        .rawErrorMessage(root.path("error").path("message").asText(null))
                        .rawResponse(ReasoningContentSanitizer.sanitizeJson(TokenDanceResponseMapper.auditBody(response)))
                        .usage(responsesUsage(root, config.getRealModelCode())).build();
                default -> unavailable();
            };
        } catch (IOException error) {
            return unavailable();
        }
    }

    private static Map<String, Object> responsesUsage(JsonNode root, String model) {
        Map<String, Object> usage = TokenDanceResponseMapper.usage(root);
        if (usage != null && root.path("output").isArray()) {
            var chargeable = new HashSet<String>();
            boolean unknownAction = false;
            for (JsonNode item : root.path("output")) {
                if (!"web_search_call".equals(item.path("type").asText())) continue;
                String action = item.path("action").path("type").asText();
                String id = item.path("id").asText();
                if ("search".equals(action) && !id.isBlank()) chargeable.add(id);
                else if (!Set.of("open_page", "find_in_page").contains(action)) unknownAction = true;
            }
            if (!unknownAction) {
                usage = new LinkedHashMap<>(usage);
                usage.put(OpenAiResponsesProtocol.WEB_SEARCH_CALLS, chargeable.size());
            }
        }
        if (usage == null || !root.path("background").asBoolean(false)
                || !"default".equals(root.path("service_tier").asText())
                || !OpenAiResponsesProtocol.supportsDiscountedBackground(model)) return usage;
        String window = root.path("background_options").path("completion_window").asText();
        if (!"2h".equals(window) && !"8h".equals(window)) return usage;
        var enriched = new LinkedHashMap<>(usage);
        enriched.put("openai_background_window", window);
        return enriched;
    }

    private static ProviderTaskResult unavailable() {
        return ProviderTaskResult.builder().status("PROCESSING").querySuccessful(false).terminalConfirmed(false).build();
    }

    private static boolean isResponseId(String id) {
        return id != null && id.matches("resp_[A-Za-z0-9_-]{1,200}");
    }
}
