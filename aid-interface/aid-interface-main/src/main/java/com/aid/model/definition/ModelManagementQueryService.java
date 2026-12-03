package com.aid.model.definition;

import cn.hutool.json.JSONUtil;
import com.aid.aid.domain.AidAiModel;
import com.aid.aid.domain.AidAiModelFuncConfig;
import com.aid.aid.domain.AidAiProvider;
import com.aid.aid.domain.model.ModelCapabilityDefinition;
import com.aid.aid.domain.model.ModelProtocolBinding;
import com.aid.aid.service.IAidAiModelFuncConfigService;
import com.aid.aid.service.IAidAiModelService;
import com.aid.aid.service.IAidAiProviderService;
import com.aid.aid.support.ModelInputRequirementResolver;
import com.aid.common.exception.ServiceException;
import com.aid.relay.OfficialRelayService;
import com.alibaba.fastjson2.JSON;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.github.pagehelper.PageHelper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/** 后台模型管理列表的只读投影。编辑和路由仍使用模型详情。 */
@Service
@RequiredArgsConstructor
public class ModelManagementQueryService {
    private static final List<String> SKU_FIELDS = List.of("skuCode", "enabled", "meterType", "price",
            "pricePerSecond", "pricePerChar", "fixedSurcharge", "outputPixelsPerUnit",
            "inputPricePerMillion", "outputPricePerMillion");

    private final IAidAiProviderService providers;
    private final IAidAiModelService models;
    private final IAidAiModelFuncConfigService pools;
    private final ModelDefinitionService definitions;
    private final OfficialRelayService relay;
    private final com.aid.aid.mapper.AidAiModelMapper modelMapper;

    public List<ProviderRow> providers() {
        List<AidAiProvider> rows = providers.list(Wrappers.<AidAiProvider>lambdaQuery()
                .select(AidAiProvider::getId, AidAiProvider::getProviderName, AidAiProvider::getProviderCode,
                        AidAiProvider::getLogoUrl, AidAiProvider::getStatus, AidAiProvider::getProviderCategory,
                        AidAiProvider::getDisplayOrder, AidAiProvider::getIntegrationType,
                        AidAiProvider::getNewApiSystemTokenEnabled, AidAiProvider::getNewApiGroup,
                        AidAiProvider::getNewApiTokenId)
                .eq(AidAiProvider::getDelFlag, "0"));
        Map<Long, Long> counts = models.listMaps(Wrappers.<AidAiModel>query()
                        .select("provider_id","COUNT(*) AS model_count").eq("del_flag", "0").groupBy("provider_id"))
                .stream().filter(row -> row.get("provider_id") instanceof Number)
                .collect(Collectors.toMap(row -> ((Number) row.get("provider_id")).longValue(),
                        row -> ((Number) row.get("model_count")).longValue()));
        return rows.stream().map(row -> new ProviderRow(row.getId(), row.getProviderName(), row.getProviderCode(),
                row.getLogoUrl(), row.getStatus(), row.getProviderCategory(), row.getDisplayOrder(),
                row.getIntegrationType(), row.getNewApiSystemTokenEnabled(), row.getNewApiGroup(), row.getNewApiTokenId(),
                counts.getOrDefault(row.getId(), 0L))).toList();
    }

    public ModelPage page(Long providerId, int page, int pageSize, String type, String mode,
                          String input, String poolId, String keyword) {
        if (providerId == null || providerId <= 0 || page < 1 || page > 100_000 || pageSize < 1 || pageSize > 50) {
            throw new ServiceException("供应商或分页参数无效", 400);
        }
        boolean byInput = hasText(input);
        boolean byPool = hasText(poolId);

        if (byPool && !"unbound".equals(poolId)) {
            try {
                long numericPool = Long.parseLong(poolId);
                if (numericPool <= 0) throw new NumberFormatException();
            } catch (NumberFormatException ex) {
                throw new ServiceException("模型池筛选参数无效", 400);
            }
        }
        var query = Wrappers.<AidAiModel>lambdaQuery().eq(AidAiModel::getProviderId, providerId)
                .eq(AidAiModel::getDelFlag, "0")
                .eq(hasText(type), AidAiModel::getModelType, type)
                .eq(hasText(mode), AidAiModel::getGenerateMode, mode)
                .orderByDesc(AidAiModel::getPriority).orderByAsc(AidAiModel::getId);
        if (hasText(keyword)) {
            String term = keyword.trim();
            if (term.length() > 128) throw new ServiceException("搜索内容最多128个字符", 400);
            query.apply("(LOCATE(LOWER({0}), LOWER(model_name)) > 0 OR LOCATE(LOWER({0}), LOWER(model_code)) > 0"
                    + " OR LOCATE(LOWER({0}), LOWER(real_model_code)) > 0)", term);
        }

        List<AidAiModel> rows;
        long total;
        if (!byInput && !byPool) {
            var result = PageHelper.startPage(page, pageSize).<AidAiModel>doSelectPage(() -> models.list(projectRows(query)));
            rows = result.getResult();
            total = result.getTotal();
        } else {
            String term = hasText(keyword) ? keyword.trim() : null;
            var filtered = PageHelper.startPage(page, pageSize).<Long>doSelectPage(() ->
                    modelMapper.selectManagementIds(providerId, type, mode, input, poolId, term));
            total = filtered.getTotal();
            rows = filtered.isEmpty() ? List.of() : models.list(projectRows(Wrappers.<AidAiModel>lambdaQuery())
                    .in(AidAiModel::getId, filtered.getResult()).eq(AidAiModel::getProviderId, providerId)
                    .eq(AidAiModel::getDelFlag, "0").orderByDesc(AidAiModel::getPriority).orderByAsc(AidAiModel::getId));
        }
        definitions.preloadForManagement(rows);
        Set<Long> relayIds = relay.activeOfficialPageIds(rows);
        return new ModelPage(rows.stream().map(row -> modelRow(row, relayIds.contains(row.getId()))).toList(), total);
    }

