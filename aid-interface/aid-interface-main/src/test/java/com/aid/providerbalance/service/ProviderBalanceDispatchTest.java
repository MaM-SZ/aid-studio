package com.aid.providerbalance.service;

import com.aid.aid.domain.ProviderBalanceDelivery;
import com.aid.aid.domain.ProviderBalanceRecipient;
import com.aid.aid.mapper.ProviderBalanceDeliveryMapper;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.redisson.api.RedissonClient;
import org.springframework.dao.DuplicateKeyException;

import java.util.Date;
import java.util.function.Supplier;

import static com.aid.providerbalance.service.ProviderBalanceDispatch.State.*;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.*;

class ProviderBalanceDispatchTest {
    private final ProviderBalanceDeliveryMapper mapper = mock(ProviderBalanceDeliveryMapper.class);
    private final ProviderBalanceDispatch dispatch = new ProviderBalanceDispatch(mapper, mock(RedissonClient.class));

    @BeforeAll
    static void registerDeliveryMapping() {
        var assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "provider-balance-test");
        assistant.setCurrentNamespace(ProviderBalanceDeliveryMapper.class.getName());
        TableInfoHelper.initTableInfo(assistant, ProviderBalanceDelivery.class);
    }

    @Test
    void preparesPersistentRecordBeforeCallingChannel() {
        @SuppressWarnings("unchecked")
        Supplier<ProviderBalanceDispatch.Outcome> channel = mock(Supplier.class);
        when(channel.get()).thenReturn(new ProviderBalanceDispatch.Outcome(SUCCESS, "channel-id", null));
        assertEquals(SUCCESS, dispatch.send("ALERT:1:1:2", null, 1L, 3L, recipient(), "ALERT", 1, () -> {}, channel));
        var order = inOrder(mapper, channel);
        order.verify(mapper).insert(any(ProviderBalanceDelivery.class));
        order.verify(channel).get();
        order.verify(mapper).update(isNull(), any());
    }

    @Test
    void competingInsertDoesNotSendAnotherMessage() {
        when(mapper.insert(any(ProviderBalanceDelivery.class))).thenThrow(new DuplicateKeyException("duplicate"));
        assertEquals(SENDING, dispatch.send("ALERT:1:1:2", null, 1L, 3L, recipient(), "ALERT", 1, () -> {},
                () -> { throw new AssertionError("Duplicate delivery was attempted"); }));
    }

    @Test
    void timeoutDoesNotResendSameRound() {
        assertEquals(UNKNOWN, dispatch.send("ALERT:1:1:2", null, 1L, 3L, recipient(), "ALERT", 1, () -> {},
                () -> { throw new IllegalStateException("timeout"); }));
        ProviderBalanceDelivery existing = delivery(UNKNOWN.name(), new Date(0));
        assertEquals(UNKNOWN, dispatch.send("ALERT:1:1:2", existing, 1L, 3L, recipient(), "ALERT", 1, () -> {},
                () -> { throw new AssertionError("Delivery with unknown outcome was resent"); }));
    }

    @Test
    void retriesOnlyTheDefiniteFailureAfterClaimingItAgain() {
        ProviderBalanceDelivery failed = delivery(FAILED.name(), new Date(0));
        when(mapper.update(isNull(), any())).thenReturn(1);
        assertEquals(SUCCESS, dispatch.send("ALERT:1:1:2", failed, 1L, 3L, recipient(), "ALERT", 1, () -> {},
                () -> new ProviderBalanceDispatch.Outcome(SUCCESS, "retry-id", null)));
        verify(mapper, times(2)).update(isNull(), any());
        verify(mapper, never()).insert(any(ProviderBalanceDelivery.class));
    }

    private static ProviderBalanceDelivery delivery(String status, Date attemptedAt) {
        var result = new ProviderBalanceDelivery();
        result.setId(9L);
        result.setStatus(status);
        result.setAttemptedAt(attemptedAt);
        return result;
    }

    private static ProviderBalanceRecipient recipient() {
        var recipient = new ProviderBalanceRecipient();
        recipient.setId(2L);
        recipient.setChannel("EMAIL");
        return recipient;
    }
}
