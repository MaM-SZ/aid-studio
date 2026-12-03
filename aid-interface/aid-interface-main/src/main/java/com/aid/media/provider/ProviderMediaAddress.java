package com.aid.media.provider;

import com.aid.common.aid.oss.core.OssTemplate;

import java.net.URI;

/** Checks media address syntax in preflight and once the shared submission step has signed it. */
public final class ProviderMediaAddress {
    private ProviderMediaAddress() {
    }

    public static boolean isWebAddress(String value, boolean requireHttps, boolean preflight) {
        if (value == null) return false;
        if (preflight && OssTemplate.isManagedStoragePath(value)) return true;
        try {
            URI uri = URI.create(value);
            String scheme = uri.getScheme();
            return ("https".equalsIgnoreCase(scheme) || (!requireHttps && "http".equalsIgnoreCase(scheme)))
                    && uri.getHost() != null && uri.getRawUserInfo() == null && uri.getRawFragment() == null;
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }
}
