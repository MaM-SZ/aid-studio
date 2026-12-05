package com.aid.pay.waffo;

import com.aid.common.constant.AuthConstants;
import com.aid.common.exception.ServiceException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.bouncycastle.asn1.ASN1Primitive;
import org.bouncycastle.asn1.pkcs.PKCSObjectIdentifiers;
import org.bouncycastle.asn1.pkcs.PrivateKeyInfo;
import org.bouncycastle.asn1.x509.AlgorithmIdentifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

@Slf4j
@Component
public class WaffoPancake {
    public static final int MAX_WEBHOOK_BYTES = 64 * 1024;
    public static final String CURRENCY = "CNY";
    private static final String ORDER_REFERENCE_PREFIX = "aid-recharge-";
    private static final Set<String> CHECKOUT_HOSTS = Set.of("checkout.waffo.ai", "pancake.waffo.ai");
    private static final String STORE_PRODUCTS_QUERY = """
            query($storeId: String!, $offset: Int!) {
              onetimeProducts(storeId: $storeId, filter: {status: {eq: "active"}}, limit: 50, offset: $offset) {
                id prices { currency }
              }
            }
            """;
    private static final String PAYMENT_QUERY = """
            query($storeId: String!, $ref: String!) {
              onetimeOrders(storeId: $storeId, filter: {orderMerchantExternalId: {eq: $ref}}) {
                id status
              }
              payments(storeId: $storeId, filter: {orderMerchantExternalId: {eq: $ref}}) {
                id orderId status refundStatus orderMerchantExternalId amount currency
              }
            }
            """;

    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();
    private final String storeId;
    private final String merchantId;
    private final String productId;
    private final String mode;
    private final String successUrl;
    private final PrivateKey privateKey;
    private final PublicKey webhookKey;
    private final boolean enabled;
    private volatile Instant productVerifiedUntil = Instant.EPOCH;

    public WaffoPancake(ObjectMapper json,
            @Value("${waffo.enabled:false}") boolean enabled,
            @Value("${waffo.store-id:STO_5cUeUQpnJ0LHsc8LmUrgpJ}") String storeId,
            @Value("${waffo.merchant-id:}") String merchantId,
            @Value("${waffo.product-id:}") String productId,
            @Value("${waffo.mode:}") String mode,
            @Value("${waffo.success-url:}") String successUrl,
            @Value("${waffo.private-key:}") String privateKeyPem,
            @Value("${waffo.webhook-public-key:}") String webhookKeyPem) {
        this.json = json;
        this.enabled = enabled;
        this.storeId = storeId;
        this.merchantId = merchantId;
        this.productId = productId;
        this.mode = mode;
        this.successUrl = successUrl;
        PrivateKey signingKey = null;
        PublicKey verificationKey = null;
        try {
            var rsa = KeyFactory.getInstance("RSA");
            if (!privateKeyPem.isBlank()) {
                byte[] keyBytes = pemBytes(privateKeyPem);
                if (privateKeyPem.contains("BEGIN RSA PRIVATE KEY")) {
                    keyBytes = new PrivateKeyInfo(new AlgorithmIdentifier(PKCSObjectIdentifiers.rsaEncryption),
                            ASN1Primitive.fromByteArray(keyBytes)).getEncoded();
                }
                signingKey = rsa.generatePrivate(new PKCS8EncodedKeySpec(keyBytes));
            }
            if (!webhookKeyPem.isBlank()) {
                verificationKey = rsa.generatePublic(new X509EncodedKeySpec(pemBytes(webhookKeyPem)));
            }
        } catch (GeneralSecurityException | IOException | IllegalArgumentException e) {
            log.warn("Waffo RSA 密钥配置无效");
        }
        this.privateKey = signingKey;
        this.webhookKey = verificationKey;
        if (enabled && !isEnabled()) log.warn("Waffo 支付配置不完整，渠道未开放");
    }

    /** Test callbacks are isolated from the site's real balance ledger. */
    public boolean isEnabled() {
        return enabled && "prod".equals(mode) && storeId.startsWith("STO_") && merchantId.startsWith("MER_")
                && productId.startsWith("PROD_") && privateKey != null && webhookKey != null
                && (successUrl.isBlank() || httpsUri(successUrl) != null);
    }

