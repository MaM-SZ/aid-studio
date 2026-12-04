package com.aid.media.provider.impl;

import com.aid.domain.vo.AiModelConfigVo;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class VolcengineVideoQueryResponseTest {
    private final VolcengineVideoProviderClient client = new VolcengineVideoProviderClient();
    private final AiModelConfigVo model = new AiModelConfigVo();

    @Test
    void runningTaskWithEmptyErrorRemainsInProgress() throws Exception {
        String raw = """
                {"id":"test-video","status":"running","error":""}
                """;

        var result = client.parseQueryResponse(model, raw, "test-video");

        assertTrue(result.getQuerySuccessful());
        assertFalse(result.getTerminalConfirmed());
        assertEquals("PROCESSING", result.getStatus());
        assertEquals("running", result.getProviderStatus());
        assertNull(result.getErrorMessage());
        assertEquals(raw, result.getRawResponse());
    }

    @Test
    void completedTaskWithEmptyErrorRetainsResultUrlAndUsage() throws Exception {
        String raw = """
                {"status":"succeeded","error":"","content":{"video_url":"https://example.test/video.mp4"},
                 "usage":{"completion_tokens":100,"total_tokens":120}}
                """;

        var result = client.parseQueryResponse(model, raw, "test-video");

        assertTrue(result.getQuerySuccessful());
        assertTrue(result.getTerminalConfirmed());
        assertEquals("SUCCEEDED", result.getStatus());
        assertEquals("https://example.test/video.mp4", result.getResultUrl());
        assertEquals(100, result.getCompletionTokens());
    }

    @Test
    void failedTaskRetainsStructuredProviderError() throws Exception {
        String raw = """
                {"status":"failed","error":{"code":"ProviderFailure","message":"Generation failed"}}
                """;

        var result = client.parseQueryResponse(model, raw, "test-video");

        assertTrue(result.getQuerySuccessful());
        assertTrue(result.getTerminalConfirmed());
        assertEquals("FAILED", result.getStatus());
        assertEquals("Generation failed", result.getErrorMessage());
    }
}
