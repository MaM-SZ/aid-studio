package com.aid.providerbalance.service;

import com.aid.aid.domain.ProviderBalanceDelivery;
import com.aid.aid.domain.ProviderBalanceRecipient;
import com.aid.aid.mapper.ProviderBalanceDeliveryMapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RedissonClient;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Component;

import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/** 按通知轮次和收件人持久化发送占位。 */
@Slf4j
@Component
@RequiredArgsConstructor
class ProviderBalanceDispatch {
    enum State { SENDING, SUCCESS, FAILED, UNKNOWN }

    record Outcome(State state, String messageId, String error) { }

    private final ProviderBalanceDeliveryMapper mapper;
    private final RedissonClient redisson;

    void withProviderLock(Long providerId, Runnable action) {
        var lock = redisson.getLock("provider_balance:delivery_lock:" + providerId);
        if (!lock.tryLock()) return;
        try {
            action.run();
        } finally {
            if (lock.isHeldByCurrentThread()) lock.unlock();
        }
    }

    Map<String, ProviderBalanceDelivery> find(List<ProviderBalanceRecipient> recipients, String prefix) {
        if (recipients.isEmpty()) return Map.of();
        return mapper.selectList(Wrappers.<ProviderBalanceDelivery>lambdaQuery()
                        .select(ProviderBalanceDelivery::getId, ProviderBalanceDelivery::getDedupKey,
                                ProviderBalanceDelivery::getStatus, ProviderBalanceDelivery::getAttemptedAt,
                                ProviderBalanceDelivery::getSucceededAt)
                        .in(ProviderBalanceDelivery::getDedupKey,
                                recipients.stream().map(recipient -> prefix + recipient.getId()).toList()))
                .stream().collect(Collectors.toMap(ProviderBalanceDelivery::getDedupKey, row -> row));
    }

    boolean isDue(ProviderBalanceDelivery existing, Integer retryMinutes) {
        return existing == null || State.FAILED.name().equals(existing.getStatus()) && retryMinutes != null
                && existing.getAttemptedAt().getTime() + Math.max(1, retryMinutes) * 60_000L <= System.currentTimeMillis();
    }

    State send(String key, ProviderBalanceDelivery existing, Long incidentId, Long providerId,
               ProviderBalanceRecipient recipient, String type, Integer retryMinutes,
               Runnable validate, Supplier<Outcome> sender) {
        Date now = new Date();
        Long id;
        if (existing == null) {
            ProviderBalanceDelivery claim = new ProviderBalanceDelivery();
            claim.setDedupKey(key);
            claim.setIncidentId(incidentId);
            claim.setProviderId(providerId);
            claim.setRecipientId(recipient.getId());
            claim.setChannel(recipient.getChannel());
            claim.setDeliveryType(type);
            claim.setStatus(State.SENDING.name());
            claim.setAttemptedAt(now);
            claim.setCreateBy("system");
            claim.setCreateTime(now);
            try {
                mapper.insert(claim);
            } catch (DuplicateKeyException ex) {
                return State.SENDING;
            }
            id = claim.getId();
        } else {
            State state = State.valueOf(existing.getStatus());
            if (!isDue(existing, retryMinutes)) return state;
            int claimed = mapper.update(null, Wrappers.<ProviderBalanceDelivery>lambdaUpdate()
                    .eq(ProviderBalanceDelivery::getId, existing.getId())
                    .eq(ProviderBalanceDelivery::getStatus, State.FAILED.name())
                    .eq(ProviderBalanceDelivery::getAttemptedAt, existing.getAttemptedAt())
                    .set(ProviderBalanceDelivery::getStatus, State.SENDING.name())
                    .set(ProviderBalanceDelivery::getAttemptedAt, now)
                    .set(ProviderBalanceDelivery::getErrorMessage, null)
                    .set(ProviderBalanceDelivery::getUpdateTime, now));
            if (claimed == 0) return State.SENDING;
            id = existing.getId();
        }
        try {
            validate.run();
        } catch (RuntimeException ex) {
            return finish(id, new Outcome(State.FAILED, null, "通知渠道未配置或不可用"));
        }
        Outcome outcome;
        try {
            outcome = sender.get();
        } catch (RuntimeException ex) {
            // 通道请求异常时无法判断对方是否已受理。
            log.warn("余额通知结果待核实: deliveryId={}, errorType={}", id, ex.getClass().getSimpleName());
            outcome = new Outcome(State.UNKNOWN, null, "未能确认渠道受理结果");
        }
        return finish(id, outcome);
    }

    private State finish(Long id, Outcome outcome) {
        Date now = new Date();
        mapper.update(null, Wrappers.<ProviderBalanceDelivery>lambdaUpdate()
                .eq(ProviderBalanceDelivery::getId, id)
                .eq(ProviderBalanceDelivery::getStatus, State.SENDING.name())
                .set(ProviderBalanceDelivery::getStatus, outcome.state().name())
                .set(ProviderBalanceDelivery::getMessageId, bounded(outcome.messageId(), 128))
                .set(ProviderBalanceDelivery::getErrorMessage, bounded(outcome.error(), 300))
                .set(ProviderBalanceDelivery::getSucceededAt, outcome.state() == State.SUCCESS ? now : null)
                .set(ProviderBalanceDelivery::getUpdateBy, "system")
                .set(ProviderBalanceDelivery::getUpdateTime, now));
        return outcome.state();
    }

    private static String bounded(String value, int max) {
        if (value == null || value.length() <= max) return value;
        return value.substring(0, max);
    }
}
