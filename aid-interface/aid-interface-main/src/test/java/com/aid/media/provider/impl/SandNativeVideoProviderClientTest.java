package com.aid.media.provider.impl;

import com.aid.common.aid.oss.core.OssTemplate;
import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.dto.MediaVideoGenerateRequest;
import com.aid.media.dto.ReferenceAudioInput;
import com.aid.media.dto.ReferenceVideoInput;
import com.aid.media.service.ModelResourceUrlSigner;
import com.alibaba.fastjson2.JSON;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SandNativeVideoProviderClientTest {
    private final OssTemplate storage = mock(OssTemplate.class);
    private final SandNativeVideoProviderClient client = new SandNativeVideoProviderClient(storage);

    @Test
    void serializesNativePartsAndDoesNotForwardMediaContext() {
        var request = generation("reference_to_video");
        request.setAudio(false);
        request.setOptions(Map.of("resolution", "1080P", "enhancePrompt", false, "seed", "4294967295",
                "referenceImages", List.of("asset://9223372036854775807"), "sbzVideoGenCtx", "local"));
        request.setResolvedReferenceVideos(List.of(new ReferenceVideoInput(1L, "https://assets.example/ref.mp4",
                2_000L, 4096L, 1920, 1080, null, "mp4")));
        var audio = new ReferenceAudioInput();
        audio.setSampleUrl("https://assets.example/audio.mp3?signature=example");
        audio.setDurationMs(2_000);
        request.setReferenceAudios(List.of(audio));

        client.validateRequest(model(), request);
        var json = JSON.parseObject(JSON.toJSONString(SandNativeVideoProviderClient.buildRequest(model(), request)));
        assertEquals("magi-2", json.getString("model"));
        assertEquals(4, json.getIntValue("duration"));
        assertEquals("16:9", json.getString("aspectRatio"));
        assertEquals("1080p", json.getString("resolution"));
        assertFalse(json.getBooleanValue("generateAudio"));
        assertFalse(json.getBooleanValue("enhancePrompt"));
        assertEquals(4_294_967_295L, json.getLongValue("seed"));
        var parts = json.getJSONArray("parts");
        assertEquals(4, parts.size());
        assertEquals("9223372036854775807", parts.getJSONObject(1).getJSONObject("image").getString("assetId"));
        assertEquals("reference_video", parts.getJSONObject(2).getString("type"));
        assertEquals("reference_audio", parts.getJSONObject(3).getString("type"));
        assertFalse(json.containsKey("ratio") || json.containsKey("content") || json.containsKey("sbzVideoGenCtx"));
    }

    @Test
    void validatesCanvasReferencesBeforeSigningAndRequiresDeliveryUrlsInThePayload() {
        String locator = "/upload/canvas/reference.png";
        String delivery = "https://assets.example/canvas/reference.png?signature=example";
        when(storage.isManagedResourceUrl(locator)).thenReturn(true);
        when(storage.getModelSignedUrl(locator)).thenReturn(delivery);

        var request = generation("reference_to_video");
        request.setOptions(Map.of("referenceImages", List.of(locator)));
        client.validateRequest(model(), request);
        assertEquals(List.of(locator), request.getOptions().get("referenceImages"));
        assertThrows(RuntimeException.class, () -> SandNativeVideoProviderClient.buildRequest(model(), request));

        new ModelResourceUrlSigner(storage).sign(request);
        var parts = JSON.parseObject(JSON.toJSONString(SandNativeVideoProviderClient.buildRequest(model(), request)))
                .getJSONArray("parts");
        assertEquals(delivery, parts.getJSONObject(1).getJSONObject("image").getString("url"));

        request.setOptions(Map.of("referenceImages", List.of("file:///unmanaged/reference.png")));
        assertThrows(RuntimeException.class, () -> client.validateRequest(model(), request));
    }

    @Test
    void keepsTheSubmissionIdEvenWhenAnErrorEnvelopeContainsIt() {
        assertEquals("37", SandNativeVideoProviderClient.parseSubmission(model(), 202, "{\"id\":\"37\"}", null)
                .getProviderTaskId());
        assertEquals("38", SandNativeVideoProviderClient.parseSubmission(model(), 503,
                "{\"code\":\"service_unavailable\",\"details\":{\"generation_id\":\"38\"}}", null)
                .getProviderTaskId());
        assertNull(SandNativeVideoProviderClient.parseSubmission(model(), 503, "{\"code\":\"internal_error\"}", null)
                .getConfirmedFailureCode());
        assertNull(SandNativeVideoProviderClient.parseSubmission(model(), 200, "<html></html>", null)
                .getProviderTaskId());
    }

    @Test
    void trustsOnlyTheRequestedTaskAndKeepsMissingOutputNonterminal() {
        var processing = SandNativeVideoProviderClient.parseQuery(model(), "37", "{\"id\":\"37\",\"status\":\"processing\"}");
        assertTrue(processing.getQuerySuccessful());
        assertFalse(processing.getTerminalConfirmed());
        var complete = SandNativeVideoProviderClient.parseQuery(model(), "37",
                "{\"id\":\"37\",\"status\":\"succeeded\",\"output\":{\"videoUrl\":\"https://assets.example/magi.mp4\"}}");
        assertEquals("SUCCEEDED", complete.getStatus());
        assertTrue(complete.getTerminalConfirmed());
        assertEquals("https://assets.example/magi.mp4", complete.getResultUrl());
        assertFalse(SandNativeVideoProviderClient.parseQuery(model(), "38",
                "{\"id\":\"37\",\"status\":\"canceled\"}").getTerminalConfirmed());
        assertFalse(SandNativeVideoProviderClient.parseQuery(model(), "37",
                "{\"id\":\"37\",\"status\":\"succeeded\",\"output\":null}").getTerminalConfirmed());
    }

    @Test
    void rejectsUnsupportedFrameRolesAndValidatesRequiredText() {
        assertThrows(RuntimeException.class, () -> client.validateRequest(model(), generation("image_to_video")));
        var request = generation("text_to_video");
        request.setPrompt("  ");
        client.validateRequest(model(), request, true);
        assertThrows(RuntimeException.class, () -> client.validateRequest(model(), request));
    }

    @Test
    void preservesTheRelayReceiptAndRejectsPathSegments() {
        String response = "{\"id\":\"task_RelayTicket\"}";
        assertNull(SandNativeVideoProviderClient.parseSubmission(model(), 202, response, null)
                .getProviderTaskId());
        var relay = model();
        relay.setOfficialRelayCredentialId(1L);
        assertEquals("task_RelayTicket", SandNativeVideoProviderClient.parseSubmission(relay, 202, response, null)
                .getProviderTaskId());
        assertNull(SandNativeVideoProviderClient.parseSubmission(relay, 202, "{\"id\":\"../other\"}", null)
                .getProviderTaskId());
    }

    private static MediaVideoGenerateRequest generation(String capability) {
        var request = new MediaVideoGenerateRequest();
        request.setPrompt("A blue cube slowly rotates.");
        request.setDurationSeconds(4);
        request.setAspectRatio("16:9");
        request.setCapabilityCode(capability);
        return request;
    }

    private static AiModelConfigVo model() {
        var config = new AiModelConfigVo();
        config.setProviderCode("sand_ai");
        config.setModelCode("magi-2");
        config.setRealModelCode("magi-2");
        config.setBaseUrl("https://api.sand.ai");
        config.setApiSuffix("/v2/generations");
        config.setTaskQuerySuffix("/v2/generations/%s");
        config.setApiKey("fixture-key");
        return config;
    }
}
