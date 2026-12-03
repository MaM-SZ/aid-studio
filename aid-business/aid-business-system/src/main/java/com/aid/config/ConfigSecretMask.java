package com.aid.config;

import java.util.Objects;

import cn.hutool.core.util.StrUtil;

/** 配置界面上的密钥占位符及旧格式兼容。 */
public final class ConfigSecretMask {

    private static final String DISPLAY_MASK = "********";
    private static final String LEGACY_MASK = "****";

    private ConfigSecretMask() {
    }

    public static String display(String value) {
        return StrUtil.isBlank(value) ? value : DISPLAY_MASK;
    }

    public static boolean matches(String submitted, String stored) {
        if (StrUtil.isBlank(stored)) {
            return false;
        }
        String legacy = stored.length() > 8
                ? stored.substring(0, 4) + LEGACY_MASK + stored.substring(stored.length() - 4)
                : LEGACY_MASK;
        return Objects.equals(submitted, DISPLAY_MASK) || Objects.equals(submitted, legacy);
    }

    public static boolean isPlaceholder(String value) {
        return value != null && (value.equals(DISPLAY_MASK) || value.equals(LEGACY_MASK)
                || (value.length() == 12 && value.regionMatches(4, LEGACY_MASK, 0, LEGACY_MASK.length())));
    }
}
