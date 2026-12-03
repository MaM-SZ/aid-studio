package com.aid.service.impl;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import cn.hutool.core.util.StrUtil;
import com.aid.aid.domain.AidAiModel;
import com.aid.aid.domain.AidAiProvider;
import com.aid.aid.domain.AidUserAiConfig;
import com.aid.aid.service.IAidAiModelService;
import com.aid.aid.service.IAidAiProviderService;
import com.aid.aid.service.IAidUserAiConfigService;
import com.aid.common.exception.ServiceException;
import com.aid.common.satoken.utils.LoginHelper;
import com.aid.common.utils.StringUtils;
import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.constants.KlingConstants;
import com.aid.media.constants.MinimaxH3Constants;
import com.aid.media.provider.KlingCallbackSignatureUtil;
import com.aid.service.IAiModelConfigService;
import com.aid.upgrade.gateway.OfficialGatewayConfig;
import com.aid.upgrade.gateway.OfficialGatewayConfigProvider;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

/**
 * AI模型配置聚合Service实现。
 */
@Slf4j
@RequiredArgsConstructor
@Service
@org.springframework.transaction.annotation.Transactional(readOnly = true)
public class AiModelConfigServiceImpl implements IAiModelConfigService {

    private final IAidAiModelService aidAiModelService;
    private final IAidAiProviderService aidAiProviderService;
    private final IAidUserAiConfigService aidUserAiConfigService;
    private final OfficialGatewayConfigProvider officialGatewayConfigProvider;

    @org.springframework.beans.factory.annotation.Autowired
    private com.aid.tokendance.credential.TokenDanceCredentialStore tokenDanceCredentialStore;

    @org.springframework.beans.factory.annotation.Autowired
    private com.aid.model.definition.ModelDefinitionService modelDefinitions;

    @org.springframework.beans.factory.annotation.Autowired
    private com.aid.model.definition.ModelInvocationResolver invocationResolver;

    @org.springframework.beans.factory.annotation.Autowired
    private com.aid.model.definition.ModelBusinessBindingService modelBusinessBindings;

    @org.springframework.beans.factory.annotation.Autowired
    private com.aid.aid.service.support.ModelConnectionStore modelConnectionStore;

    @org.springframework.beans.factory.annotation.Autowired
    private com.aid.relay.OfficialRelayService officialRelay;

    private static final String STATUS_NORMAL = "0";
    private static final String DEL_FLAG_NORMAL = "0";

    @Override
    public AiModelConfigVo selectByModelCode(String modelCode) {
        return selectByModelCodeForUser(modelCode, getCurrentUserIdSafe(), null);
    }

    @Override
    public AiModelConfigVo selectByModelCodeForUser(String modelCode, Long userId) {
        return selectByModelCodeForUser(modelCode, userId, null);
    }

    @Override
    public AiModelConfigVo selectByModelCodeForUser(String modelCode, Long userId, String capabilityCode) {
        var alias = modelDefinitions.alias(modelCode);
        if (alias != null) return resolveAlias(alias, userId, capabilityCode);
        AidAiModel model = aidAiModelService.getOne(
            Wrappers.<AidAiModel>lambdaQuery()
                .eq(AidAiModel::getModelCode, modelCode)
                .eq(AidAiModel::getStatus, STATUS_NORMAL)
                .eq(AidAiModel::getDelFlag, DEL_FLAG_NORMAL)
                .last("limit 1"),
            false
        );
        return buildForCapability(model, userId, capabilityCode, null);
    }

    @Override
    public AiModelConfigVo selectByCategoryWithHighestPriority(String category) {
        AidAiModel model = aidAiModelService.getOne(
            Wrappers.<AidAiModel>lambdaQuery()
                .eq(AidAiModel::getModelType, category)
                .eq(AidAiModel::getStatus, STATUS_NORMAL)
                .eq(AidAiModel::getDelFlag, DEL_FLAG_NORMAL)
                .orderByDesc(AidAiModel::getPriority)
                .last("limit 1"),
            false
        );
        return buildConfigVo(model);
    }

    @Override
    public AiModelConfigVo selectFallbackByCategoryAndLessPriority(String category, Integer currentPriority) {
        AidAiModel model = aidAiModelService.getOne(
            Wrappers.<AidAiModel>lambdaQuery()
                .eq(AidAiModel::getModelType, category)
                .eq(AidAiModel::getStatus, STATUS_NORMAL)
                .eq(AidAiModel::getDelFlag, DEL_FLAG_NORMAL)
                .lt(AidAiModel::getPriority, currentPriority)
                .orderByDesc(AidAiModel::getPriority)
                .last("limit 1"),
            false
        );
        return buildConfigVo(model);
    }