    private static LambdaQueryWrapper<AidAiModel> projectRows(LambdaQueryWrapper<AidAiModel> query) {
        return query.select(AidAiModel::getId, AidAiModel::getProviderId, AidAiModel::getModelName,
                AidAiModel::getModelCode, AidAiModel::getRealModelCode, AidAiModel::getLogoUrl,
                AidAiModel::getModelType, AidAiModel::getGenerateMode, AidAiModel::getStatus,
                AidAiModel::getConfigVersion, AidAiModel::getProtocol, AidAiModel::getApiSuffix, AidAiModel::getIsFree,
                AidAiModel::getBillingMode, AidAiModel::getBillingMultiplier, AidAiModel::getCostCredits,
                AidAiModel::getBillingRuleJson, AidAiModel::getCapabilityJson, AidAiModel::getSupportsImageInput,
                AidAiModel::getSupportsFirstFrame, AidAiModel::getSupportsLastFrame);
    }

    public PoolListing pools(List<Long> ids) {
        if (ids != null && (ids.size() > 50 || ids.stream().anyMatch(id -> id == null || id <= 0))) {
            throw new ServiceException("模型池查询最多支持50个有效模型ID", 400);
        }
        return poolListing(ids == null || ids.isEmpty() ? List.of() : models.list(Wrappers.<AidAiModel>lambdaQuery()
                .select(AidAiModel::getId, AidAiModel::getModelType).in(AidAiModel::getId, ids)
                .eq(AidAiModel::getDelFlag, "0")));
    }

    private PoolListing poolListing(Collection<AidAiModel> rows) {
        List<AidAiModelFuncConfig> configurations = pools.list(Wrappers.<AidAiModelFuncConfig>lambdaQuery()
                .select(AidAiModelFuncConfig::getId, AidAiModelFuncConfig::getFuncName,
                        AidAiModelFuncConfig::getStatus, AidAiModelFuncConfig::getModelType,
                        AidAiModelFuncConfig::getModelIds)
                .eq(AidAiModelFuncConfig::getDelFlag, "0").orderByDesc(AidAiModelFuncConfig::getId));
        Map<Long, String> modelTypes = new HashMap<>();
        rows.forEach(row -> modelTypes.put(row.getId(), row.getModelType()));
        Map<Long, List<Long>> memberships = new HashMap<>();
        if (!modelTypes.isEmpty()) {
            for (AidAiModelFuncConfig pool : configurations) {
                for (Long id : poolModelIds(pool.getModelIds())) {
                    if (modelTypes.containsKey(id) && Objects.equals(pool.getModelType(), modelTypes.get(id))) {
                        memberships.computeIfAbsent(id, ignored -> new ArrayList<>()).add(pool.getId());
                    }
                }
            }
        }
        return new PoolListing(configurations.stream().map(p -> new PoolOption(p.getId(), p.getFuncName(), p.getStatus()))
                .toList(), memberships);
    }

    private static List<Long> poolModelIds(String json) {
        if (!hasText(json)) return List.of();
        try {
            return JSONUtil.toList(json, Long.class).stream().filter(Objects::nonNull).distinct().toList();
        } catch (RuntimeException ex) {
            // 与模型池快照一致，损坏的绑定不等同于有效关系。
            return List.of();
        }
    }

    private static ModelRow modelRow(AidAiModel row, boolean relayed) {
        var structured = Boolean.TRUE.equals(row.getStructuredCapabilities()) ? row.getCapabilities() : null;
        return new ModelRow(row.getId(), row.getProviderId(), row.getModelName(), row.getModelCode(),
                row.getRealModelCode(), row.getLogoUrl(), row.getModelType(), row.getGenerateMode(),
                inputRequirement(row, structured), row.getStatus(), row.getConfigVersion(), row.getProtocol(), row.getIsFree(),
                row.getBillingMode(), row.getBillingMultiplier(), row.getCostCredits(), compactRuleJson(row.getBillingRuleJson()),
                row.getCapabilities().stream().map(ModelManagementQueryService::capability).toList(), relayed);
    }

