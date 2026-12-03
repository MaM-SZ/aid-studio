package com.aid.config.test;

import java.util.HashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.aid.aid.service.IAidConfigService;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class TestPayloadSecretResolverTest {

    private final IAidConfigService config = mock(IAidConfigService.class);
    private final TestPayloadSecretResolver resolver = new TestPayloadSecretResolver(config);

    @Test
    void resolvesOmittedFieldsAndBothDisplayFormats() {
        when(config.getConfigValue("oss", "cosSecretId")).thenReturn("TEST-COS-KEY-ID");
        when(config.getConfigValue("oss", "cosSecretKey")).thenReturn("demo-secret-value");
        for (String submitted : new String[]{null, "********", "demo****alue"}) {
            Map<String, Object> payload = cosPayload();
            if (submitted != null) {
                payload.put("cosSecretKey", submitted);
            }
            resolver.restoreMaskedSecrets("oss", payload);
            assertEquals("TEST-COS-KEY-ID", payload.get("cosSecretId"));
            assertEquals("demo-secret-value", payload.get("cosSecretKey"));
            assertFalse(payload.containsKey("accessKeyId"));
        }
    }

    @Test
    void usesNewValuesWithoutReadingStoredCredentials() {
        Map<String, Object> payload = cosPayload();
        payload.put("cosSecretId", "new-id");
        payload.put("cosSecretKey", "new-key");
        resolver.restoreMaskedSecrets("oss", payload);
        assertEquals("new-id", payload.get("cosSecretId"));
        assertEquals("new-key", payload.get("cosSecretKey"));
        verifyNoInteractions(config);
    }

    @Test
    void missingStoredCredentialAndReadFailureNeverForwardPlaceholders() {
        when(config.getConfigValue("oss", "cosSecretKey")).thenThrow(new IllegalStateException("database unavailable"));
        Map<String, Object> payload = cosPayload();
        payload.put("cosSecretId", "********");
        payload.put("cosSecretKey", "********");
        resolver.restoreMaskedSecrets("oss", payload);
        assertFalse(payload.containsKey("cosSecretId"));
        assertFalse(payload.containsKey("cosSecretKey"));
    }

    @Test
    void staleLegacyMaskAndInvalidValueDoNotReplaceAStoredCredential() {
        when(config.getConfigValue("oss", "cosSecretId")).thenReturn("TEST-COS-KEY-ID");
        when(config.getConfigValue("oss", "cosSecretKey")).thenReturn("demo-secret-value");
        Map<String, Object> payload = cosPayload();
        payload.put("cosSecretId", "OLDI****ALUE");
        payload.put("cosSecretKey", 123);
        resolver.restoreMaskedSecrets("oss", payload);
        assertFalse(payload.containsKey("cosSecretId"));
        assertFalse(payload.containsKey("cosSecretKey"));
    }

    @Test
    void localModeDoesNotLoadCloudCredentials() {
        resolver.restoreMaskedSecrets("oss", new HashMap<>(Map.of("uploadMode", "local")));
        verifyNoInteractions(config);
    }

    private Map<String, Object> cosPayload() {
        return new HashMap<>(Map.of("uploadMode", "cos"));
    }
}