    @Override
    public AiModelConfigVo selectByModelId(Long modelId) {
        com.aid.aid.domain.AidAiModelAlias alias = modelDefinitions.alias(modelId);
        if (alias != null) return resolveAlias(alias, getCurrentUserIdSafe());
        AidAiModel model = aidAiModelService.getById(modelId);
        if (model == null || !STATUS_NORMAL.equals(model.getStatus()) || !DEL_FLAG_NORMAL.equals(model.getDelFlag())) {
            return null;
        }
        return buildConfigVo(model);
    }

    /**
     * 核心组装逻辑：模型 + 服务商 + 用户覆盖 → 最终生效配置
     */
    private AiModelConfigVo buildConfigVo(AidAiModel model) {
        return buildConfigVo(model, getCurrentUserIdSafe());
    }

    @Override
    public AiModelConfigVo selectForAdminTest(Long modelId, String capabilityCode) {
        AidAiModel model = aidAiModelService.getById(modelId);
        if (model == null || !STATUS_NORMAL.equals(model.getStatus()) || !DEL_FLAG_NORMAL.equals(model.getDelFlag())) {
            return null;
        }
        Long revision = Boolean.TRUE.equals(model.getDedicatedConnectionEnabled())
                ? model.getDedicatedConnectionRevision() : null;
        return buildConfigVo(model, null, false, revision, true, capabilityCode);
    }

    /** 按指定用户组装模型、供应商及用户覆盖配置。 */
    private AiModelConfigVo buildConfigVo(AidAiModel model, Long userId) {
        return buildForCapability(model, userId, null, null);
    }

    private AiModelConfigVo buildForCapability(AidAiModel model, Long userId, String capabilityCode, String bindingCode) {
        Long revision = model == null || !Boolean.TRUE.equals(model.getDedicatedConnectionEnabled())
                ? null : model.getDedicatedConnectionRevision();
        return buildConfigVo(model, userId, false, revision, false, capabilityCode, bindingCode);
    }

    @Override
    public AiModelConfigVo selectTaskCredentials(Long modelId, String modelCode, Long userId) {
        AidAiModel model = aidAiModelService.getById(modelId);
        if (!matchesSnapshotIdentity(model, modelCode)) return null;
        return buildConfigVo(model, userId, true, null, false);
    }

    @Override
    public AiModelConfigVo selectTaskCredentials(Long modelId, String modelCode, Long userId,
                                                String capabilityCode, String bindingCode) {
        AiModelConfigVo credentials = selectTaskCredentials(modelId, modelCode, userId);
        if (credentials == null) return null;
        String providerQueryPath = credentials.getTaskQuerySuffix();
        // 有绑定身份的任务不能回落到供应商共享路径，否则图片默认路径可能覆盖视频查询。
        credentials.setTaskQuerySuffix(null);
        if (StrUtil.isBlank(capabilityCode) || StrUtil.isBlank(bindingCode)) return credentials;
        modelDefinitions.definitions(modelId).stream()
                .filter(definition -> java.util.Objects.equals(capabilityCode, definition.getCode()))
                .flatMap(definition -> definition.getBindings() == null
                        ? java.util.stream.Stream.empty() : definition.getBindings().stream())
                .filter(route -> java.util.Objects.equals(bindingCode, route.getCode()))
                .findFirst().ifPresent(route -> {
                    credentials.setCapabilityCode(capabilityCode);
                    credentials.setBindingCode(bindingCode);
                    credentials.setProtocol(route.getProtocol());
                    credentials.setTaskQuerySuffix(StrUtil.isNotBlank(route.getTaskQuerySuffix())
                            ? route.getTaskQuerySuffix() : providerQueryPath);
                });
        return credentials;
    }

    @Override
    public AiModelConfigVo selectDedicatedTaskCredentials(Long modelId, String modelCode, Long revision) {
        AidAiModel model = aidAiModelService.getById(modelId);
        if (!matchesSnapshotIdentity(model, modelCode)) return null;
        return buildConfigVo(model, null, true, revision, false);
    }

    private boolean matchesSnapshotIdentity(AidAiModel model, String code) {
        if (model == null) return false;
        if (java.util.Objects.equals(model.getModelCode(), code)) return true;
        var alias = modelDefinitions.alias(code);
        return alias != null && java.util.Objects.equals(alias.getModelId(), model.getId())
                && java.util.Objects.equals(alias.getLegacyModelCode(), code);
    }

