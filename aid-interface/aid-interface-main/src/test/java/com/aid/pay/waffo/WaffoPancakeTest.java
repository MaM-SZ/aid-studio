package com.aid.pay.waffo;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.time.Instant;
import java.util.Base64;
import org.junit.jupiter.api.Test;

class WaffoPancakeTest {
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void authenticatesTheRawBodyAndRejectsExpiredSignatures() throws Exception {
        var keys = KeyPairGenerator.getInstance("RSA").generateKeyPair();
        Instant now = Instant.parse("2026-12-05T02:00:00Z");
        byte[] body = "{\"eventType\":\"order.completed\",\"storeName\":\"充值\"}".getBytes(StandardCharsets.UTF_8);
        String timestamp = Long.toString(now.toEpochMilli());
        var signature = Signature.getInstance("SHA256withRSA");
        signature.initSign(keys.getPrivate());
        signature.update((timestamp + ".").getBytes(StandardCharsets.US_ASCII));
        signature.update(body);
        String header = "t=" + timestamp + ",v1=" + Base64.getEncoder().encodeToString(signature.sign());
        assertTrue(WaffoPancake.verified(body, header, keys.getPublic(), now));
        assertFalse(WaffoPancake.verified(new byte[]{0}, header, keys.getPublic(), now));
        assertFalse(WaffoPancake.verified(body, header, keys.getPublic(), now.plusSeconds(2701)));
        assertFalse(WaffoPancake.verified(body, header + ",t=" + timestamp, keys.getPublic(), now));
    }

    @Test
    void requiresSuccessfulPaymentFromConfiguredStoreAndMode() throws Exception {
        var event = json.readTree("""
                {"storeId":"STO_example","mode":"prod","eventType":"order.completed","data":{
                  "orderMerchantExternalId":"aid-recharge-R1","orderStatus":"completed","paymentStatus":"succeeded",
                  "currency":"CNY","chargedAmount":"12.50","paymentId":"PAY_example"}}
                """);
        var paid = WaffoPancake.completedPayment(event, "STO_example", "prod").orElseThrow();
        assertEquals(new BigDecimal("12.50"), paid.amount());
        assertEquals("R1", paid.orderNo());
        assertTrue(WaffoPancake.completedPayment(event, "STO_example", "test").isEmpty());
        assertTrue(WaffoPancake.completedPayment(event, "STO_other", "prod").isEmpty());
        var incorrect = (com.fasterxml.jackson.databind.node.ObjectNode) event.path("data");
        incorrect.put("orderMerchantExternalId", "R1");
        assertTrue(WaffoPancake.completedPayment(event, "STO_example", "prod").isEmpty());
        incorrect.put("orderMerchantExternalId", "aid-recharge-R1");
        incorrect.put("paymentStatus", "failed");
        assertTrue(WaffoPancake.completedPayment(event, "STO_example", "prod").isEmpty());
    }
}
