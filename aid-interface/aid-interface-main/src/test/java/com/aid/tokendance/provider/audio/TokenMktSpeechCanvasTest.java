package com.aid.tokendance.provider.audio;

import com.aid.aid.domain.AidAiModel;
import com.aid.billing.util.BillingInputExtractor;
import com.aid.common.exception.ServiceException;
import com.aid.media.dto.OfficialAudioGenerateRequest;
import com.aid.media.provider.ProviderSubmitResult;
import com.aid.media.provider.audio.OfficialAudioClientContract;
import com.aid.domain.vo.AiModelConfigVo;
import com.aid.tokendance.provider.common.DefaultTokenDanceTransport;
import org.junit.jupiter.api.Test;
import org.redisson.api.RedissonClient;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class TokenMktSpeechCanvasTest {
    private static final String MODEL = "seed-tts-2.0";
    private static final String PROTOCOL = "tokendance:ark:tts";
    private static final String PATH = "/volcengine-voice/api/v3/tts/unidirectional/sse";
    private static final String SPEAKER = "zh_female_vv_uranus_bigtts";
    private final TokenDanceAudioProviderClient provider = new TokenDanceAudioProviderClient(null, null, null);

    @Test
    void canvasAdvertisesPlainTextAudioFormForTheVerifiedRoute() {
        var model = new AidAiModel();
        model.setModelType("audio");
        model.setRealModelCode(MODEL);
        model.setProtocol(PROTOCOL);
        model.setApiSuffix(PATH);
        model.setCapabilityJson("{}");
        var forms = new OfficialAudioClientContract(null);
        var form = forms.describe(model);
        assertNotNull(form);
        assertEquals("text", form.get("promptPath"));
        assertEquals("audio", form.get("resultKind"));
        model.setApiSuffix("/other/tts");
        assertNull(forms.describe(model));
    }

    @Test
    void canvasTextUsesTheExistingSpeechRequestAndCharacterBilling() {
        var request = invocation(Map.of("text", "  你好世界  ")).toInternal(1L);
        var config = route();
        provider.validate(config, request, false);
        provider.validate(config, request, true);
        assertEquals("你好世界", request.getTtsText());
        assertEquals(SPEAKER, request.getVoiceCode());
        assertEquals("mp3", request.getAudioFormat());
        assertEquals(4, BillingInputExtractor.fromAudioRequest(request).getParams().get("chars"));
        var params = (Map<?, ?>) TokenDanceAudioPayloads.ark(config, request).get("req_params");
        assertEquals("你好世界", params.get("text"));
        assertEquals(SPEAKER, params.get("speaker"));
    }

    @Test
    void unrelatedParametersAndBlankTextAreRejected() {
        assertThrows(ServiceException.class, () -> provider.validate(route(),
                invocation(Map.of("text", "  ")).toInternal(1L), false));
        assertThrows(ServiceException.class, () -> provider.validate(route(),
                invocation(Map.of("text", "你好", "speaker", "other")).toInternal(1L), false));
    }

    @Test
    void acceptsOnlyTheVerifiedTokenMktEndpointAndKeysRecoveryByDedicatedRevision() {
        var config = route();
        config.setProviderId(42L);
        config.setCredentialVersion(null);
        config.setDedicatedConnectionRevision(2L);
        config.setBaseUrl("https://ai.tokenmkt.cc");
        config.setApiKey("test-token");
        var transport = new DefaultTokenDanceTransport();
        assertDoesNotThrow(() -> transport.validateConfiguration(config, PATH, Map.of()));
        assertThrows(IllegalArgumentException.class, () -> transport.validateConfiguration(config, "/other", Map.of()));
        var store = new TokenDanceAudioRecoveryStore(mock(RedissonClient.class));
        var request = invocation(Map.of("text", "你好世界")).toInternal(1L);
        String first = ReflectionTestUtils.invokeMethod(store, "recoveryKey", config, request, null);
        config.setDedicatedConnectionRevision(3L);
        String second = ReflectionTestUtils.invokeMethod(store, "recoveryKey", config, request, null);
        assertNotNull(first);
        assertNotEquals(first, second);
        config.setBaseUrl("https://other.example");
        assertThrows(IllegalArgumentException.class, () -> transport.validateConfiguration(config, PATH, Map.of()));
    }

    @Test
    void exposesPersistedSpeechAsAnAudioResultForTheCanvas() {
        var config = route();
        config.setBaseUrl("https://ai.tokenmkt.cc");
        config.setDedicatedConnectionRevision(2L);
        var request = invocation(Map.of("text", "你好世界")).toInternal(1L);
        var recovery = mock(TokenDanceAudioRecoveryStore.class);
        var speech = new TokenDanceAudioProviderClient(null, null, recovery);
        speech.validate(config, request, true);
        var stored = ProviderSubmitResult.builder().ossUrl("https://storage.example/speech.mp3")
                .audioDurationMs(1280L).usage(Map.of("usage_characters", 4L)).build();
        when(recovery.recoverOrGenerate(eq(config), eq(request), isNull(), any())).thenReturn(stored);

        var result = speech.submit(config, request);

        assertNotNull(result.getAudioOutputs());
        assertEquals(1, result.getAudioOutputs().size());
        var output = result.getAudioOutputs().get(0);
        assertEquals(result.getOssUrl(), output.getUrl());
        assertEquals("AUDIO", output.getMediaType());
        assertEquals("main", output.getRole());
        assertEquals("audio/mpeg", output.getContentType());
        assertEquals(1280L, output.getDurationMs());
        assertTrue(output.getPersisted());
        assertEquals(Map.of("usage_characters", 4L), result.getUsage());
    }

    private OfficialAudioGenerateRequest invocation(Map<String, Object> options) {
        var request = new OfficialAudioGenerateRequest();
        request.setModelCode(MODEL);
        request.setCapabilityCode("audio");
        request.setParameters(options);
        return request;
    }

    private AiModelConfigVo route() {
        var config = new AiModelConfigVo();
        config.setRealModelCode(MODEL);
        config.setProviderCode("tokenmkt");
        config.setProtocol(PROTOCOL);
        config.setApiSuffix(PATH);
        return config;
    }
}