    private AiModelConfigVo buildConfigVo(AidAiModel model, Long userId, boolean existingTask,
                                         Long dedicatedRevision, boolean adminTest) {
        return buildConfigVo(model, userId, existingTask, dedicatedRevision, adminTest, null);
    }

    private AiModelConfigVo buildConfigVo(AidAiModel model, Long userId, boolean existingTask,
                                         Long dedicatedRevision, boolean adminTest, String capabilityCode) {
        return buildConfigVo(model, userId, existingTask, dedicatedRevision, adminTest, capabilityCode, null);
    }

    private AiModelConfigVo buildConfigVo(AidAiModel model, Long userId, boolean existingTask,
                                         Long dedicatedRevision, boolean adminTest, String capabilityCode, String bindingCode) {
        if (model == null) return null;
        AidAiProvider provider = aidAiProviderService.getById(model.getProviderId());
        if (provider == null) {
            log.error("模型对应的服务商不存在, modelId={}, providerId={}", model.getId(), model.getProviderId());
            throw new ServiceException("模型配置异常");
        }


        AiModelConfigVo vo = new AiModelConfigVo();
        // 模型字段
        vo.setId(model.getId());
        vo.setConfigVersion(model.getConfigVersion());
        vo.setProviderId(model.getProviderId());
        vo.setModelCode(model.getModelCode());
        // 真实上游模型名：优先 real_model_code，为空回退 model_code
        String effectiveRealModelCode = StrUtil.isNotBlank(model.getRealModelCode())
                ? model.getRealModelCode() : model.getModelCode();
        vo.setRealModelCode(effectiveRealModelCode);
        vo.setModelName(model.getModelName());
        vo.setModelType(model.getModelType());
        vo.setGenerateMode(model.getGenerateMode());
        vo.setCostCredits(model.getCostCredits());
        // 模型级计费倍率（默认 1.00，避免老数据 NULL 导致下游 NPE）
        vo.setBillingMultiplier(model.getBillingMultiplier());
        vo.setApiVersion(model.getApiVersion());
        vo.setApiSuffix(model.getApiSuffix());
        vo.setProtocol(model.getProtocol());
        vo.setPriority(model.getPriority());
        vo.setImageRefine(model.getImageRefine());
        // 计费扩展字段
        vo.setBillingMode(model.getBillingMode());
        vo.setBillingRuleJson(model.getBillingRuleJson());
        vo.setBillingVersion(model.getBillingVersion());
        vo.setIsFree(Boolean.TRUE.equals(model.getIsFree()));
        // 服务商与调度字段
        vo.setTaskQuerySuffix(provider.getTaskQuerySuffix());
        vo.setProviderCode(provider.getProviderCode());
        vo.setProviderName(provider.getProviderName());
        // 调度策略字段
        vo.setScheduleStrategyJson(model.getScheduleStrategyJson());
        vo.setSupportsCallback(provider.getSupportsCallback());
        vo.setProviderScheduleStrategyJson(provider.getScheduleStrategyJson());
        // 模型能力扩展字段（图片/视频统一，供应给 provider/编排层）
        vo.setSupportsTextInput(model.getSupportsTextInput());
        vo.setSupportsSystemPrompt(model.getSupportsSystemPrompt());
        vo.setSupportsImageInput(model.getSupportsImageInput());
        vo.setSupportsMultiImageInput(model.getSupportsMultiImageInput());
        vo.setMaxOutputCount(model.getMaxOutputCount());
        vo.setDefaultOutputCount(model.getDefaultOutputCount());
        vo.setSupportsAspectRatio(model.getSupportsAspectRatio());
        vo.setSupportsSizePreset(model.getSupportsSizePreset());
        vo.setSupportsDuration(model.getSupportsDuration());
        vo.setSupportsFirstFrame(model.getSupportsFirstFrame());
        vo.setSupportsLastFrame(model.getSupportsLastFrame());
        vo.setDefaultSizeCode(model.getDefaultSizeCode());
        vo.setDefaultAspectRatio(model.getDefaultAspectRatio());
        vo.setDefaultDurationSeconds(model.getDefaultDurationSeconds());
        vo.setCapabilityJson(model.getCapabilityJson());
        vo.setParamMappingJson(model.getParamMappingJson());

        // LLM Provider 鉴权与请求扩展配置（厂商级）
        vo.setAuthHeader(provider.getAuthHeader());
        vo.setAuthPrefix(provider.getAuthPrefix());
        vo.setExtraHeadersJson(dedicatedRevision == null ? provider.getExtraHeaders() : null);
        vo.setExtraBodyJson(provider.getExtraBody());
        vo.setExtraQueryJson(dedicatedRevision == null ? provider.getExtraQuery() : null);
        // 模型级 extra_body（合并时覆盖厂商级同名 key）
        vo.setModelExtraBodyJson(model.getExtraBody());

        if (existingTask) {
            applyDirectConnection(vo, model, provider, userId, dedicatedRevision, adminTest);
            return vo;
        }
        var relay = officialRelay == null ? null : officialRelay.selectedConnection(model, provider);
        if (relay == null) {
            applyCurrentDirectConnection(vo, model, provider, userId, dedicatedRevision, adminTest);
        } else {
            vo.setInvocationConnection((config, route) -> {
                config.setDedicatedConnectionRevision(null);
                config.setCredentialVersion(null);
                config.setOfficialRelayCredentialId(null);
                config.setOfficialRelayProviderId(null);
                config.setOfficialRelayUpstream(null);
                relay.accept(config);
            });
        }
        if (StrUtil.isBlank(bindingCode)) return invocationResolver.select(vo, capabilityCode);
        return invocationResolver.select(vo, capabilityCode, bindingCode);
    }