    private static Capability capability(ModelCapabilityDefinition definition) {
        return new Capability(definition.getCode(), definition.getLabel(), definition.getGenerateMode(),
                definition.getEnabled(), ModelManagementInputs.describe(definition), definition.getBindings().stream().map(ModelManagementQueryService::route).toList());
    }

    private static Route route(ModelProtocolBinding binding) {
        return new Route(binding.getProtocol(), binding.getEnabled(), binding.getBillingMode(),
                binding.getCostCredits(), compactRule(binding.getBillingRule()));
    }

    private static String compactRuleJson(String value) {
        if (!hasText(value)) return null;
        try {
            return JSON.toJSONString(compactRule(JSON.parseObject(value)));
        } catch (RuntimeException ex) {
            return null;
        }
    }

    private static Map<String, Object> compactRule(Map<String, Object> rule) {
        if (rule == null) return null;
        Map<String, Object> result = new LinkedHashMap<>();
        if (rule.containsKey("meterType")) result.put("meterType", rule.get("meterType"));
        if (rule.get("skus") instanceof List<?> skus) {
            result.put("skus", skus.stream().filter(Map.class::isInstance).map(item -> {
                Map<?, ?> original = (Map<?, ?>) item;
                Map<String, Object> sku = new LinkedHashMap<>();
                for (String field : SKU_FIELDS) {
                    if (original.containsKey(field)) sku.put(field, original.get(field));
                }
                if (!(sku.get("skuCode") instanceof String code) || code.isBlank()) {
                    sku.put("summaryKey", cn.hutool.crypto.digest.DigestUtil.sha256Hex(JSON.toJSONString(original)));
                }
                return sku;
            }).toList());
        }
        return result;
    }

    static String inputRequirement(AidAiModel row, List<ModelCapabilityDefinition> structured) {
        if ("video".equals(row.getModelType()) && structured != null) {
            var requirements = structured.stream().filter(cap -> Boolean.TRUE.equals(cap.getEnabled())
                    && cap.getBindings().stream().anyMatch(b -> Boolean.TRUE.equals(b.getEnabled())))
                    .map(cap -> ModelManagementInputs.videoRequirement(cap.getGenerateMode())).collect(Collectors.toSet());
            if (requirements.size() == 1) return requirements.iterator().next();
            if (requirements.equals(Set.of("text_only", "image_required"))) return "image_optional";
            if (!requirements.isEmpty()) return "by_capability";
        }
        if ("image".equals(row.getModelType()) && structured != null && !structured.isEmpty()) {
            var modes = structured.stream().filter(cap -> Boolean.TRUE.equals(cap.getEnabled())
                            && cap.getBindings().stream().anyMatch(binding -> Boolean.TRUE.equals(binding.getEnabled())))
                    .map(ModelCapabilityDefinition::getGenerateMode).filter(Objects::nonNull).collect(Collectors.toSet());
            boolean acceptsImage = modes.stream().anyMatch(mode -> mode.startsWith("image_"));
            if (modes.contains("text_to_image")) {
                return acceptsImage ? ModelInputRequirementResolver.IMAGE_OPTIONAL
                        : ModelInputRequirementResolver.TEXT_ONLY;
            }
            if (acceptsImage) {
                return ModelInputRequirementResolver.IMAGE_REQUIRED;
            }
        }
        return ModelInputRequirementResolver.resolve(row.getModelType(), row.getGenerateMode(),
                row.getCapabilityJson(), row.getSupportsImageInput());
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }

    public record ProviderRow(Long id, String providerName, String providerCode, String logoUrl, String status,
            String providerCategory, Integer displayOrder, String integrationType, Boolean newApiSystemTokenEnabled,
            String newApiGroup, Long newApiTokenId, long modelCount) {}
    public record ModelPage(List<ModelRow> rows, long total) {}
    public record ModelRow(Long id, Long providerId, String modelName, String modelCode, String realModelCode,
            String logoUrl, String modelType, String generateMode, String inputRequirement, String status,
            Long configVersion, String protocol, Boolean isFree, String billingMode, BigDecimal billingMultiplier,
            BigDecimal costCredits, String billingRuleJson, List<Capability> capabilities, boolean relayed) {}
    public record Capability(String code, String label, String generateMode, Boolean enabled, List<String> inputDescriptions, List<Route> bindings) {}
    public record Route(String protocol, Boolean enabled, String billingMode, BigDecimal costCredits,
            Map<String, Object> billingRule) {}
    public record PoolOption(Long id, String funcName, String status) {}
    public record PoolListing(List<PoolOption> pools, Map<Long, List<Long>> modelPools) {}
}
