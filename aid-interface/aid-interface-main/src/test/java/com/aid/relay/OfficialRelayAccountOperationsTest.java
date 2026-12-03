package com.aid.relay;

import com.aid.aid.domain.AidAiProvider;
import com.aid.common.exception.ServiceException;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OfficialRelayAccountOperationsTest {
    private final OfficialRelayService relay = mock(OfficialRelayService.class);
    private final OfficialRelayAccountOperations operations = new OfficialRelayAccountOperations(relay);
    private final AidAiProvider provider = new AidAiProvider();

    @Test
    void advertisesCapabilityForRelayOnlyUsingItsRegisteredAdapter() {
        assertTrue(operations.supports(OfficialRelayService.CODE));
        assertFalse(operations.supports("another-provider"));
        assertEquals(true, operations.balanceCapabilities(provider).get("balance"));
        assertEquals("CNY/QUOTA", operations.balanceCapabilities(provider).get("balanceUnit"));
    }

    @Test
    void reportsBothNativeQuotaAndConvertedAmountForTheActiveProvider() {
        provider.setId(17L);
        when(relay.usage(17L)).thenReturn(usage(false, new BigDecimal("42"), new BigDecimal("1.75")));
        assertEquals(List.of(Map.of("currency", "QUOTA", "total_balance", new BigDecimal("42")),
                        Map.of("currency", "CNY", "total_balance", new BigDecimal("1.75"))),
                operations.balance(provider, null, null, null).get("balanceInfos"));
        verify(relay).usage(17L);
    }

    @Test
    void preservesExplicitZeroEvenWhenConversionIsUnavailable() {
        provider.setId(17L);
        when(relay.usage(17L)).thenReturn(usage(false, BigDecimal.ZERO, null));
        Map<String, Object> balance = operations.balance(provider, null, null, null);
        assertEquals(false, balance.get("unlimited"));
        assertEquals(List.of(Map.of("currency", "QUOTA", "total_balance", BigDecimal.ZERO),
                        Map.of("currency", "CNY", "total_balance", BigDecimal.ZERO)),
                balance.get("balanceInfos"));
    }

    @Test
    void unlimitedDoesNotTreatUpstreamZeroAsExhausted() {
        provider.setId(17L);
        when(relay.usage(17L)).thenReturn(usage(true, BigDecimal.ZERO, BigDecimal.ZERO));
        assertEquals(Map.of("unlimited", true), operations.balance(provider, null, null, null));
    }

    @Test
    void failuresAndIncompleteQuotaNeverBecomeZero() {
        provider.setId(17L);
        when(relay.usage(17L)).thenThrow(new ServiceException("查询失败"))
                .thenReturn(usage(false, null, null))
                .thenReturn(usage(false, BigDecimal.TEN, null));
        assertThrows(ServiceException.class, () -> operations.balance(provider, null, null, null));
        assertThrows(ServiceException.class, () -> operations.balance(provider, null, null, null));
        assertEquals(List.of(Map.of("currency", "QUOTA", "total_balance", BigDecimal.TEN)),
                operations.balance(provider, null, null, null).get("balanceInfos"));
    }

    private static OfficialRelayService.Usage usage(boolean unlimited, BigDecimal remaining, BigDecimal remainingCny) {
        return new OfficialRelayService.Usage(unlimited, remaining, null, null,
                "计费配额", remainingCny, null, null);
    }
}