    private void applyCurrentDirectConnection(AiModelConfigVo config, AidAiModel model, AidAiProvider provider,
                                               Long userId, Long dedicatedRevision, boolean adminTest) {
        if (!STATUS_NORMAL.equals(provider.getStatus())
                || com.aid.relay.OfficialRelayService.CODE.equals(provider.getProviderCode())) {
            throw new ServiceException("该能力暂无可用的调用连接");
        }
        if (Boolean.TRUE.equals(model.getDedicatedConnectionEnabled()) && dedicatedRevision == null) {
            throw new ServiceException("模型专属连接尚未配置");
        }
        applyDirectConnection(config, model, provider, userId, dedicatedRevision, adminTest);
    }

    private void applyDirectConnection(AiModelConfigVo vo, AidAiModel model, AidAiProvider provider,
                                       Long userId, Long dedicatedRevision, boolean adminTest) {
        String effectiveBaseUrl = provider.getBaseUrl();
        String effectiveApiKey = provider.getApiKey();
        String effectiveApiSecret = provider.getApiSecret();
        boolean tokenDance = "tokendance".equalsIgnoreCase(StrUtil.trim(provider.getProviderCode()));
        Integer credentialVersion = null;
        if (dedicatedRevision != null) {
            var connection = modelConnectionStore.load(model.getId(), dedicatedRevision);
            effectiveBaseUrl = connection.baseUrl();
            effectiveApiKey = connection.apiKey();
            effectiveApiSecret = null;
        } else if (tokenDance) {
            com.aid.tokendance.credential.ResolvedTokenDanceCredential credential =
                    tokenDanceCredentialStore.requireActive(provider.getId());
            effectiveApiKey = credential.getApiKey();
            credentialVersion = credential.getCredentialVersion();
            effectiveApiSecret = null;
        }

        // 官方统一网关开启后，全局厂商出站改走官方地址与官方密钥（协议仍遵循原厂商）；
        // 例外模型或例外厂商（官方网关暂不支持的）仍走自有厂商网关
        OfficialGatewayConfig officialGateway = adminTest ? null : officialGatewayConfigProvider.getConfig();
        if (officialGateway != null && dedicatedRevision == null && officialGateway.isEnabled() && StrUtil.isNotBlank(officialGateway.getBaseUrl())
                && !officialGateway.isExcluded(model.getId(), provider.getId())
                && supportsOfficialGateway(model, provider)) {
            effectiveBaseUrl = officialGateway.resolveBaseUrl(provider.getProviderCode());
            if (StrUtil.isNotBlank(officialGateway.getApiKey())) {
                effectiveApiKey = officialGateway.getApiKey();
            }
        }

        if (dedicatedRevision == null && userId != null && !tokenDance) {
            AidUserAiConfig userConfig = aidUserAiConfigService.getOne(
                Wrappers.<AidUserAiConfig>lambdaQuery()
                    .eq(AidUserAiConfig::getUserId, userId)
                    .eq(AidUserAiConfig::getProviderId, provider.getId())
                    .eq(AidUserAiConfig::getDelFlag, DEL_FLAG_NORMAL)
                    .last("limit 1"),
                false
            );
            if (userConfig != null && STATUS_NORMAL.equals(userConfig.getIsEnable())) {
                if (StringUtils.isNotEmpty(userConfig.getCustomBaseUrl())) {
                    effectiveBaseUrl = userConfig.getCustomBaseUrl();
                }
                boolean customApiKeyEnabled = StrUtil.isNotBlank(userConfig.getCustomApiKey());
                if (customApiKeyEnabled) {
                    effectiveApiKey = userConfig.getCustomApiKey();
                }
                if (isKlingProvider(provider) && customApiKeyEnabled) {
                    // Kling Webhook Secret 归属于 API Key 对应账号，BYOK 不得继承平台账号 Secret。
                    effectiveApiSecret = KlingCallbackSignatureUtil.hasValidSecret(userConfig.getCustomApiSecret())
                        ? userConfig.getCustomApiSecret() : null;
                } else if (!isKlingProvider(provider)
                    && StringUtils.isNotEmpty(userConfig.getCustomApiSecret())) {
                    effectiveApiSecret = userConfig.getCustomApiSecret();
                }
            }
        }

        vo.setBaseUrl(effectiveBaseUrl);
        vo.setApiKey(effectiveApiKey);
        vo.setApiSecret(effectiveApiSecret);
        vo.setCredentialVersion(credentialVersion);
        vo.setDedicatedConnectionRevision(dedicatedRevision);
    }

