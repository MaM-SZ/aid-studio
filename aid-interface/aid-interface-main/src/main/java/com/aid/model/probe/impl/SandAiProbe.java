package com.aid.model.probe.impl;

import com.aid.aid.domain.AidAiModel;
import com.aid.aid.domain.AidAiProvider;
import com.aid.common.utils.ProviderEndpointUtils;
import com.aid.media.provider.impl.SandNativeVideoProviderClient;
import com.aid.model.probe.ProbeResult;
import org.springframework.stereotype.Component;

import java.util.concurrent.ThreadLocalRandom;

/** Sand Native v2 仅提供按 ID 的只读查询。 */
@Component
public class SandAiProbe extends AbstractReadOnlyProbe {
    @Override
    public String protocol() {
        return null;
    }

    @Override
    public String providerCode() {
        return "sand_ai";
    }

    @Override
    public boolean requiresModel() {
        return true;
    }

    @Override
    public boolean supportsModel(AidAiModel model) {
        return model != null && SandNativeVideoProviderClient.PROTOCOL.equals(model.getProtocol());
    }

    @Override
    protected String resolvePath(AidAiModel model, AidAiProvider provider) {
        long id = ThreadLocalRandom.current().nextLong(1_000_000_000_000_000_000L, Long.MAX_VALUE);
        return ProviderEndpointUtils.normalizeTaskQueryTemplate(provider.getTaskQuerySuffix())
                .replace("%s", Long.toString(id));
    }

    @Override
    protected ProbeResult interpret(AidAiModel model, AidAiProvider provider, ProbeHttpResponse response) {
        var root = ProbeHttpSupport.parseObject(response.body());
        String code = root == null ? null : root.getString("code");
        if (response.status() == 404 && "generation_not_found".equals(code)) {
            return ProbeResult.ok("鉴权查询正常，余额和生成权限未验证");
        }
        return ProbeHttpSupport.unexpected(response);
    }
}
