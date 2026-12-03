package com.aid.aid.service.spi;

import com.aid.aid.domain.AidAiProvider;

import java.util.Map;

/** 可插拔的供应商账户查询扩展。 */
public interface ProviderUpstreamAccountOperationsExtension {
    boolean supports(String providerCode);

    Map<String, Object> capabilities(AidAiProvider provider);

    /** 余额监控目录需要的静态能力，不查询上游或读取凭证状态。 */
    default Map<String, Object> balanceCapabilities(AidAiProvider provider) {
        return capabilities(provider);
    }

    Map<String, Object> balance(AidAiProvider provider, Long startTime, Long endTime, String resourcePackName);
}
