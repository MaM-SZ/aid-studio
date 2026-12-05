package com.aid.pay.waffo;

import com.aid.aid.service.IAidConfigService;
import com.aid.common.exception.ServiceException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class WaffoSettingsTest {
    private final IAidConfigService configs = mock(IAidConfigService.class);
    private final Map<String, String> stored = new HashMap<>();

    @Test
    void appliesSavedOverridesOnlyOnRefreshAndKeepsDisabledCheckoutSeparateFromWebhooks() throws Exception {
        KeyPair oldKeys = KeyPairGenerator.getInstance("RSA").generateKeyPair();
        KeyPair newKeys = KeyPairGenerator.getInstance("RSA").generateKeyPair();
        WaffoSettings settings = settings(oldKeys);
        WaffoPancake waffo = new WaffoPancake(new ObjectMapper(), settings);
        byte[] event = """
                {"storeId":"STO_example","mode":"prod","eventType":"order.completed","data":{
                  "orderMerchantExternalId":"aid-recharge-R1","orderStatus":"completed","paymentStatus":"succeeded",
                  "currency":"CNY","chargedAmount":"12.50","paymentId":"PAY_example"}}
                """.getBytes(StandardCharsets.UTF_8);
        String oldSignature = sign(event, oldKeys);
        String newSignature = sign(event, newKeys);

        settings.save(Map.of("enabled", "false", "webhookPublicKey", encoded(newKeys.getPublic().getEncoded())));
        assertTrue(waffo.isEnabled());
        assertEquals("false", settings.savedValues().get("enabled"));
        assertEquals("true", settings.currentValues().get("enabled"));
        assertEquals("R1", waffo.webhookPayment(event, oldSignature).orElseThrow().orderNo());

        settings.refresh();
        assertFalse(waffo.isEnabled());
        assertThrows(SecurityException.class, () -> waffo.webhookPayment(event, oldSignature));
        assertEquals("R1", waffo.webhookPayment(event, newSignature).orElseThrow().orderNo());
        assertEquals("STO_example", settings.currentValues().get("storeId"));
        assertEquals("******", settings.currentValues().get("privateKey"));
        assertEquals("******", settings.savedValues().get("webhookPublicKey"));

        WaffoSettings restarted = settings(oldKeys);
        assertFalse(restarted.active().isEnabled());
        assertEquals("R1", new WaffoPancake(new ObjectMapper(), restarted)
                .webhookPayment(event, newSignature).orElseThrow().orderNo());
    }

    @Test
    void invalidOverridesDoNotReplaceTheActiveConfiguration() throws Exception {
        WaffoSettings settings = settings(KeyPairGenerator.getInstance("RSA").generateKeyPair());
        var active = settings.active();

        assertThrows(ServiceException.class, () -> settings.save(Map.of("mode", "test")));
        assertThrows(ServiceException.class, () -> settings.save(Map.of("privateKey", "******")));
        assertTrue(stored.isEmpty());

        stored.put("privateKey", "broken-key");
        assertThrows(ServiceException.class, settings::refresh);
        assertSame(active, settings.active());
        assertTrue(settings.active().isEnabled());
    }

    private WaffoSettings settings(KeyPair keys) {
        when(configs.getConfigValuesOrEmpty("waffo")).thenAnswer(invocation -> Map.copyOf(stored));
        doAnswer(invocation -> {
            stored.put(invocation.getArgument(1), invocation.getArgument(2));
            return null;
        }).when(configs).upsertConfigValue(eq("waffo"), anyString(), anyString());
        var env = new MockEnvironment()
                .withProperty("waffo.enabled", "true")
                .withProperty("waffo.mode", "prod")
                .withProperty("waffo.store-id", "STO_example")
                .withProperty("waffo.merchant-id", "MER_example")
                .withProperty("waffo.product-id", "PROD_example")
                .withProperty("waffo.private-key", encoded(keys.getPrivate().getEncoded()))
                .withProperty("waffo.webhook-public-key", encoded(keys.getPublic().getEncoded()));
        WaffoSettings settings = new WaffoSettings(configs, env);
        settings.initialize();
        return settings;
    }

    private static String sign(byte[] event, KeyPair keys) throws Exception {
        String timestamp = Long.toString(Instant.now().toEpochMilli());
        var signature = Signature.getInstance("SHA256withRSA");
        signature.initSign(keys.getPrivate());
        signature.update((timestamp + ".").getBytes(StandardCharsets.US_ASCII));
        signature.update(event);
        return "t=" + timestamp + ",v1=" + encoded(signature.sign());
    }

    private static String encoded(byte[] bytes) {
        return Base64.getEncoder().encodeToString(bytes);
    }
}
