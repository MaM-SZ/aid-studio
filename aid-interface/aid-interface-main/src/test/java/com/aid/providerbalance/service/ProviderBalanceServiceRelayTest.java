package com.aid.providerbalance.service;

import com.aid.aid.domain.ProviderBalanceConfig;
import com.aid.aid.domain.ProviderBalanceIncident;
import com.aid.aid.domain.ProviderBalanceSnapshot;
import com.aid.aid.domain.ProviderCostLedger;
import com.aid.aid.domain.media.AidMediaTask;
import com.aid.aid.mapper.AidMediaTaskMapper;
import com.aid.aid.mapper.ProviderCostLedgerMapper;
import com.aid.aid.mapper.ProviderBalanceConfigMapper;
import com.aid.aid.mapper.ProviderBalanceIncidentMapper;
import com.aid.aid.mapper.ProviderBalanceSnapshotMapper;
import com.aid.aid.service.IAidConfigService;
import com.aid.aid.service.IProviderUpstreamOperationsService;
import com.aid.common.core.redis.RedisCache;
import com.aid.common.exception.ServiceException;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class ProviderBalanceServiceRelayTest {
    @Mock private ProviderBalanceConfigMapper configs;
    @Mock private AidMediaTaskMapper tasks;
    @Mock private ProviderCostLedgerMapper ledger;
    @Mock private ProviderBalanceSnapshotMapper snapshots;
    @Mock private ProviderBalanceIncidentMapper incidents;
    @Mock private IProviderUpstreamOperationsService upstream;
    @Mock private IAidConfigService settings;
    @Mock private RedisCache redis;
    @Mock private ProviderBalanceDispatch dispatch;
    @Mock private TransactionTemplate transactions;
    @InjectMocks private ProviderBalanceService service;

    private ProviderBalanceConfig config;

    @BeforeEach
    void setup() {
        MockitoAnnotations.openMocks(this);
        var mapper = new MapperBuilderAssistant(new MybatisConfiguration(), "relay-balance-test");
        mapper.setCurrentNamespace("relay-balance-test");
        TableInfoHelper.initTableInfo(mapper, ProviderBalanceConfig.class);
        TableInfoHelper.initTableInfo(mapper, ProviderBalanceIncident.class);
        config = new ProviderBalanceConfig();
        config.setId(1L);
        config.setProviderId(17L);
        config.setEnabled(1);
        config.setNotificationEnabled(1);
        config.setConfirmCount(1);
        config.setCriticalThreshold(BigDecimal.ONE);
        config.setWarningThreshold(BigDecimal.TEN);
        config.setCurrency("CNY");
        when(configs.selectOne(any())).thenReturn(config);
        when(settings.getConfigValue("provider_balance", "settings")).thenReturn("{\"enabled\":true}");
        when(redis.setCacheObjectIfAbsent(anyString(), anyString(), anyLong(), eq(TimeUnit.SECONDS))).thenReturn(true);
        when(upstream.capabilities(17L)).thenReturn(Map.of("balance", true, "balanceUnit", "CNY/QUOTA"));
        when(transactions.execute(any())).thenAnswer(inv -> {
            TransactionCallback<?> transaction = inv.getArgument(0);
            return transaction.doInTransaction(new SimpleTransactionStatus());
        });
    }

    @Test
    void disabledProviderDoesNotQueryOrRecordSnapshots() {
        config.setNotificationEnabled(0);
        assertTrue(assertThrows(ServiceException.class, () -> service.checkProvider(17L)).getMessage().contains("暂停"));
        verifyNoInteractions(upstream, snapshots, incidents);
    }

    @Test
    void switchingOffWhileAnUpstreamRequestCompletesDiscardsItsResult() {
        when(upstream.balance(17L, null, null, null)).thenAnswer(call -> {
            config.setNotificationEnabled(0);
            return Map.of("unlimited", true);
        });
        assertThrows(ServiceException.class, () -> service.checkProvider(17L));
        verifyNoInteractions(snapshots, incidents);
    }

    @Test
    void unlimitedAndZeroProduceDifferentStates() {
        when(upstream.balance(17L, null, null, null)).thenReturn(Map.of("unlimited", true))
                .thenReturn(Map.of("unit", "CNY", "balance", BigDecimal.ZERO));
        Map<String, Object> unlimited = service.checkProvider(17L);
        assertEquals("API_UNLIMITED", unlimited.get("source"));
        assertEquals(true, unlimited.get("unlimited"));
        assertNull(unlimited.get("balance"));
        verify(incidents, never()).insert(any(ProviderBalanceIncident.class));

        Map<String, Object> zero = service.checkProvider(17L);
        assertEquals("API", zero.get("source"));
        assertEquals(BigDecimal.ZERO, zero.get("balance"));
        assertEquals("CRITICAL", zero.get("status"));
        assertEquals(false, zero.get("unlimited"));
        verify(incidents).insert(any(ProviderBalanceIncident.class));
    }

    @Test
    void failedUpstreamCheckLeavesNoBalanceAndRecordsAnUnavailableSnapshot() {
        config.setManualBalanceAmount(new BigDecimal("1000"));
        config.setManualBalanceAt(new Date(1000L));
        when(upstream.balance(17L, null, null, null)).thenThrow(new ServiceException("上游查询失败"));
        Map<String, Object> result = service.checkProvider(17L);
        assertNull(result.get("source"));
        assertNull(result.get("balance"));
        assertFalse((Boolean) result.get("unlimited"));
        assertEquals("上游查询失败", result.get("queryError"));
        var snapshot = ArgumentCaptor.forClass(ProviderBalanceSnapshot.class);
        verify(snapshots).insert(snapshot.capture());
        assertEquals("UNAVAILABLE", snapshot.getValue().getStatus());
        verifyNoInteractions(ledger, tasks);
    }

    @Test
    void manualBalanceUsesOnlyDeltasAfterTheRecordedBaseline() {
        Date baseline = new Date(1000L);
        config.setManualBalanceAmount(new BigDecimal("1000"));
        config.setManualBalanceAt(baseline);
        when(upstream.capabilities(17L)).thenReturn(Map.of("balance", false));
        when(tasks.selectUnledgeredProviderCosts(17L, baseline, 201)).thenReturn(List.of());
        when(ledger.sumBalanceDelta(17L, "CNY", baseline)).thenReturn(new BigDecimal("-2.75"));
        Map<String, Object> result = service.checkProvider(17L);
        assertEquals("SIMULATED", result.get("source"));
        assertEquals(new BigDecimal("997.25"), result.get("balance"));
        verify(upstream, never()).balance(17L, null, null, null);
    }

    @Test
    void missingManualBalanceNeverBecomesZeroOrTriggersAnAlert() {
        when(upstream.capabilities(17L)).thenReturn(Map.of("balance", false));
        Map<String, Object> result = service.checkProvider(17L);
        assertNull(result.get("balance"));
        assertNull(result.get("source"));
        verifyNoInteractions(snapshots, incidents, ledger, tasks);
    }
    @Test
    void thirdConsecutiveOfficialFailurePausesOnlyThatSupplier() {
        when(upstream.balance(17L, null, null, null)).thenThrow(new ServiceException("上游查询失败"));
        assertEquals(false, service.checkProvider(17L).get("officialPaused"));
        assertEquals(false, service.checkProvider(17L).get("officialPaused"));
        assertEquals(true, service.checkProvider(17L).get("officialPaused"));
        assertEquals(3, config.getOfficialFailureCount());
        assertTrue(assertThrows(ServiceException.class, () -> service.checkProvider(17L)).getMessage().contains("恢复查询"));
        verify(upstream, times(3)).balance(17L, null, null, null);
        verify(snapshots, times(3)).insert(any(ProviderBalanceSnapshot.class));
        verifyNoInteractions(ledger, tasks);
    }

    @Test
    void successfulOfficialCheckResetsConsecutiveFailures() {
        when(upstream.balance(17L, null, null, null))
                .thenThrow(new ServiceException("上游查询失败"))
                .thenReturn(Map.of("unlimited", true))
                .thenThrow(new ServiceException("上游查询失败"));
        assertEquals(1, service.checkProvider(17L).get("officialFailureCount"));
        assertEquals(0, service.checkProvider(17L).get("officialFailureCount"));
        assertEquals(1, service.checkProvider(17L).get("officialFailureCount"));
    }

    @Test
    void manualSpendUsesConfirmedProviderCostAndSkipsUnverifiedTokenEstimates() {
        Date baseline = new Date(1000L);
        config.setManualBalanceAmount(new BigDecimal("1000"));
        config.setManualBalanceAt(baseline);
        when(upstream.capabilities(17L)).thenReturn(Map.of("balance", false));
        AidMediaTask confirmed = settledTask(1L,
                "{\"meterType\":\"TOKEN\",\"providerActualCostCny\":2.75,\"actualAmount\":275}");
        AidMediaTask unverified = settledTask(2L,
                "{\"meterType\":\"TOKEN\",\"baseAmount\":30,\"actualAmount\":3000}");
        when(tasks.selectUnledgeredProviderCosts(17L, baseline, 201)).thenReturn(List.of(confirmed, unverified));
        service.checkProvider(17L);
        var entry = ArgumentCaptor.forClass(ProviderCostLedger.class);
        verify(ledger, times(2)).insert(entry.capture());
        assertEquals(new BigDecimal("-2.75"), entry.getAllValues().get(0).getBalanceDelta());
        assertEquals("EXACT", entry.getAllValues().get(0).getPrecisionType());
        assertEquals(BigDecimal.ZERO, entry.getAllValues().get(1).getBalanceDelta());
        assertEquals("UNVERIFIED", entry.getAllValues().get(1).getPrecisionType());
    }

    private AidMediaTask settledTask(Long id, String snapshot) {
        AidMediaTask task = new AidMediaTask();
        task.setId(id);
        task.setStatus("SUCCEEDED");
        task.setBillingSnapshotJson(snapshot);
        task.setTerminalTime(new Date(2000L));
        return task;
    }

}
