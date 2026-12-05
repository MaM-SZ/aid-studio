package com.aid.pay.waffo;

import com.aid.aid.service.IAidConfigService;
import com.aid.common.exception.ServiceException;
import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.bouncycastle.asn1.ASN1Primitive;
import org.bouncycastle.asn1.pkcs.PKCSObjectIdentifiers;
import org.bouncycastle.asn1.pkcs.PrivateKeyInfo;
import org.bouncycastle.asn1.x509.AlgorithmIdentifier;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.net.URI;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;

@Slf4j
@Service
public class WaffoSettings {
    private static final String CATEGORY = "waffo";
    private static final Set<String> KEY_FIELDS = Set.of("privateKey", "webhookPublicKey");
    private final IAidConfigService configs;
    private final Map<String, String> defaults;
    private volatile Active active = new Active(Map.of(), null, null);

    public WaffoSettings(IAidConfigService configs, Environment env) {
        this.configs = configs;
        this.defaults = Map.of(
                "enabled", env.getProperty("waffo.enabled", Boolean.class, false).toString(),
                "mode", env.getProperty("waffo.mode", ""),
                "storeId", env.getProperty("waffo.store-id", "STO_5cUeUQpnJ0LHsc8LmUrgpJ"),
                "merchantId", env.getProperty("waffo.merchant-id", ""),
                "productId", env.getProperty("waffo.product-id", ""),
                "privateKey", env.getProperty("waffo.private-key", ""),
                "webhookPublicKey", env.getProperty("waffo.webhook-public-key", ""),
                "successUrl", env.getProperty("waffo.success-url", ""));
    }

    @PostConstruct
    void initialize() {
        try {
            refresh();
        } catch (RuntimeException ex) {
            log.warn("Waffo 配置未能加载，支付渠道保持关闭。请检查系统配置后重新同步。");
        }
    }

    @Transactional
    public void save(Map<String, String> updates) {
        var values = loadValues();
        var changes = new HashMap<String, String>();
        updates.forEach((name, value) -> {
            if (!defaults.containsKey(name) || value == null || value.length() > 16_384) {
                throw new ServiceException("Waffo 配置字段或长度无效");
            }
            changes.put(name, value.strip());
        });
        values.putAll(changes);
        parse(values);
        changes.forEach((name, value) -> configs.upsertConfigValue(CATEGORY, name, value));
    }

    public synchronized void refresh() {
        active = parse(loadValues());
    }

    Active active() {
        return active;
    }

    public Map<String, String> savedValues() {
        return masked(loadValues());
    }

    public Map<String, String> currentValues() {
        var snapshot = active;
        var values = masked(snapshot.values);
        values.put("enabled", Boolean.toString(snapshot.isEnabled()));
        return values;
    }

    private Map<String, String> loadValues() {
        var values = new HashMap<>(defaults);
        configs.getConfigValuesOrEmpty(CATEGORY).forEach((name, value) -> {
            if (defaults.containsKey(name)) values.put(name, value);
        });
        values.replaceAll((name, value) -> value == null ? "" : value.strip());
        return values;
    }

    private static Map<String, String> masked(Map<String, String> values) {
        var result = new HashMap<>(values);
        KEY_FIELDS.forEach(name -> result.computeIfPresent(name, (key, value) -> value.isBlank() ? "" : "******"));
        return result;
    }

    private static Active parse(Map<String, String> values) {
        String enabled = values.get("enabled");
        String mode = values.get("mode");
        if (!Set.of("true", "false").contains(enabled) || !Set.of("", "test", "prod").contains(mode)) {
            throw new ServiceException("Waffo 开关或运行模式无效");
        }
        validateId(values, "storeId", "STO_", "店铺 ID");
        validateId(values, "merchantId", "MER_", "商户 ID");
        validateId(values, "productId", "PROD_", "商品 ID");
        String successUrl = values.get("successUrl");
        if (!successUrl.isBlank() && httpsUri(successUrl) == null) {
            throw new ServiceException("Waffo 支付成功跳转地址必须使用 HTTPS");
        }
        var snapshot = new Active(Map.copyOf(values), parsePrivateKey(values.get("privateKey")),
                parsePublicKey(values.get("webhookPublicKey")));
        if ("true".equals(enabled) && !snapshot.isEnabled()) {
            throw new ServiceException("启用 Waffo 支付需要生产模式、店铺 ID、商户 ID、商品 ID 和两个 RSA 密钥");
        }
        return snapshot;
    }

    private static void validateId(Map<String, String> values, String name, String prefix, String label) {
        String value = values.get(name);
        if (!value.isEmpty() && !value.matches(prefix + "[A-Za-z0-9_-]+")) {
            throw new ServiceException("Waffo " + label + "格式无效，应以 " + prefix + " 开头");
        }
    }

    private static PrivateKey parsePrivateKey(String value) {
        if (value.isEmpty()) return null;
        try {
            byte[] bytes = pemBytes(value);
            if (value.contains("BEGIN RSA PRIVATE KEY")) {
                bytes = new PrivateKeyInfo(new AlgorithmIdentifier(PKCSObjectIdentifiers.rsaEncryption),
                        ASN1Primitive.fromByteArray(bytes)).getEncoded();
            }
            return KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(bytes));
        } catch (GeneralSecurityException | IOException | IllegalArgumentException ex) {
            throw new ServiceException("Waffo 商户私钥无效，请填写 RSA 私钥");
        }
    }

    private static PublicKey parsePublicKey(String value) {
        if (value.isEmpty()) return null;
        try {
            return KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(pemBytes(value)));
        } catch (GeneralSecurityException | IllegalArgumentException ex) {
            throw new ServiceException("Waffo 回调验签公钥无效，请填写 RSA 公钥");
        }
    }

    private static byte[] pemBytes(String value) {
        return Base64.getDecoder().decode(value.replace("\\n", "\n").replaceAll("-----[^-]+-----|\\s", ""));
    }

    static URI httpsUri(String value) {
        try {
            URI uri = URI.create(value);
            return "https".equals(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null
                    && (uri.getPort() == -1 || uri.getPort() == 443) ? uri : null;
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    static final class Active {
        private final Map<String, String> values;
        final PrivateKey privateKey;
        final PublicKey webhookKey;
        // Cache belongs to this configuration. Requests already in flight cannot mark a new snapshot verified.
        volatile Instant productVerifiedUntil = Instant.EPOCH;

        private Active(Map<String, String> values, PrivateKey privateKey, PublicKey webhookKey) {
            this.values = values;
            this.privateKey = privateKey;
            this.webhookKey = webhookKey;
        }

        String value(String name) {
            return values.getOrDefault(name, "");
        }

        boolean isEnabled() {
            return "true".equals(value("enabled")) && "prod".equals(value("mode")) && !value("storeId").isEmpty()
                    && !value("merchantId").isEmpty() && !value("productId").isEmpty()
                    && privateKey != null && webhookKey != null;
        }
    }
}
