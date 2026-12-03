package com.aid.relay;

import com.aid.aid.domain.AidAiProvider;
import com.aid.aid.service.spi.ProviderUpstreamAccountOperationsExtension;
import com.aid.common.exception.ServiceException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** 将当前 Relay Key 的额度查询接入统一的供应商账户适配器。 */
@Component
@RequiredArgsConstructor
public class OfficialRelayAccountOperations implements ProviderUpstreamAccountOperationsExtension {
    private final OfficialRelayService relay;

    @Override
    public boolean supports(String providerCode) {
        return OfficialRelayService.CODE.equalsIgnoreCase(providerCode);
    }

    @Override
    public Map<String, Object> capabilities(AidAiProvider provider) {
        return Map.of("balance", true, "upstreamTasks", false, "balanceKind", "quota",
                "balanceUnit", "CNY/QUOTA", "balancePath", OfficialRelayService.USAGE_PATH, "balanceDelayNotice",
                "查询当前配置的 Relay Key。CNY 采用中转站的折算口径，QUOTA 为原始计费配额。");
    }

    @Override
    public Map<String, Object> balance(AidAiProvider provider, Long startTime, Long endTime, String resourcePackName) {
        OfficialRelayService.Usage usage = relay.usage(provider.getId());
        if (Boolean.TRUE.equals(usage.unlimited())) {
            return Map.of("unlimited", true);
        }
        if (usage.remaining() == null) {
            throw new ServiceException("Relay 未返回当前 Key 的剩余额度");
        }
        List<Map<String, Object>> amounts = new ArrayList<>(2);
        amounts.add(Map.of("currency", "QUOTA", "total_balance", usage.remaining()));
        BigDecimal remainingCny = usage.remaining().signum() == 0 ? BigDecimal.ZERO : usage.remainingCny();
        if (remainingCny != null) {
            amounts.add(Map.of("currency", "CNY", "total_balance", remainingCny));
        }
        return Map.of("unlimited", false, "balanceInfos", amounts);
    }
}