    public void verifyStoreProduct() {
        if (!isEnabled()) throw new ServiceException("Waffo 支付暂不可用");
        if (Instant.now().isBefore(productVerifiedUntil)) return;
        synchronized (this) {
            if (Instant.now().isBefore(productVerifiedUntil)) return;
            for (int offset = 0; ; offset += 50) {
                var result = post("/v1/graphql", Map.of("query", STORE_PRODUCTS_QUERY,
                        "variables", Map.of("storeId", storeId, "offset", offset)), null);
                var products = result.path("data").path("onetimeProducts");
                if (result.path("errors").size() > 0 || !products.isArray()) {
                    throw new ServiceException("暂时无法核实 Waffo 充值商品");
                }
                for (var product : products) {
                    if (!productId.equals(product.path("id").asText())) continue;
                    for (var price : product.path("prices")) {
                        if (CURRENCY.equals(price.path("currency").asText())) {
                            productVerifiedUntil = Instant.now().plus(Duration.ofMinutes(5));
                            return;
                        }
                    }
                    throw new ServiceException("Waffo 充值商品未设人民币价格");
                }
                if (products.size() < 50) throw new ServiceException("指定店铺未找到 Waffo 充值商品");
            }
        }
    }

    public String checkout(String orderNo, BigDecimal amount, int expiresInSeconds, String accountEmail) {
        verifyStoreProduct();
        Map<String, Object> body = new HashMap<>();
        body.put("productId", productId);
        body.put("currency", CURRENCY);
        body.put("language", "zh-Hans");
        String reference = ORDER_REFERENCE_PREFIX + orderNo;
        body.put("orderMerchantExternalId", reference);
        body.put("expiresInSeconds", expiresInSeconds);
        body.put("allowPromotionCodes", false);
        if (accountEmail != null) {
            String email = accountEmail.strip();
            if (email.matches(AuthConstants.EMAIL_REGEX)) {
                body.put("buyerEmail", email);
                body.put("lockBuyerEmail", false);
            }
        }
        body.put("priceSnapshot", Map.of("amount", amount.stripTrailingZeros().toPlainString(),
                "taxCategory", "saas", "taxIncluded", true));
        if (!successUrl.isBlank()) body.put("successUrl", successUrl);
        var response = post("/v1/actions/checkout/create-session", body, reference);
        var url = httpsUri(response.path("data").path("checkoutUrl").asText());
        if (url == null || !CHECKOUT_HOSTS.contains(url.getHost()) || !url.getPath().contains("/checkout/")
                || (url.getQuery() != null && java.util.Arrays.asList(url.getQuery().split("&")).contains("test=true"))) {
            throw new ServiceException("未获取到 Waffo 支付链接");
        }
        return url.toString();
    }

    public Optional<Payment> queryPayment(String orderNo) {
        // Reconciliation must use a production credential, including after disabling new checkout sessions.
        if (!"prod".equals(mode) || privateKey == null) throw new ServiceException("暂时无法查询 Waffo 订单");
        String reference = ORDER_REFERENCE_PREFIX + orderNo;
        var result = post("/v1/graphql", Map.of("query", PAYMENT_QUERY,
                "variables", Map.of("storeId", storeId, "ref", reference)), null);
        var data = result.path("data");
        var orders = data.path("onetimeOrders");
        var payments = data.path("payments");
        if (result.path("errors").size() > 0 || !orders.isArray() || !payments.isArray()) {
            throw new ServiceException("暂时无法查询 Waffo 订单");
        }
        for (var order : orders) {
            if (!"completed".equals(order.path("status").asText())) continue;
            for (var payment : payments) {
                if (order.path("id").asText().equals(payment.path("orderId").asText())
                        && reference.equals(payment.path("orderMerchantExternalId").asText())
                        && "succeeded".equals(payment.path("status").asText())
                        && "none".equals(payment.path("refundStatus").asText())) {
                    return payment(orderNo, payment.path("id").asText(), payment.path("currency").asText(),
                            payment.path("amount").asText());
                }
            }
        }
        return Optional.empty();
    }

    public Optional<Payment> webhookPayment(byte[] body, String header) throws IOException {
        if (!"prod".equals(mode) || !verified(body, header, webhookKey, Instant.now())) {
            throw new SecurityException("Waffo 回调签名无效");
        }
        return completedPayment(json.readTree(body), storeId, mode);
    }

