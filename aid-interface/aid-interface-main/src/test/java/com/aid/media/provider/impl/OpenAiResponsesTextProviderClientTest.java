package com.aid.media.provider.impl;

import com.aid.common.exception.ServiceException;
import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.dto.MediaTextGenerateRequest;
import com.aid.media.provider.OpenAiResponsesProtocol;
import com.aid.media.provider.StructuredOutputSupport;
import com.aid.media.provider.TextNativeToolProtocol;
import com.aid.media.provider.TextOutputLimitResolver;
import com.aid.tokendance.provider.common.DefaultTokenDanceTransport;
import com.aid.tokendance.provider.common.TokenDanceHttpResponse;
import com.aid.tokendance.provider.common.TokenDanceTransport;
import com.aid.tokendance.provider.text.TokenDanceResponsesTextProviderClient;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class OpenAiResponsesTextProviderClientTest {
    private final TestClient client = new TestClient();
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void springCreatesBothResponsesClients() {
        try (var context = new AnnotationConfigApplicationContext(DefaultTokenDanceTransport.class,
                TokenDanceResponsesTextProviderClient.class, OpenAiResponsesTextProviderClient.class)) {
            assertEquals(2, context.getBeansOfType(TokenDanceResponsesTextProviderClient.class).size());
            assertEquals(OpenAiResponsesProtocol.NAME, context.getBean(OpenAiResponsesTextProviderClient.class).protocol());
        }
    }

    @Test
    void validatesAConfiguredResponsesQuoteAfterBudgetNormalization() {
        var model = model("gpt-6.2-sol");
        model.setCapabilityCode("text");
        model.setBaseUrl("https://api.openai.com");
        model.setApiKey("local-test-key");
        model.setModelExtraBodyJson("{}");
        var request = new MediaTextGenerateRequest();
        request.setModelName("gpt-6.2-sol");
        request.setCapabilityCode("text");
        request.setPrompt("Reply with QA-OK.");
        request.setStream(false);
        request.setReasoningEnabled(true);
        request.setReasoningLevel("low");
        request.setOptions(new java.util.LinkedHashMap<>());
        TextOutputLimitResolver.normalize(request, model, false);
        var factory = new ProxyFactory(new OpenAiResponsesTextProviderClient(new DefaultTokenDanceTransport()));
        factory.setProxyTargetClass(true);
        var proxied = (OpenAiResponsesTextProviderClient) factory.getProxy();
        assertEquals(OpenAiResponsesProtocol.NAME, proxied.protocol());
        proxied.validateProviderConfiguration(model, request);
        proxied.validateRequest(model, request);
    }

    @Test
    void emitsStrictJsonOnResponsesAndKeepsBillingOptions() throws Exception {
        var model = model("gpt-6.2-sol");
        var request = new MediaTextGenerateRequest();
        request.setModelName("gpt-6.2-sol");
        request.setPrompt("Return a status object.");
        request.setOptions(Map.of(
                StructuredOutputSupport.ENABLED_KEY, true,
                StructuredOutputSupport.NATIVE_SCHEMA_KEY,
                Map.of("type", "object", "properties", Map.of(), "required", java.util.List.of(),
                        "additionalProperties", false),
                "temperature", 0.5,
                "service_tier", "fast", "prompt_cache_options", Map.of("ttl", "12h")));
        var json = mapper.readTree(client.payload(model, request, true));
        assertEquals("json_schema", json.at("/text/format/type").asText());
        assertTrue(json.at("/text/format/strict").asBoolean());
        assertEquals("medium", json.at("/reasoning/effort").asText());
        assertEquals("fast", json.path("service_tier").asText());
        assertEquals("12h", json.at("/prompt_cache_options/ttl").asText());
        assertFalse(json.has("temperature"));
        assertFalse(json.has("response_format"));
        assertEquals(TextNativeToolProtocol.Shape.OPENAI_RESPONSES,
                TextNativeToolProtocol.resolve(client.protocol()));
    }

    @Test
    void sendsVerifiedPdfAsFileUrlAndChecksTheFileLimit() throws Exception {
        var model = model("gpt-6.1-terra");
        var request = new MediaTextGenerateRequest();
        var document = new MediaTextGenerateRequest.TextContentPart();
        document.setType("document");
        document.setMimeType("application/pdf");
        document.setUrl("https://example.invalid/qa.pdf");
        document.setSizeBytes(800L);
        document.setDetail("high");
        var message = new MediaTextGenerateRequest.TextMessageItem();
        message.setRole("user");
        message.setParts(java.util.List.of(document));
        request.setMessages(java.util.List.of(message));
        var result = mapper.readTree(client.payload(model, request, false));
        assertEquals("input_file", result.at("/input/0/content/0/type").asText());
        assertEquals("https://example.invalid/qa.pdf", result.at("/input/0/content/0/file_url").asText());
        document.setSizeBytes(50L * 1024 * 1024);
        assertThrows(ServiceException.class, () -> client.payload(model, request, false));
    }

    @Test
    void rejectsUnofficialProtocolOwnerAndUnsupportedTier() {
        var request = new MediaTextGenerateRequest();
        request.setOptions(Map.of("service_tier", "flex"));
        assertThrows(ServiceException.class, () -> client.payload(model("gpt-6.2-sol"), request, false));
        var wrongOwner = model("gpt-6.1-terra");
        wrongOwner.setProviderCode("deepseek");
        assertThrows(ServiceException.class, () -> client.payload(wrongOwner, request, false));
        assertEquals("default", OpenAiResponsesProtocol.settlementTariff("fast", "default"));
    }

    @Test
    void validatesTheOfficialDiscountedWindowsWithoutAffectingStreaming() throws Exception {
        var request = new MediaTextGenerateRequest();
        request.setPrompt("Reply OK.");
        request.setOptions(Map.of("background", true, "background_options", Map.of("completion_window", "8h")));
        var model = model("gpt-6.1-terra");
        var payload = mapper.readTree(client.payload(model, request, false));
        assertTrue(payload.path("background").asBoolean());
        assertEquals("8h", payload.at("/background_options/completion_window").asText());
        assertEquals("default", payload.path("service_tier").asText());
        assertThrows(ServiceException.class, () -> client.payload(model, request, true));
        assertThrows(ServiceException.class, () -> client.payload(model("gpt-6.1-sol"), request, false));
        assertEquals("ultrafast", OpenAiResponsesProtocol.tariff("gpt-6.1-sol", Map.of("service_tier", "ultrafast")));
    }

    @Test
    void persistsAcceptedIdAndRecognizesVerifiedCompletionAndDiscount() throws Exception {
        var transport = mock(TokenDanceTransport.class);
        var provider = new OpenAiResponsesTextProviderClient(transport);
        var model = model("gpt-6.1-terra");
        model.setBaseUrl("https://api.openai.com");
        model.setApiKey("local-test-key");
        var request = new MediaTextGenerateRequest();
        request.setModelName("gpt-6.1-terra");
        request.setPrompt("Reply OK.");
        request.setOptions(new java.util.LinkedHashMap<>(Map.of("background", true,
                "background_options", Map.of("completion_window", "8h"))));
        when(transport.exchange(eq("POST"), eq(model), eq("/v1/responses"), any(byte[].class), anyMap()))
                .thenReturn(body(200, """
                    {"object":"response","id":"resp_qa","background":true,"status":"queued","model":"gpt-6.1-terra"}
                    """));
        when(transport.exchange("GET", model, "/v1/responses/resp_qa", null, Map.of()))
                .thenReturn(body(200, """
                    {"object":"response","id":"resp_qa","status":"in_progress"}
                    """), body(200, """
                    {"object":"response","id":"resp_qa","status":"completed","model":"gpt-6.1-terra",
                     "background":true,"service_tier":"default","background_options":{"completion_window":"8h"},
                     "output":[{"type":"message","content":[{"type":"output_text","text":"OK"}]}],
                     "usage":{"input_tokens":34,"output_tokens":7,"total_tokens":41}}
                    """), body(404, "{}"));
        assertEquals("resp_qa", provider.chatSync(model, request).getProviderTaskId());
        assertFalse(provider.query(model, "resp_qa").getTerminalConfirmed());
        var completed = provider.query(model, "resp_qa");
        assertEquals("SUCCEEDED", completed.getStatus());
        assertEquals("OK", completed.getResultText());
        assertEquals("8h", completed.getUsage().get("openai_background_window"));
        assertEquals("8h", com.aid.media.provider.ProviderUsageSupport.actualUsage(completed.getUsage())
                .get("openai_background_window"));
        assertFalse(provider.query(model, "resp_qa").getQuerySuccessful());
        assertFalse(provider.query(model, "../resp_qa").getQuerySuccessful());
    }

    @Test
    void batchUploadsOneJsonlItemAndSettlesOnlyItsVerifiedResult() throws Exception {
        var transport = mock(TokenDanceTransport.class);
        var provider = new OpenAiResponsesTextProviderClient(transport);
        var model = model("gpt-6.2-sol");
        model.setBaseUrl("https://us.api.openai.com/v1");
        model.setApiKey("local-test-key");
        var request = new MediaTextGenerateRequest();
        request.setModelName(model.getModelCode());
        request.setPrompt("Reply OK.");
        request.setOptions(Map.of("openai_batch", true, "batch_options", Map.of("completion_window", "24h")));
        when(transport.exchangeMultipart(eq(model), eq("/v1/files"), any(byte[].class), anyString()))
                .thenAnswer(invocation -> {
                    String payload = new String(invocation.getArgument(2, byte[].class), StandardCharsets.UTF_8);
                    assertTrue(payload.contains("\r\n\r\nbatch\r\n"));
                    assertTrue(payload.contains("\"custom_id\":\"aid-text\""));
                    assertTrue(payload.contains("\"url\":\"/v1/responses\""));
                    return body(200, "{\"id\":\"file-qa\"}");
                });
        when(transport.exchange(eq("POST"), eq(model), eq("/v1/batches"), any(byte[].class)))
                .thenAnswer(invocation -> {
                    var payload = mapper.readTree(invocation.getArgument(3, byte[].class));
                    assertEquals("file-qa", payload.path("input_file_id").asText());
                    assertEquals("24h", payload.path("completion_window").asText());
                    return body(200, "{\"id\":\"batch_qa\",\"status\":\"validating\"}");
                });
        when(transport.exchange("GET", model, "/v1/batches/batch_qa", null, Map.of()))
                .thenReturn(body(200, "{\"id\":\"batch_qa\",\"status\":\"completed\",\"output_file_id\":\"file-result\"}"));
        when(transport.exchangeBounded("GET", model, "/v1/files/file-result/content", null, Map.of(), 8 * 1024 * 1024))
                .thenReturn(body(200, """
                    {"custom_id":"different","response":{"status_code":200,"body":{"status":"completed"}}}
                    {"custom_id":"aid-text","response":{"status_code":200,"body":{"status":"completed","output_text":"OK","usage":{"input_tokens":9,"output_tokens":2,"total_tokens":11}}}}
                    """));
        assertEquals("batch_qa", provider.chatSync(model, request).getProviderTaskId());
        var result = provider.query(model, "batch_qa");
        assertEquals("OK", result.getResultText());
        assertEquals("SUCCEEDED", result.getStatus());
        assertEquals(11, result.getUsage().get("total_tokens"));
        assertEquals("batch_regional", OpenAiResponsesProtocol.quotedTariff(model, request.getOptions()));
        assertEquals("batch_regional", OpenAiResponsesProtocol.settlementTariff("batch_regional", "default"));
    }

    @Test
    void cancellationNeedsAuthoritativeStatusAndKeepsTokenUsage() throws Exception {
        var transport = mock(TokenDanceTransport.class);
        var provider = new OpenAiResponsesTextProviderClient(transport);
        var model = model("gpt-6.2-sol");
        when(transport.exchange("POST", model, "/v1/responses/resp_qa/cancel", null, Map.of()))
                .thenReturn(body(404, "{}"), body(200, """
                    {"id":"resp_qa","background":true,"status":"cancelled","usage":{"input_tokens":5,"output_tokens":1,"total_tokens":6}}
                    """));
        assertFalse(provider.cancel(model, "resp_qa").getTerminalConfirmed());
        var cancelled = provider.cancel(model, "resp_qa");
        assertEquals("CANCELLED", cancelled.getStatus());
        assertTrue(cancelled.getTerminalConfirmed());
        assertEquals(6, cancelled.getUsage().get("total_tokens"));
    }

    @Test
    void continuationSendsOnlyTheVerifiedIdentityAndRegionUsesTheOfficialHost() throws Exception {
        var model = model("gpt-6.2-sol");
        model.setBaseUrl("https://eu.api.openai.com/v1");
        var request = new MediaTextGenerateRequest();
        request.setPrompt("Continue.");
        request.setOptions(Map.of("background", true, "openai_previous_task_id", "1",
                "background_options", Map.of("completion_window", "2h", "continuation_id", "client-scope")));
        assertThrows(ServiceException.class, () -> client.payload(model, request, false));
        request.setOpenAiOwnedPreviousResponseId("resp_prior");
        request.setOpenAiContinuationKey("verified-scope");
        var payload = mapper.readTree(client.payload(model, request, false));
        assertEquals("resp_prior", payload.path("previous_response_id").asText());
        assertEquals("verified-scope", payload.at("/background_options/continuation_id").asText());
        assertFalse(payload.has("openai_previous_task_id"));
        assertEquals("default_regional", OpenAiResponsesProtocol.quotedTariff(model, request.getOptions()));
        assertEquals("background_2h_regional", OpenAiResponsesProtocol.discountedTariff("default_regional", "2h"));
        model.setBaseUrl("https://eu.api.openai.com.example.invalid");
        assertEquals("default", OpenAiResponsesProtocol.quotedTariff(model, request.getOptions()));
    }

    @Test
    void metersSearchActionsWithoutChargingNavigationActionsOrDuplicates() throws Exception {
        var transport = mock(TokenDanceTransport.class);
        var provider = new OpenAiResponsesTextProviderClient(transport);
        var model = model("gpt-6.2-sol");
        model.setBaseUrl("https://api.openai.com");
        model.setApiKey("local-test-key");
        var request = new MediaTextGenerateRequest();
        request.setModelName(model.getModelCode());
        request.setPrompt("Read an official public source.");
        request.setOptions(Map.of("openai_web_search", Map.of("external_web_access", true), "max_tool_calls", 3));
        when(transport.exchange(eq("POST"), eq(model), eq("/v1/responses"), any(byte[].class), anyMap()))
                .thenAnswer(invocation -> {
                    var payload = mapper.readTree(invocation.getArgument(3, byte[].class));
                    assertEquals("web_search", payload.at("/tools/0/type").asText());
                    assertEquals(3, payload.path("max_tool_calls").asInt());
                    assertFalse(payload.has("openai_web_search"));
                    return body(200, """
                        {"id":"resp_search","status":"completed","model":"gpt-6.2-sol","output_text":"OK",
                         "output":[
                           {"id":"ws1","type":"web_search_call","action":{"type":"search"}},
                           {"id":"ws1","type":"web_search_call","action":{"type":"search"}},
                           {"id":"ws2","type":"web_search_call","action":{"type":"open_page"}}],
                         "usage":{"input_tokens":500,"output_tokens":2,"total_tokens":502}}
                        """);
                });
        assertEquals(1, provider.chatSync(model, request).getUsage().get(OpenAiResponsesProtocol.WEB_SEARCH_CALLS));
        assertEquals(3, com.aid.billing.util.BillingInputExtractor.fromTextRequest(request, model)
                .getParams().get("openAiWebSearchLimit"));
        request.setStream(true);
        assertThrows(ServiceException.class, () -> client.payload(model, request, true));
    }

    private static TokenDanceHttpResponse body(int status, String text) {
        return new TokenDanceHttpResponse(status, "application/json", text.getBytes(StandardCharsets.UTF_8), null);
    }

    private static AiModelConfigVo model(String id) {
        var model = new AiModelConfigVo();
        model.setProviderCode("openai");
        model.setModelCode(id);
        model.setRealModelCode(id);
        model.setProtocol(OpenAiResponsesProtocol.NAME);
        model.setCapabilityJson("""
                {"supportsReasoning":true,"defaultReasoningEnabled":true,"defaultReasoningLevel":"medium",
                 "contextWindowTokens":1050000,"maxInputTokens":922000,"maxOutputTokens":128000,
                 "outputTokenApiField":"max_output_tokens","reasoningApiStyle":"OPENAI",
                 "supportsJsonObject":true,"supportsJsonSchema":true,"supportsJsonSchemaStreaming":true}
                """);
        return model;
    }

    private static class TestClient extends OpenAiResponsesTextProviderClient {
        TestClient() { super(null); }

        String payload(AiModelConfigVo model, MediaTextGenerateRequest request, boolean streaming) {
            return buildBody(model, request, streaming);
        }
    }
}
