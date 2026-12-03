package com.aid.config.test;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.springframework.stereotype.Component;

import com.aid.aid.domain.AidAiModel;
import com.aid.aid.domain.AidAiProvider;
import com.aid.aid.service.IAidAiModelService;
import com.aid.aid.service.IAidAiProviderService;
import com.aid.common.config.test.ConfigConnectivityTester;
import com.aid.common.config.test.ConfigTestRequest;
import com.aid.common.config.test.ConfigTestResult;
import com.aid.model.probe.ProbeResult;
import com.aid.model.probe.ProviderProbe;
import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.dto.MediaTextGenerateRequest;
import com.aid.media.util.ModelCapabilityResolver;
import com.aid.media.provider.ProviderSubmitResult;
import com.aid.relay.OfficialRelayService;
import cn.hutool.core.bean.BeanUtil;
import com.aid.service.IAiModelConfigService;

import cn.hutool.core.convert.Convert;
import cn.hutool.core.util.StrUtil;
import lombok.extern.slf4j.Slf4j;

/**
 * AI 模型连通性测试器（testKey = ai-model）。
 */
@Slf4j
@Component
public class AiModelConnectivityTester implements ConfigConnectivityTester {

    /** payload 中模型主键字段名 */
    private static final String PAYLOAD_MODEL_ID = "modelId";

    private final IAidAiModelService modelService;

    private final IAidAiProviderService providerService;

    /** protocol → Probe 映射（Spring 注入所有 Probe 实现构建） */
    private final Map<String, ProviderProbe> probeMap = new HashMap<>();

    /** providerCode → Probe 映射（厂商元数据探测优先于通用协议回退） */
    private final Map<String, ProviderProbe> providerProbeMap = new HashMap<>();

    private IAiModelConfigService modelConfigurations;
    @org.springframework.beans.factory.annotation.Autowired
    private java.util.List<com.aid.media.provider.TextProviderClient> textClients;

    @org.springframework.beans.factory.annotation.Autowired
    private AdminMediaModelTest adminMediaModelTest;
    @org.springframework.beans.factory.annotation.Autowired
    private OfficialRelayService relay;

    @org.springframework.beans.factory.annotation.Autowired
    public void setModelConfigurations(IAiModelConfigService modelConfigurations) {
        this.modelConfigurations = modelConfigurations;
    }

    /**
     * 构造器注入：模型 / 服务商服务 + 所有探活实现。
     *
     * @param modelService    模型服务
     * @param providerService 服务商服务
     * @param probeList       全部 Provider 探活实现（可能为空）
     */
    public AiModelConnectivityTester(IAidAiModelService modelService,
                                     IAidAiProviderService providerService,
                                     List<ProviderProbe> probeList) {
        this.modelService = modelService;
        this.providerService = providerService;
        if (probeList != null) {
            for (ProviderProbe probe : probeList) {
                if (StrUtil.isNotBlank(probe.protocol())) {
                    this.probeMap.put(probe.protocol(), probe);
                }
                if (StrUtil.isNotBlank(probe.providerCode())) {
                    this.providerProbeMap.put(probe.providerCode(), probe);
                }
            }
        }
    }

    @Override
    public String testKey() {
        return "ai-model";
    }

    @Override
    public ConfigTestResult test(ConfigTestRequest request) {
        try {
            Long modelId = extractModelId(request);
            if (modelId == null) {
                return ConfigTestResult.fail("缺少模型参数");
            }
            AidAiModel model = modelService.selectAidAiModelById(modelId);
            if (model == null) {
                log.error("AI 模型探活失败: 模型不存在, modelId={}", modelId);
                return ConfigTestResult.fail("模型不存在");
            }
            if (model.getProviderId() == null) {
                log.error("AI 模型探活失败: 模型未绑定服务商, modelId={}", modelId);
                return ConfigTestResult.fail("模型未绑定服务商");
            }
            AidAiProvider provider = providerService.selectAidAiProviderById(model.getProviderId());
            if (provider == null) {
                log.error("AI 模型探活失败: 服务商不存在, providerId={}", model.getProviderId());
                return ConfigTestResult.fail("服务商不存在");
            }
            if ("image".equals(model.getModelType()) || "video".equals(model.getModelType())) {
                return adminMediaModelTest.execute(modelId, model.getModelType(), request.getPayload());
            }
            String capability = request.getPayload().get("capabilityCode") instanceof String value ? value : null;
            AiModelConfigVo config = modelConfigurations.selectForAdminTest(modelId, capability);
            if (config == null || StrUtil.isBlank(config.getBaseUrl()) || StrUtil.isBlank(config.getApiKey())) {
                return ConfigTestResult.fail("模型调用地址或密钥未配置");
            }
            if ("text".equals(model.getModelType())) {
                return testTextGeneration(config);
            }
            if (config.getOfficialRelayCredentialId() != null) {
                return ConfigTestResult.fail("当前中转模型没有可用的测试方式");
            }
            provider = BeanUtil.copyProperties(provider, AidAiProvider.class);
            provider.setBaseUrl(config.getBaseUrl());
            provider.setApiKey(config.getApiKey());
            provider.setApiSecret(config.getApiSecret());
            String providerCode = provider.getProviderCode();
            ProviderProbe probe = providerProbeMap.get(providerCode);
            if (probe != null && !probe.supportsModel(model)) {
                probe = null;
            }
            if (probe == null && StrUtil.isNotBlank(model.getProtocol())) {
                probe = probeMap.get(model.getProtocol());
            }
            ProbeResult probeResult;
            if (probe != null) {
                // 厂商元数据查询优先，通用协议仅做安全回退
                probeResult = probe.probe(model, provider);
            } else {
                // 退化结果只代表网关可达，不代表密钥或模型有效
                probeResult = ProviderConnectivitySupport.checkBaseUrl(provider.getBaseUrl(), providerCode);
            }
            return toTestResult(probeResult, providerCode);
        } catch (Exception e) {
            // 兜底：禁止异常冒泡到前端
            log.warn("AI 模型测试失败, failureType={}", e.getClass().getSimpleName());
            return buildFail("测试执行失败", e);
        }
    }