    static Optional<Payment> completedPayment(JsonNode event, String storeId, String mode) {
        if (event == null || !storeId.equals(event.path("storeId").asText())
                || !mode.equals(event.path("mode").asText())
                || !"order.completed".equals(event.path("eventType").asText())) return Optional.empty();
        var data = event.path("data");
        if (!"completed".equals(data.path("orderStatus").asText())
                || !"succeeded".equals(data.path("paymentStatus").asText())) return Optional.empty();
        String reference = data.path("orderMerchantExternalId").asText();
        if (!reference.startsWith(ORDER_REFERENCE_PREFIX)) return Optional.empty();
        return payment(reference.substring(ORDER_REFERENCE_PREFIX.length()), data.path("paymentId").asText(),
                data.path("currency").asText(), data.path("chargedAmount").asText());
    }

    private static Optional<Payment> payment(String orderNo, String paymentId, String currency, String amount) {
        if (!orderNo.matches("R[0-9]{1,32}") || !paymentId.matches("PAY_[A-Za-z0-9]{1,60}")
                || !CURRENCY.equals(currency) || !amount.matches("[0-9]{1,10}(\\.[0-9]{1,2})?")) return Optional.empty();
        BigDecimal paid = new BigDecimal(amount);
        return paid.signum() > 0 ? Optional.of(new Payment(orderNo, paymentId, paid)) : Optional.empty();
    }

    static boolean verified(byte[] body, String header, PublicKey key, Instant now) {
        if (key == null || header == null || header.length() > 4096 || body.length > MAX_WEBHOOK_BYTES) return false;
        Map<String, String> fields = new HashMap<>();
        for (String pair : header.split(",")) {
            String[] parts = pair.strip().split("=", 2);
            if (parts.length != 2 || fields.putIfAbsent(parts[0], parts[1]) != null) return false;
        }
        String timestamp = fields.getOrDefault("t", "");
        if (!timestamp.matches("[0-9]{13}") || !fields.containsKey("v1")) return false;
        if (Math.abs(now.toEpochMilli() - Long.parseLong(timestamp)) > Duration.ofMinutes(45).toMillis()) return false;
        try {
            var verifier = Signature.getInstance("SHA256withRSA");
            verifier.initVerify(key);
            verifier.update((timestamp + ".").getBytes(StandardCharsets.US_ASCII));
            verifier.update(body);
            return verifier.verify(Base64.getDecoder().decode(fields.get("v1")));
        } catch (GeneralSecurityException | IllegalArgumentException ignored) {
            return false;
        }
    }

    private JsonNode post(String path, Map<String, Object> body, String idempotencyKey) {
        try {
            byte[] payload = json.writeValueAsBytes(body);
            String timestamp = Long.toString(Instant.now().getEpochSecond());
            String digest = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256").digest(payload));
            String canonical = "POST\n" + path + "\n" + timestamp + "\n" + digest;
            var signature = Signature.getInstance("SHA256withRSA");
            signature.initSign(privateKey);
            signature.update(canonical.getBytes(StandardCharsets.UTF_8));
            var request = HttpRequest.newBuilder(URI.create("https://api.waffo.ai" + path))
                    .timeout(Duration.ofSeconds(8))
                    .header("Content-Type", "application/json")
                    .header("X-Merchant-Id", merchantId)
                    .header("X-Timestamp", timestamp)
                    .header("X-Signature", Base64.getEncoder().encodeToString(signature.sign()))
                    .POST(HttpRequest.BodyPublishers.ofByteArray(payload));
            if (idempotencyKey != null) request.header("X-Idempotency-Key", idempotencyKey);
            var response = http.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() / 100 != 2) {
                log.warn("Waffo 请求失败 path={}, status={}", path, response.statusCode());
                throw new ServiceException("Waffo 支付服务暂不可用");
            }
            return json.readTree(response.body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ServiceException("Waffo 请求已中断");
        } catch (IOException | GeneralSecurityException e) {
            log.warn("Waffo 请求异常 path={}, type={}", path, e.getClass().getSimpleName());
            throw new ServiceException("Waffo 支付服务暂不可用");
        }
    }

    private static byte[] pemBytes(String value) {
        return Base64.getDecoder().decode(value.replace("\\n", "\n")
                .replaceAll("-----[^-]+-----|\\s", ""));
    }

    private static URI httpsUri(String value) {
        try {
            URI uri = URI.create(value);
            return "https".equals(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null
                    && (uri.getPort() == -1 || uri.getPort() == 443) ? uri : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    public record Payment(String orderNo, String paymentId, BigDecimal amount) { }
}
