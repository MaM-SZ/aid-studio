package com.aid.config.test;

import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.springframework.stereotype.Component;

import com.aid.aid.service.IAidConfigService;
import com.aid.config.ConfigSecretMask;

import cn.hutool.core.util.StrUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

/**
 * 解析连接测试使用的已保存密钥和本次填写的密钥。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class TestPayloadSecretResolver {

    private final IAidConfigService aidConfigService;

    /** testKey → aid_config 分类（与前端 CONFIG_TEST_KEY 反向一致；无密钥的 ai-model 不在内）。 */
    private static final Map<String, String> TESTKEY_TO_CATEGORY = Map.of(
            "alipay", "alipay",
            "smtp", "mail",
            "sms", "sms",
            "wxpay", "wxpay",
            "image-moderation", "image_moderation");

    /** 密钥/令牌类字段关键字（与 AidConfigController.SECRET_NAME_KEYWORDS 保持一致）。 */
    private static final List<String> SECRET_KEYWORDS = List.of(
            "secret", "password", "passwd", "pwd", "accesskey", "apikey", "api_key",
            "privatekey", "private_key", "token", "appsecret", "signkey", "mchkey");

    /**
     * 就地还原 payload 中被脱敏的密钥字段为数据库真实值。
     *
     * @param testKey 测试类型
     * @param payload 临时配置（页面回传，可能含脱敏密钥）
     */
    public void restoreMaskedSecrets(String testKey, Map<String, Object> payload) {
        if (StrUtil.isBlank(testKey) || payload == null) {
            return;
        }
        if ("oss".equals(testKey)) {
            resolveStorageCredentials(payload);
            return;
        }
        String category = TESTKEY_TO_CATEGORY.get(testKey);
        if (category == null) {
            // 无密钥语义的测试（ai-model 等）无需处理
            return;
        }
        for (Map.Entry<String, Object> entry : payload.entrySet()) {
            if (!(entry.getValue() instanceof String submitted)) {
                continue;
            }
            String configName = entry.getKey();
            if (!isSecret(configName)) {
                continue;
            }
            String stored;
            try {
                stored = aidConfigService.getConfigValue(category, configName);
            } catch (Exception e) {
                // 读取失败不阻断：保持原值，由 Tester 凭证校验兜底
                log.warn("读取测试密钥配置失败, category={}, exception={}", category, e.getClass().getSimpleName());
                continue;
            }
            if (StrUtil.isBlank(stored)) {
                continue;
            }
            // 提交值为空，或与已保存值的脱敏形态完全一致 → 视为未修改，还原真实值；新输入值不会命中
            if (StrUtil.isBlank(submitted) || ConfigSecretMask.matches(submitted, stored)) {
                entry.setValue(stored);
            }
        }
    }

    private void resolveStorageCredentials(Map<String, Object> payload) {
        Object mode = payload.get("uploadMode");
        String provider = mode instanceof String value ? StrUtil.blankToDefault(value.trim(), "oss") : "oss";
        switch (provider.toLowerCase(Locale.ROOT)) {
            case "oss" -> {
                resolveStorageSecret(payload, "accessKeyId");
                resolveStorageSecret(payload, "accessKeySecret");
            }
            case "cos" -> {
                resolveStorageSecret(payload, "cosSecretId");
                resolveStorageSecret(payload, "cosSecretKey");
            }
            case "qiniu" -> {
                resolveStorageSecret(payload, "qiniuAccessKey");
                resolveStorageSecret(payload, "qiniuSecretKey");
            }
            default -> { }
        }
    }

    private void resolveStorageSecret(Map<String, Object> payload, String field) {
        Object value = payload.get(field);
        if (value != null && !(value instanceof String)) {
            payload.remove(field);
            return;
        }
        String submitted = StrUtil.trim((String) value);
        if (StrUtil.isNotBlank(submitted) && !ConfigSecretMask.isPlaceholder(submitted)) {
            return;
        }

        // 凭证省略或留空时读取已保存值，旧后台也可提交有效的显示占位符。
        payload.remove(field);
        try {
            String stored = aidConfigService.getConfigValue("oss", field);
            if (StrUtil.isNotBlank(stored) && !ConfigSecretMask.isPlaceholder(stored)
                    && (StrUtil.isBlank(submitted) || ConfigSecretMask.matches(submitted, stored))) {
                payload.put(field, stored);
            }
        } catch (Exception e) {
            log.warn("读取对象存储测试凭证失败, field={}, exception={}", field, e.getClass().getSimpleName());
        }
    }

    /** 是否密钥/令牌类字段（按 config_name 关键字，大小写不敏感；与列表脱敏口径一致）。 */
    private boolean isSecret(String configName) {
        if (StrUtil.isBlank(configName)) {
            return false;
        }
        String lower = configName.trim().toLowerCase();
        for (String kw : SECRET_KEYWORDS) {
            if (lower.contains(kw)) {
                return true;
            }
        }
        return false;
    }

}
