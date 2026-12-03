package com.aid.relay;

import com.aid.common.exception.ServiceException;
import com.alibaba.fastjson2.JSON;
import java.math.BigDecimal;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class OfficialRelayConnectionTest {
    @Test
    void acceptsAWebsiteOrItsOpenAiEndpointAndRejectsCredentialsInTheAddress() {
        assertEquals("https://relay.example.com",
                OfficialRelayService.normalizeBaseUrl(" HTTPS://Relay.Example.com/v1/ "));
        assertThrows(ServiceException.class, () -> OfficialRelayService.normalizeBaseUrl("http://relay.example.com"));
        assertThrows(ServiceException.class, () -> OfficialRelayService.normalizeBaseUrl("https://user@relay.example.com"));
        assertThrows(ServiceException.class, () -> OfficialRelayService.normalizeBaseUrl("https://relay.example.com/?secret=x"));
    }

    @Test
    void convertsQuotaUsingTheConfiguredExchangeRateAndPreservesItsMeaning() {
        var usage = JSON.parseObject("{\"total_available\":50000000,\"total_used\":5014597}");
        var status = JSON.parseObject("{\"quota_per_unit\":500000,\"usd_exchange_rate\":1,\"quota_display_type\":\"CNY\"}");
        var summary = OfficialRelayService.usageSummary(usage, status);
        assertEquals("计费配额", summary.usageUnit());
        assertEquals(new BigDecimal("100.000000"), summary.remainingCny());
        assertEquals(new BigDecimal("10.029194"), summary.usedCny());
        assertNull(summary.totalCny());
        status.put("quota_display_type", "TOKENS");
        assertEquals("Token", OfficialRelayService.usageSummary(usage, status).usageUnit());
        assertNull(OfficialRelayService.usageSummary(usage, null).usedCny());
    }
}
