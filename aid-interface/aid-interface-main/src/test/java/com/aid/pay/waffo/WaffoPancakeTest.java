package com.aid.pay.waffo;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import com.aid.aid.domain.AidPayOrder;
import com.aid.common.constant.PayConstants;
import com.aid.common.core.domain.entity.SysUser;
import com.aid.common.exception.ServiceException;
import com.aid.core.service.ISysUserService;
import com.aid.pay.service.impl.AidPayOrderBussinessBussinessServiceImpl;
import com.aid.aid.service.IAidConfigService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.util.ReflectionTestUtils;

class WaffoPancakeTest {
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void prefillsTheOrderOwnersAccountEmailAndLetsTheBuyerEditIt() throws Exception {
        var body = checkoutRequest("  owner+receipts@example.com  ");
        assertEquals("owner+receipts@example.com", body.path("buyerEmail").asText());
        assertTrue(body.path("lockBuyerEmail").isBoolean());
        assertFalse(body.path("lockBuyerEmail").asBoolean());
    }

    @Test
    void omitsTheEmailFieldsWhenTheAccountHasNoUsableEmail() throws Exception {
        for (String email : new String[]{null, " ", "invalid-email"}) {
            var body = checkoutRequest(email);
            assertFalse(body.has("buyerEmail"));
            assertFalse(body.has("lockBuyerEmail"));
        }
    }

    private JsonNode checkoutRequest(String accountEmail) throws Exception {
        var keys = KeyPairGenerator.getInstance("RSA").generateKeyPair();
        var mapper = spy(new ObjectMapper());
        var env = new MockEnvironment()
                .withProperty("waffo.enabled", "true")
                .withProperty("waffo.mode", "prod")
                .withProperty("waffo.store-id", "STO_test")
                .withProperty("waffo.merchant-id", "MER_test")
                .withProperty("waffo.product-id", "PROD_test")
                .withProperty("waffo.private-key", Base64.getEncoder().encodeToString(keys.getPrivate().getEncoded()))
                .withProperty("waffo.webhook-public-key", Base64.getEncoder().encodeToString(keys.getPublic().getEncoded()));
        var settings = new WaffoSettings(mock(IAidConfigService.class), env);
        settings.refresh();
        settings.active().productVerifiedUntil = Instant.now().plusSeconds(60);
        var http = mock(HttpClient.class);
        var response = mock(HttpResponse.class);
        when(http.send(any(HttpRequest.class), any())).thenReturn(response);
        when(response.statusCode()).thenReturn(200);
        String checkoutUrl = "https://checkout.waffo.ai/store/checkout/cs_test";
        when(response.body()).thenReturn(("{\"data\":{\"checkoutUrl\":\"" + checkoutUrl + "\"}}").getBytes(StandardCharsets.UTF_8));
        var waffo = new WaffoPancake(mapper, settings, http);

        var orders = spy(new AidPayOrderBussinessBussinessServiceImpl());
        var users = mock(ISysUserService.class);
        var user = new SysUser();
        user.setEmail(accountEmail);
        when(users.selectUserById(7L)).thenReturn(user);
        ReflectionTestUtils.setField(orders, "waffoPancake", waffo);
        ReflectionTestUtils.setField(orders, "sysUserService", users);
        var order = new AidPayOrder();
        order.setOrderNo("R1");
        order.setUserId(7L);
        order.setPayChannel(PayConstants.CHANNEL_WAFFO);
        order.setPayStatus(PayConstants.STATUS_PENDING);
        order.setPayPrice(BigDecimal.TEN);
        order.setExpireTime(Date.from(Instant.now().plusSeconds(300)));
        doReturn(order).when(orders).getOrderByOrderNo("R1");
        assertThrows(ServiceException.class, () -> orders.repayOrder("R1", 8L));
        verifyNoInteractions(users, http);
        assertEquals(checkoutUrl, orders.repayOrder("R1", 7L).getCheckoutUrl());
        verify(users).selectUserById(7L);

        var payload = ArgumentCaptor.forClass(Object.class);
        verify(mapper).writeValueAsBytes(payload.capture());
        var request = ArgumentCaptor.forClass(HttpRequest.class);
        verify(http).send(request.capture(), any());
        assertEquals("aid-recharge-R1", request.getValue().headers().firstValue("X-Idempotency-Key").orElseThrow());
        return json.valueToTree(payload.getValue());
    }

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