    /** Reuse the production text adapter without creating a media task or touching the ledger. */
    private ConfigTestResult testTextGeneration(AiModelConfigVo config) {
        var candidates = textClients.stream().filter(client -> client.supportsProtocol(config.getProtocol())).toList();
        if (candidates.size() != 1) return ConfigTestResult.fail("模型调用协议缺失或不唯一");
        var client = com.aid.media.security.ConfidentialTextProviderClient.wrap(candidates.get(0));
        MediaTextGenerateRequest request = new MediaTextGenerateRequest();
        request.setModelName(config.getModelCode());
        boolean completion = "deepseek:fim".equals(config.getProtocol());
        request.setPrompt(completion ? "The number after two is" : "Reply with the single word OK.");
        var capability = ModelCapabilityResolver.parseCapability(config.getCapabilityJson());
        if (completion || capability != null && capability.path("supportsReasoningDisable").asBoolean()) {
            request.setReasoningEnabled(false);
        }
        request.setOptions(completion ? Map.of("suffix", ".", "max_tokens", 16)
                : Map.of(com.aid.media.provider.TextReasoningOptionsResolver.MAX_OUTPUT_TOKENS_KEY, 32));
        ProviderSubmitResult result;
        try {
            result = client.chatSync(config, request);
        } catch (RuntimeException failure) {
            if (config.getOfficialRelayCredentialId() == null) throw failure;
            return relayTextFailure(config, safeTextFailure(config, failure.getMessage(), "上游文本测试失败"));
        }
        if (result == null || StrUtil.isBlank(result.getDirectText())) {
            String reason = result == null ? null : result.getSubmissionErrorMessage();
            return relayTextFailure(config, safeTextFailure(config, reason, "上游未返回有效文本"));
        }
        if (relay != null) relay.recordCapabilityTest(config, null);
        ConfigTestResult success = ConfigTestResult.ok("实际生成成功", OfficialRelayService.effectiveProviderCode(config));
        if (config.getOfficialRelayCredentialId() != null) success.setDetails(relayTextRoute(config));
        String output = result.getDirectText().replace(config.getApiKey(), "[凭据已隐藏]");
        success.setOutputText(output.substring(0, Math.min(4000, output.length())));
        return success;
    }

    private static String safeTextFailure(AiModelConfigVo config, String reason, String fallback) {
        return com.aid.media.provider.ProviderErrorSanitizer.safeMessage(
                StrUtil.nullToEmpty(reason).replace(config.getApiKey(), "[凭据已隐藏]"), fallback);
    }

    private ConfigTestResult relayTextFailure(AiModelConfigVo config, String reason) {
        var result = ConfigTestResult.fail(reason);
        if (config.getOfficialRelayCredentialId() != null) {
            if (relay != null) relay.recordCapabilityTest(config, reason);
            result.setProvider(OfficialRelayService.CODE);
            result.setDetails(relayTextRoute(config));
        }
        return result;
    }

    private static String relayTextRoute(AiModelConfigVo config) {
        return "Relay 型号 " + config.getRealModelCode() + " · " + config.getApiSuffix();
    }

    /**
     * 从 payload 解析 modelId。
     */
    private Long extractModelId(ConfigTestRequest request) {
        if (request == null || request.getPayload() == null) {
            return null;
        }
        Object raw = request.getPayload().get(PAYLOAD_MODEL_ID);
        return Convert.toLong(raw, null);
    }

    /**
     * 把探活结果映射为统一测试结果。
     */
    private ConfigTestResult toTestResult(ProbeResult probeResult, String providerCode) {
        if (probeResult != null && probeResult.isOk()) {
            ConfigTestResult result = ConfigTestResult.ok(probeResult.getMessage(), providerCode);
            result.setDetails(probeResult.getDetail());
            return result;
        }
        ConfigTestResult result = ConfigTestResult.fail(
                probeResult == null ? "测试失败" : probeResult.getMessage());
        if (probeResult != null) {
            result.setDetails(probeResult.getDetail());
        }
        result.setProvider(providerCode);
        return result;
    }

    /**
     * 构造失败结果（堆栈进 details，无密钥明文）。
     */
    private ConfigTestResult buildFail(String message, Exception e) {
        ConfigTestResult result = ConfigTestResult.fail(message);
        result.setDetails(e.getClass().getSimpleName());
        return result;
    }
}
