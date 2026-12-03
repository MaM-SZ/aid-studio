package com.aid.media.provider;

import com.aid.domain.vo.AiModelConfigVo;
import java.net.URI;
import java.time.Instant;
import java.util.Map;
import java.util.Set;

public final class OpenAiResponsesProtocol {
    public static final String NAME = "openai-responses";
    public static final String WEB_SEARCH_LIMIT = "max_tool_calls";
    public static final String WEB_SEARCH_OPTION = "openai_web_search";
    public static final String WEB_SEARCH_CALLS = "openai_web_search_calls";

    private static final Instant ULTRAFAST_PROMOTION_END = Instant.parse("2027-03-01T08:00:00Z");
    private static final Set<String> REPORTED_TIERS = Set.of("default", "fast", "priority", "flex", "ultrafast");
    private static final Set<String> BATCH_MODELS = Set.of("gpt-6.2-astra", "gpt-6.2-sol", "gpt-6.1-sol", "gpt-6.1-terra");
    private static final Set<String> SPECIALIZED_FAST = Set.of(
            "gpt-6.2-astra-healthcare", "gpt-6.2-sol-healthcare", "gpt-6.1-sol-healthcare");
    private static final String REGIONAL = "_regional";

    private OpenAiResponsesProtocol() { }

    public static boolean isReportedTier(String value) {
        return REPORTED_TIERS.contains(value);
    }

    public static String tariff(String model, Map<String, Object> options) {
        if (options == null || !(options.get("service_tier") instanceof String tier) || !isReportedTier(tier)) {
            return "default";
        }
        if ("ultrafast".equals(tier) && model != null && model.startsWith("gpt-6.2-")
                && Instant.now().isBefore(ULTRAFAST_PROMOTION_END)) return "ultrafast_promo";
        return "priority".equals(tier) ? "fast" : tier;
    }

    public static String settlementTariff(Object quotedTier, String actualTier) {
        String tier = String.valueOf(quotedTier);
        boolean regional = tier.endsWith(REGIONAL);
        if (regional) tier = tier.substring(0, tier.length() - REGIONAL.length());
        if ("batch".equals(tier)) return regional ? tier + REGIONAL : tier;
        String resolved = "priority".equals(actualTier) ? "fast" : actualTier;
        if ("ultrafast".equals(resolved) && "ultrafast_promo".equals(tier)) resolved = "ultrafast_promo";
        return regional ? resolved + REGIONAL : resolved;
    }

    public static String quotedTariff(AiModelConfigVo config, Map<String, Object> options) {
        String tier = batchRequested(options) ? "batch" : tariff(config.getRealModelCode(), options);
        return usesRegionalPricing(config) ? tier + REGIONAL : tier;
    }

    public static String officialHost(AiModelConfigVo config) {
        if (config == null || config.getBaseUrl() == null) return "";
        try {
            var uri = URI.create(config.getBaseUrl());
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null
                    || (uri.getPort() != -1 && uri.getPort() != 443)) return "";
            return uri.getHost().toLowerCase(java.util.Locale.ROOT);
        } catch (IllegalArgumentException ignored) {
            return "";
        }
    }

    public static boolean usesRegionalPricing(AiModelConfigVo config) {
        return isOfficialRoute(config) && supportsBatch(config.getRealModelCode())
                && Set.of("us.api.openai.com", "eu.api.openai.com").contains(officialHost(config));
    }

    public static boolean supportsBatch(String model) {
        return model != null && BATCH_MODELS.contains(model);
    }

    public static boolean isSpecialized(String model) {
        return model != null && ("gpt-6.2-astra-law".equals(model) || SPECIALIZED_FAST.contains(model));
    }

    public static boolean supportsSpecializedFast(String model) {
        return model != null && SPECIALIZED_FAST.contains(model);
    }

    public static boolean batchRequested(Map<String, Object> options) {
        return options != null && Boolean.TRUE.equals(options.get("openai_batch"));
    }

    public static int webSearchLimit(Map<String, Object> options) {
        return options != null && options.get(WEB_SEARCH_OPTION) instanceof Map<?, ?>
                && options.get(WEB_SEARCH_LIMIT) instanceof Number n
                && n.intValue() == n.doubleValue() && n.intValue() >= 1 && n.intValue() <= 8
                ? n.intValue() : 0;
    }

    public static String discountedTariff(Object currentTier, String window) {
        if ("default".equals(currentTier)) return "background_" + window;
        if ("default_regional".equals(currentTier)) return "background_" + window + REGIONAL;
        return null;
    }

    public static boolean backgroundRequested(Map<String, Object> options) {
        return options != null && Boolean.TRUE.equals(options.get("background"));
    }

    public static boolean supportsDiscountedBackground(String model) {
        return model != null && Set.of("gpt-6.2-astra", "gpt-6.2-sol", "gpt-6.1-terra").contains(model);
    }

    public static String cacheTtl(Map<String, Object> options) {
        if (options != null && options.get("prompt_cache_options") instanceof Map<?, ?> cache
                && "12h".equals(cache.get("ttl"))) return "12h";
        return "30m";
    }

    public static boolean isOfficialRoute(AiModelConfigVo model) {
        return model != null && "openai".equals(model.getProviderCode()) && NAME.equalsIgnoreCase(model.getProtocol());
    }
}