    @Override
    public AiModelConfigVo selectByModelCode(String modelCode, String capabilityCode) {
        return selectByModelCodeForUser(modelCode, getCurrentUserIdSafe(), capabilityCode);
    }

    @Override
    public AiModelConfigVo selectByModelId(Long modelId, String capabilityCode) {
        if (modelId == null) return null;
        var alias = modelDefinitions.alias(modelId);
        if (alias != null) return resolveAlias(alias, getCurrentUserIdSafe(), capabilityCode);
        var model = aidAiModelService.getById(modelId);
        if (model == null || !STATUS_NORMAL.equals(model.getStatus()) || !DEL_FLAG_NORMAL.equals(model.getDelFlag())) return null;
        return buildForCapability(model, getCurrentUserIdSafe(), capabilityCode, null);
    }

    @Override
    public AiModelConfigVo selectForBusiness(String modelCode, String funcCode, String capabilityCode) {
        AiModelConfigVo config = selectByModelCode(modelCode, capabilityCode);
        if (config == null) return null;
        String selected = modelBusinessBindings.capability(config.getId(), funcCode, capabilityCode);
        config.setBusinessFuncCode(funcCode);
        invocationResolver.selectBusinessBinding(config, funcCode, selected);
        if (config.getResolvedDefinition() != null) {
            var definition = com.aid.model.definition.ModelSchemaPresentation.withBusinessDefaults(
                    config.getResolvedDefinition(), config.getBusinessDefaultsJson());
            var route = definition.getBindings().stream()
                    .filter(binding -> java.util.Objects.equals(binding.getCode(), config.getBindingCode()))
                    .findFirst().orElse(null);
            com.aid.model.definition.ModelInvocationResolver.applyResolvedPresentation(config, definition, route);
        }
        return config;
    }

    private AiModelConfigVo resolveAlias(com.aid.aid.domain.AidAiModelAlias alias, Long userId) {
        return resolveAlias(alias, userId, null);
    }

    private AiModelConfigVo resolveAlias(com.aid.aid.domain.AidAiModelAlias alias, Long userId, String requested) {
        AidAiModel model = aidAiModelService.getById(alias.getModelId());
        if (model == null || !STATUS_NORMAL.equals(model.getStatus()) || !DEL_FLAG_NORMAL.equals(model.getDelFlag())) return null;
        boolean useAlias = StrUtil.isBlank(requested) || java.util.Objects.equals(requested, alias.getCapabilityCode());
        return buildForCapability(model, userId, useAlias ? alias.getCapabilityCode() : requested,
                useAlias ? alias.getBindingCode() : null);
    }

    /** 可灵使用运营方或用户显式配置的上游地址，统一网关未声明兼容前不得透明改写。 */
    private boolean supportsOfficialGateway(AidAiModel model, AidAiProvider provider) {
        return !isKlingProvider(provider)
            && !"tokendance".equalsIgnoreCase(StrUtil.trim(provider.getProviderCode()))
            && !MinimaxH3Constants.PROTOCOL_VIDEO.equalsIgnoreCase(StrUtil.trim(model.getProtocol()));
    }

    private boolean isKlingProvider(AidAiProvider provider) {
        return KlingConstants.PROVIDER_CODE.equalsIgnoreCase(StrUtil.trim(provider.getProviderCode()));
    }

    private Long getCurrentUserIdSafe() {
        if (!LoginHelper.isLogin()) {
            return null;
        }
        return LoginHelper.getUserId();
    }
}
