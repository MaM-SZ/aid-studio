package com.aid.providerbalance.service;

import cn.hutool.core.util.StrUtil;
import cn.hutool.json.JSONUtil;
import com.aid.aid.domain.AidAiModel;
import com.aid.aid.domain.AidAiProvider;
import com.aid.aid.domain.ProviderBalanceConfig;
import com.aid.aid.domain.ProviderBalanceDelivery;
import com.aid.aid.domain.ProviderBalanceIncident;
import com.aid.aid.domain.ProviderBalanceRecipient;
import com.aid.aid.domain.ProviderBalanceSnapshot;
import com.aid.aid.domain.ProviderCostLedger;
import com.aid.aid.domain.media.AidMediaTask;
import com.aid.aid.mapper.AidMediaTaskMapper;
import com.aid.aid.mapper.ProviderBalanceConfigMapper;
import com.aid.aid.mapper.ProviderBalanceDeliveryMapper;
import com.aid.aid.mapper.ProviderBalanceIncidentMapper;
import com.aid.aid.mapper.ProviderBalanceRecipientMapper;
import com.aid.aid.mapper.ProviderBalanceSnapshotMapper;
import com.aid.aid.mapper.ProviderCostLedgerMapper;
import com.aid.aid.service.IAidAiModelService;
import com.aid.aid.service.IAidAiProviderService;
import com.aid.aid.service.IAidConfigService;
import com.aid.aid.service.IProviderUpstreamOperationsService;
import com.aid.billing.model.BillingSnapshot;
import com.aid.common.aid.mail.config.MailConfigManager;
import com.aid.common.aid.mail.core.MailTemplateFactory;
import com.aid.common.aid.sms.config.SmsConfigManager;
import com.aid.common.aid.sms.entity.SmsResult;
import com.aid.common.aid.sms.core.SmsTemplateFactory;
import com.aid.common.aid.wxlogin.core.WxLoginTemplateFactory;
import com.aid.common.core.redis.RedisCache;
import com.aid.common.exception.ServiceException;
import com.aid.common.utils.DateUtils;
import com.aid.media.event.MediaTaskCompletedEvent;
import com.aid.notify.wechat.service.IWechatTemplateMessageSender;
import com.aid.notify.wechat.vo.WechatTemplatePayload;
import com.aid.notify.wechat.vo.WechatTemplateSendResult;
import com.aid.providerbalance.model.ProviderBalanceSettings;
import com.aid.providerbalance.service.ProviderBalanceDispatch.State;
import com.alibaba.fastjson2.JSON;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import jakarta.annotation.PreDestroy;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.util.HtmlUtils;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import java.util.stream.Collectors;

/** 供应商余额监控核心服务。 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ProviderBalanceService {
    private static final String CONFIG_CATEGORY = "provider_balance";
    private static final String CONFIG_KEY = "settings";
    private static final String SOURCE_UNLIMITED = "API_UNLIMITED";
    private static final String STATUS_NORMAL = "NORMAL";
    private static final String STATUS_WARNING = "WARNING";
    private static final String STATUS_CRITICAL = "CRITICAL";
    private static final String ERROR_TRIGGER_CACHE_PREFIX = "provider_balance:error_trigger:";
    private static final String CHECK_LOCK_CACHE_PREFIX = "provider_balance:check_lock:";
    private static final DateTimeFormatter DATE_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final BigDecimal MAX_AMOUNT = new BigDecimal("999999999999.99999999");
    private static final String MANUAL_CURRENCY = "CNY";
    private static final int RECONCILE_LIMIT = 200;
    private static final int OFFICIAL_FAILURE_LIMIT = 3;
    private volatile LocalDate lastCleanupDate;

    private final ThreadPoolExecutor costRecorder = new ThreadPoolExecutor(1, 1, 0L,
            TimeUnit.SECONDS, new ArrayBlockingQueue<>(256), task -> {
                Thread thread = new Thread(task, "provider-balance-cost");
                thread.setDaemon(true);
                return thread;
            }, new ThreadPoolExecutor.DiscardPolicy());

    @PreDestroy
    void stopCostRecorder() {
        costRecorder.shutdown();
    }

    private final ProviderBalanceConfigMapper configMapper;
    private final ProviderBalanceRecipientMapper recipientMapper;
    private final ProviderBalanceSnapshotMapper snapshotMapper;
    private final ProviderBalanceIncidentMapper incidentMapper;
    private final ProviderBalanceDeliveryMapper deliveryMapper;
    private final ProviderBalanceDispatch dispatch;
    private final ProviderCostLedgerMapper ledgerMapper;
    private final RedisCache redisCache;
    private final AidMediaTaskMapper mediaTaskMapper;
    private final IAidAiProviderService providerService;
    private final IAidAiModelService modelService;
    private final IAidConfigService aidConfigService;
    private final IProviderUpstreamOperationsService upstreamOperationsService;
    private final TransactionTemplate transactions;
    private final MailConfigManager mailConfigManager;
    private final MailTemplateFactory mailTemplateFactory;
    private final SmsConfigManager smsConfigManager;
    private final SmsTemplateFactory smsTemplateFactory;
    private final WxLoginTemplateFactory wxLoginTemplateFactory;
    private final IWechatTemplateMessageSender wechatSender;

    public ProviderBalanceSettings getSettings() {
        String raw = aidConfigService.getConfigValue(CONFIG_CATEGORY, CONFIG_KEY);
        if (StrUtil.isBlank(raw)) {
            return new ProviderBalanceSettings();
        }
        try {
            ProviderBalanceSettings settings = JSON.parseObject(raw, ProviderBalanceSettings.class);
            return settings == null ? new ProviderBalanceSettings() : settings;
        } catch (Exception ex) {
            log.error("供应商余额全局配置解析失败，按关闭处理", ex);
            return new ProviderBalanceSettings();
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public void saveSettings(ProviderBalanceSettings settings) {
        if (settings == null) {
            throw new ServiceException("配置不能为空");
        }
        boolean previouslyEnabled = getSettings().isEnabled();
        validateSettings(settings);
        aidConfigService.upsertConfigValue(CONFIG_CATEGORY, CONFIG_KEY, JSON.toJSONString(settings));
        if (previouslyEnabled && !settings.isEnabled()) {
            for (ProviderBalanceConfig config : configMapper.selectList(
                    Wrappers.<ProviderBalanceConfig>lambdaQuery().eq(ProviderBalanceConfig::getEnabled, 1))) {
                closeIncidentForDisabledProvider(config.getProviderId(), "system");
            }
        }
    }

    public Map<String, Object> overview() {
        List<ProviderBalanceConfig> monitored = configMapper.selectList(Wrappers.<ProviderBalanceConfig>lambdaQuery()
                .select(ProviderBalanceConfig::getCurrentStatus)
                .eq(ProviderBalanceConfig::getEnabled, 1)
                .eq(ProviderBalanceConfig::getNotificationEnabled, 1));
        long warning = monitored.stream().filter(v -> STATUS_WARNING.equals(v.getCurrentStatus())).count();
        long critical = monitored.stream().filter(v -> STATUS_CRITICAL.equals(v.getCurrentStatus())).count();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("settings", getSettings());
        result.put("channels", channelCapabilities());
        result.put("providerCount", providerService.count());
        result.put("monitoredCount", monitored.size());
        result.put("warningCount", warning);
        result.put("criticalCount", critical);
        result.put("openIncidentCount", incidentMapper.selectCount(Wrappers.<ProviderBalanceIncident>lambdaQuery()
                .in(ProviderBalanceIncident::getStatus, "OPEN", "ACKED")));
        result.put("recipientCount", recipientMapper.selectCount(Wrappers.<ProviderBalanceRecipient>lambdaQuery()
                .eq(ProviderBalanceRecipient::getEnabled, 1)));
        return result;
    }

    public Map<String, Object> channelCapabilities() {
        ProviderBalanceSettings settings = getSettings();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("EMAIL", capability(this::mailEnabled, true, "请先在系统配置中启用邮箱服务"));
        result.put("SMS", capability(smsConfigManager::isEnabled,
                StrUtil.isNotBlank(settings.getSmsTemplateId()), "请先在系统配置中启用短信服务"));
        result.put("WECHAT", capability(wxLoginTemplateFactory::isEnabled,
                StrUtil.isNotBlank(settings.getWechatTemplateId()), "请先启用微信公众号扫码配置"));
        return result;
    }

    private boolean mailEnabled() {
        return Boolean.parseBoolean(aidConfigService.getConfigValue("mail", "enabled")) && mailConfigManager.isEnabled();
    }

    private Map<String, Object> capability(BooleanSupplier check, boolean templateReady, String disabledReason) {
        boolean enabled = false;
        try {
            enabled = check.getAsBoolean();
        } catch (RuntimeException ex) {
            log.debug("通知通道配置不可用", ex);
        }
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("enabled", enabled);
        item.put("templateReady", templateReady);
        item.put("disabledReason", enabled ? "" : disabledReason);
        return item;
    }

    public List<Map<String, Object>> listProviders() {
        List<AidAiProvider> providers = providerService.list(Wrappers.<AidAiProvider>lambdaQuery()
                .select(AidAiProvider::getId, AidAiProvider::getProviderCode, AidAiProvider::getProviderName,
                        AidAiProvider::getLogoUrl, AidAiProvider::getStatus, AidAiProvider::getTaskQuerySuffix)
                .orderByDesc(AidAiProvider::getId));
        Map<Long, ProviderBalanceConfig> configMap = configMapper.selectList(Wrappers.<ProviderBalanceConfig>lambdaQuery()
                .select(ProviderBalanceConfig::getProviderId, ProviderBalanceConfig::getEnabled,
                        ProviderBalanceConfig::getNotificationEnabled, ProviderBalanceConfig::getErrorRuleEnabled,
                        ProviderBalanceConfig::getCurrency, ProviderBalanceConfig::getManualBalanceAmount,
                        ProviderBalanceConfig::getManualBalanceAt,
                        ProviderBalanceConfig::getWarningThreshold, ProviderBalanceConfig::getCriticalThreshold,
                        ProviderBalanceConfig::getRecoveryThreshold, ProviderBalanceConfig::getRepeatIntervalMinutes,
                        ProviderBalanceConfig::getQueryIntervalMinutes, ProviderBalanceConfig::getConfirmCount,
                        ProviderBalanceConfig::getCurrentStatus, ProviderBalanceConfig::getCurrentSource,
                        ProviderBalanceConfig::getCurrentBalance, ProviderBalanceConfig::getLastCheckTime,
                        ProviderBalanceConfig::getLastSuccessTime, ProviderBalanceConfig::getLastError,
                        ProviderBalanceConfig::getOfficialFailureCount, ProviderBalanceConfig::getOfficialOutageId)).stream()
                .collect(Collectors.toMap(ProviderBalanceConfig::getProviderId, v -> v));
        List<Map<String, Object>> result = new ArrayList<>();
        for (AidAiProvider provider : providers) {
            ProviderBalanceConfig config = configMap.get(provider.getId());
            Map<String, Object> item = config == null ? defaultProviderValues()
                    : JSON.parseObject(JSON.toJSONString(config), Map.class);
            item.put("providerId", provider.getId());
            item.put("providerCode", provider.getProviderCode());
            item.put("providerName", provider.getProviderName());
            item.put("logoUrl", provider.getLogoUrl());
            item.put("providerStatus", provider.getStatus());
            Map<String, Object> capabilities = upstreamOperationsService.balanceCapabilities(provider);
            boolean official = supportsOfficial(capabilities);
            String currency = balanceCurrency(capabilities, config == null ? null : config.getCurrency());
            item.put("apiSupported", official);
            item.put("apiBalanceUnit", capabilities.get("balanceUnit"));
            item.put("apiBalanceNotice", capabilities.get("balanceDelayNotice"));
            item.put("apiBalancePath", capabilities.get("balancePath"));
            item.put("currency", currency);
            if (config != null) {
                item.put("enabled", Objects.equals(config.getEnabled(), 1));
                item.put("errorRuleEnabled", Objects.equals(config.getErrorRuleEnabled(), 1));
                item.put("notificationEnabled", notificationsEnabled(config));
                item.remove("manualBalanceAmount");
                item.remove("manualBalanceAt");
                item.put("manualBalanceConfigured", !official && hasManualBalance(config));
                item.put("officialPaused", isOfficialPaused(config));
                item.remove("officialOutageId");
                item.put("thresholdsNeedReview", !Objects.equals(currency, config.getCurrency()));
                if (!matchesMode(config, official)) {
                    item.remove("currentSource");
                    item.remove("currentBalance");
                    item.remove("lastCheckTime");
                    item.remove("lastSuccessTime");
                    item.remove("lastError");
                }
            }
            result.add(item);
        }
        return result;
    }

    @Transactional(rollbackFor = Exception.class)
    public void saveProviderConfig(Long providerId, ProviderBalanceConfig input, String username) {
        AidAiProvider provider = providerService.selectAidAiProviderById(providerId);
        if (provider == null) throw new ServiceException("供应商不存在");
        if (input == null) throw new ServiceException("供应商监控配置不能为空");

        Map<String, Object> capabilities = upstreamOperationsService.balanceCapabilities(provider);
        boolean official = supportsOfficial(capabilities);
        normalizeAndValidateProvider(input, capabilities);
        if (official && input.getManualBalanceAmount() != null) {
            throw new ServiceException("该供应商使用官方余额接口，不能设置此刻金额");
        }

        ProviderBalanceConfig existing = findConfigForUpdate(providerId);
        Date now = DateUtils.getNowDate();
        boolean suppliedBalance = input.getManualBalanceAmount() != null;
        boolean resetState = suppliedBalance || existing == null
                || !Objects.equals(input.getCurrency(), existing.getCurrency())
                || (official && (hasManualBalance(existing) || !matchesMode(existing, true)))
                || (!official && !matchesMode(existing, false));
        input.setProviderId(providerId);
        input.setNotificationEnabled(null);
        input.setOfficialFailureCount(null);
        input.setOfficialOutageId(null);
        input.setManualBalanceAt(suppliedBalance ? now : null);
        input.setUpdateBy(username);
        input.setUpdateTime(now);
        input.setCurrentBalance(suppliedBalance ? input.getManualBalanceAmount() : null);
        input.setCurrentSource(suppliedBalance ? "SIMULATED" : null);
        input.setCurrentStatus(STATUS_NORMAL);
        input.setLastCheckTime(null);
        input.setLastSuccessTime(suppliedBalance ? now : null);
        input.setLastError(null);
        input.setSilenceUntil(null);
        input.setConsecutiveLow(0);
        if (existing == null) {
            input.setOfficialFailureCount(0);
            input.setId(null);
            input.setCreateBy(username);
            input.setCreateTime(now);
            configMapper.insert(input);
        } else {
            input.setId(existing.getId());
            input.setCreateBy(null);
            input.setCreateTime(null);
            input.setCurrentStatus(Objects.equals(input.getEnabled(), 1)
                    ? existing.getCurrentStatus() : STATUS_NORMAL);
            if (!resetState || isOfficialPaused(existing)) {
                input.setCurrentBalance(existing.getCurrentBalance());
                input.setCurrentSource(existing.getCurrentSource());
                input.setLastCheckTime(existing.getLastCheckTime());
                input.setLastSuccessTime(existing.getLastSuccessTime());
                input.setLastError(existing.getLastError());
                input.setConsecutiveLow(Objects.equals(input.getEnabled(), 1) ? existing.getConsecutiveLow() : 0);
            }
            configMapper.updateById(input);
            if (resetState && !isOfficialPaused(existing)) persistCheckState(input);
            if (official && hasManualBalance(existing)) clearManualBalance(input);
        }
        if (!Objects.equals(input.getEnabled(), 1)) closeIncidentForDisabledProvider(providerId, username);
        validateRunningConfiguration();
    }

    private static boolean supportsOfficial(Map<String, Object> capabilities) {
        return Boolean.TRUE.equals(capabilities.get("balance"));
    }

    private static String balanceCurrency(Map<String, Object> capabilities, String configured) {
        if (!supportsOfficial(capabilities)) return MANUAL_CURRENCY;
        String units = Objects.toString(capabilities.get("balanceUnit"), MANUAL_CURRENCY).toUpperCase(Locale.ROOT);
        return Arrays.asList(units.split("/")).contains(configured) ? configured : units.split("/")[0];
    }

    private static boolean matchesMode(ProviderBalanceConfig config, boolean official) {
        return config.getCurrentSource() == null || "ERROR_RULE".equals(config.getCurrentSource())
                || (official ? !"SIMULATED".equals(config.getCurrentSource()) : "SIMULATED".equals(config.getCurrentSource()));
    }

    @Transactional(rollbackFor = Exception.class)
    public void setProviderNotifications(Long providerId, boolean enabled, String operator) {
        if (providerService.getById(providerId) == null) {
            throw new ServiceException("供应商不存在");
        }
        configMapper.setNotificationEnabled(providerId, enabled ? 1 : 0, operator);
        if (enabled) validateRunningConfiguration();
    }

    @Transactional(rollbackFor = Exception.class)
    public void resumeOfficialCheck(Long providerId, String operator) {
        ProviderBalanceConfig config = findConfigForUpdate(providerId);
        if (config == null || !isOfficialPaused(config)) return;
        configMapper.update(null, Wrappers.<ProviderBalanceConfig>lambdaUpdate()
                .eq(ProviderBalanceConfig::getId, config.getId())
                .set(ProviderBalanceConfig::getOfficialFailureCount, 0)
                .set(ProviderBalanceConfig::getOfficialOutageId, null)
                .set(ProviderBalanceConfig::getLastCheckTime, null)
                .set(ProviderBalanceConfig::getLastError, null)
                .set(ProviderBalanceConfig::getUpdateBy, operator)
                .set(ProviderBalanceConfig::getUpdateTime, new Date()));
    }

    public List<Map<String, Object>> listRecipients() {
        return recipientMapper.selectList(Wrappers.<ProviderBalanceRecipient>lambdaQuery()
                        .orderByDesc(ProviderBalanceRecipient::getId)).stream()
                .map(this::recipientView).toList();
    }

    @Transactional(rollbackFor = Exception.class)
    public Long saveRecipient(ProviderBalanceRecipient input, String targetValue, String username) {
        if (input == null || StrUtil.isBlank(input.getChannel()) || StrUtil.isBlank(input.getRecipientName())) {
            throw new ServiceException("提醒人信息不完整");
        }
        String channel = input.getChannel().trim().toUpperCase(Locale.ROOT);
        if (!Set.of("EMAIL", "SMS").contains(channel)) {
            throw new ServiceException("微信提醒人请通过扫码添加");
        }
        assertChannelEnabled(channel);
        ProviderBalanceRecipient existing = input.getId() == null ? null : recipientMapper.selectById(input.getId());
        String target = StrUtil.trim(targetValue);
        if (existing != null && StrUtil.isBlank(target)) {
            target = existing.getTargetValue();
        }
        validateTarget(channel, target);
        validateProviderIds(input.getProviderIds());
        Date now = DateUtils.getNowDate();
        input.setRecipientName(safeText(input.getRecipientName(), 64));
        input.setChannel(channel);
        input.setTargetValue(target);
        input.setTargetHash(sha256(channel + ":" + target.toLowerCase(Locale.ROOT)));
        input.setDisplayValue(maskTarget(channel, target));
        input.setEnabled(Objects.equals(input.getEnabled(), 0) ? 0 : 1);
        input.setDailyReportEnabled("EMAIL".equals(channel) && Objects.equals(input.getDailyReportEnabled(), 1) ? 1 : 0);
        input.setUpdateBy(username);
        input.setUpdateTime(now);
        try {
            if (existing == null) {
                input.setId(null);
                input.setCreateBy(username);
                input.setCreateTime(now);
                recipientMapper.insert(input);
            } else {
                input.setCreateBy(existing.getCreateBy());
                input.setCreateTime(existing.getCreateTime());
                recipientMapper.updateById(input);
            }
        } catch (DuplicateKeyException ex) {
            throw new ServiceException("该接收地址已存在");
        }
        validateRunningConfiguration();
        return input.getId();
    }

    /** 微信扫码回调专用：按 OpenID 幂等新增或恢复提醒人。 */
    @Transactional(rollbackFor = Exception.class)
    public Long saveWechatRecipient(String recipientName, String openId, String nickname,
                                    String providerIds, String username) {
        assertChannelEnabled("WECHAT");
        if (StrUtil.isBlank(openId)) {
            throw new ServiceException("微信 OpenID 为空");
        }
        validateProviderIds(providerIds);
        String hash = sha256("WECHAT:" + openId);
        ProviderBalanceRecipient recipient = recipientMapper.selectOne(
                Wrappers.<ProviderBalanceRecipient>lambdaQuery()
                        .eq(ProviderBalanceRecipient::getTargetHash, hash).last("limit 1"));
        Date now = new Date();
        if (recipient == null) {
            recipient = new ProviderBalanceRecipient();
            recipient.setChannel("WECHAT");
            recipient.setTargetValue(openId);
            recipient.setTargetHash(hash);
            recipient.setDisplayValue(maskTarget("WECHAT", openId));
            recipient.setCreateBy(username);
            recipient.setCreateTime(now);
        }
        recipient.setRecipientName(StrUtil.blankToDefault(safeText(recipientName, 64),
                StrUtil.blankToDefault(safeText(nickname, 64), "微信提醒人")));
        recipient.setWechatNickname(safeText(nickname, 64));
        recipient.setProviderIds(providerIds);
        recipient.setEnabled(1);
        recipient.setDailyReportEnabled(0);
        recipient.setUpdateBy(username);
        recipient.setUpdateTime(now);
        if (recipient.getId() == null) recipientMapper.insert(recipient); else recipientMapper.updateById(recipient);
        validateRunningConfiguration();
        return recipient.getId();
    }

    @Transactional(rollbackFor = Exception.class)
    public void removeRecipients(List<Long> ids) {
        if (ids != null && !ids.isEmpty()) {
            recipientMapper.deleteBatchIds(ids);
            validateRunningConfiguration();
        }
    }

    public List<ProviderBalanceIncident> listIncidents(Long providerId, String status) {
        return incidentMapper.selectList(Wrappers.<ProviderBalanceIncident>lambdaQuery()
                .eq(providerId != null, ProviderBalanceIncident::getProviderId, providerId)
                .eq(StrUtil.isNotBlank(status), ProviderBalanceIncident::getStatus, status)
                .orderByDesc(ProviderBalanceIncident::getId));
    }

    public List<ProviderBalanceDelivery> listDeliveries(Long incidentId, String status) {
        return deliveryMapper.selectList(Wrappers.<ProviderBalanceDelivery>lambdaQuery()
                .eq(incidentId != null, ProviderBalanceDelivery::getIncidentId, incidentId)
                .eq(StrUtil.isNotBlank(status), ProviderBalanceDelivery::getStatus, status)
                .orderByDesc(ProviderBalanceDelivery::getId));
    }

    public void acknowledge(Long incidentId, String username, Integer silenceMinutes) {
        ProviderBalanceIncident incident = incidentMapper.selectById(incidentId);
        if (incident == null || "RESOLVED".equals(incident.getStatus())) {
            throw new ServiceException("告警事件不存在或已恢复");
        }
        incident.setStatus("ACKED");
        incident.setAcknowledgedAt(new Date());
        incident.setAcknowledgedBy(username);
        incident.setUpdateBy(username);
        incident.setUpdateTime(new Date());
        incidentMapper.updateById(incident);
        if (silenceMinutes != null && silenceMinutes > 0) {
            ProviderBalanceConfig config = findConfig(incident.getProviderId());
            if (config != null) {
                config.setSilenceUntil(new Date(System.currentTimeMillis() + Math.min(silenceMinutes, 10080) * 60_000L));
                config.setUpdateBy(username);
                config.setUpdateTime(new Date());
                configMapper.updateById(config);
            }
        }
    }

    /** 定时任务入口。任何单个供应商或通道失败均不能中断整轮。 */
    public void tick() {
        ProviderBalanceSettings settings = getSettings();
        if (!settings.isEnabled()) {
            return;
        }
        List<ProviderBalanceConfig> configs = configMapper.selectList(Wrappers.<ProviderBalanceConfig>lambdaQuery()
                .select(ProviderBalanceConfig::getProviderId, ProviderBalanceConfig::getLastCheckTime,
                        ProviderBalanceConfig::getQueryIntervalMinutes, ProviderBalanceConfig::getOfficialOutageId)
                .eq(ProviderBalanceConfig::getEnabled, 1)
                .eq(ProviderBalanceConfig::getNotificationEnabled, 1));
        for (ProviderBalanceConfig config : configs) {
            try {
                if (isOfficialPaused(config)) {
                    notifyOfficialOutage(config.getProviderId());
                } else if (isCheckDue(config)) {
                    checkProvider(config.getProviderId());
                } else {
                    notifyDueIncident(config.getProviderId());
                }
            } catch (Exception ex) {
                log.error("供应商余额检查失败: providerId={}", config.getProviderId(), ex);
            }
        }
        try {
            sendDailyReportIfDue(settings);
        } catch (Exception ex) {
            log.error("供应商余额日报处理失败", ex);
        }
        cleanupHistoryIfDue(settings);
    }

    public Map<String, Object> checkProvider(Long providerId) {
        String lockKey = CHECK_LOCK_CACHE_PREFIX + providerId;
        String lockToken = UUID.randomUUID().toString();
        boolean locked = false;
        try {
            locked = redisCache.setCacheObjectIfAbsent(lockKey, lockToken, 120, TimeUnit.SECONDS);
            if (!locked) {
                throw new ServiceException("该供应商正在检查，请稍后再试");
            }
        } catch (ServiceException ex) {
            throw ex;
        } catch (Exception ex) {
            log.warn("供应商余额检查锁不可用，继续执行。providerId={}", providerId, ex);
        }
        try {
            return doCheckProvider(providerId);
        } finally {
            if (locked) {
                try {
                    redisCache.deleteObjectIfValueEquals(lockKey, lockToken);
                } catch (Exception ex) {
                    log.warn("供应商余额检查锁释放失败。providerId={}", providerId, ex);
                }
            }
        }
    }

    private Map<String, Object> doCheckProvider(Long providerId) {
        if (!getSettings().isEnabled()) {
            throw new ServiceException("余额监控当前已关闭");
        }
        ProviderBalanceConfig config = requireMonitoring(findConfig(providerId));
        if (isOfficialPaused(config)) throw new ServiceException("官方余额接口异常，恢复查询后可重新检查");
        Map<String, Object> capabilities = upstreamOperationsService.capabilities(providerId);
        boolean officialSupported = supportsOfficial(capabilities);
        OfficialCheck official = officialSupported ? checkOfficialBalance(config, capabilities) : null;
        SavedCheck saved = transactions.execute(status -> saveCheck(config, official));
        if (saved.recovery() != null) {
            dispatch.withProviderLock(providerId, () -> {
                ProviderBalanceConfig current = findConfig(providerId);
                if (monitoringActive(current)) sendIncident(saved.recovery(), current, true);
            });
        }
        if (Boolean.TRUE.equals(saved.response().get("officialPaused"))) notifyOfficialOutage(providerId);
        else if (!Boolean.TRUE.equals(saved.response().get("usagePending"))) notifyDueIncident(providerId);
        return saved.response();
    }

    private record OfficialCheck(String currency, BigDecimal balance, String source, String precision,
                                 Map<String, Object> detail, String error) { }

    private record SavedCheck(Map<String, Object> response, ProviderBalanceIncident recovery) { }

    private OfficialCheck checkOfficialBalance(ProviderBalanceConfig config, Map<String, Object> capabilities) {
        Long providerId = config.getProviderId();
        String currency = balanceCurrency(capabilities, config.getCurrency());
        try {
            boolean packages = "RESOURCE_UNITS".equals(capabilities.get("balanceUnit"));
            // 资源包可能早于最近一个月购买，监控必须覆盖历史购买记录。
            Map<String, Object> raw = upstreamOperationsService.balance(providerId, packages ? 1L : null, null, null);
            if (raw != null && Boolean.TRUE.equals(raw.get("unlimited"))) {
                return new OfficialCheck(currency, null, SOURCE_UNLIMITED, "EXACT", null, null);
            }
            BigDecimal balance = OfficialBalanceReader.read(raw, currency, System.currentTimeMillis());
            return new OfficialCheck(currency, balance, "API", packages ? "ESTIMATED" : "EXACT", raw, null);
        } catch (Exception ex) {
            return new OfficialCheck(currency, null, null, "UNKNOWN", null,
                    StrUtil.blankToDefault(safeText(ex.getMessage(), 200), "官方余额查询失败"));
        }
    }

    private SavedCheck saveCheck(ProviderBalanceConfig checked, OfficialCheck official) {
        Long providerId = checked.getProviderId();
        ProviderBalanceConfig config = requireMonitoring(findConfigForUpdate(providerId));
        if (isOfficialPaused(config) || !Objects.equals(config.getOfficialFailureCount(), checked.getOfficialFailureCount())
                || !Objects.equals(config.getCurrency(), checked.getCurrency())
                || !Objects.equals(config.getManualBalanceAt(), checked.getManualBalanceAt())
                || !Objects.equals(config.getManualBalanceAmount(), checked.getManualBalanceAmount())) {
            throw new ServiceException("余额查询配置已更新，请重新检查");
        }
        BigDecimal balance = official == null ? null : official.balance();
        String source = official == null ? null : official.source();
        String queryError = official == null ? null : official.error();
        String currency = official == null ? MANUAL_CURRENCY : official.currency();
        if (official != null) {
            String snapshotStatus = SOURCE_UNLIMITED.equals(source) ? "UNLIMITED" : source == null ? "UNAVAILABLE" : "SUCCESS";
            saveSnapshot(config, currency, balance, "API", snapshotStatus, official.precision(), official.detail(), queryError);
            if (hasManualBalance(config)) clearManualBalance(config);
        } else if (hasManualBalance(config)) {
            if (reconcileProviderCosts(config)) {
                return new SavedCheck(Map.of("providerId", providerId, "usagePending", true), null);
            }
            balance = normalize(config.getManualBalanceAmount().add(
                    value(ledgerMapper.sumBalanceDelta(providerId, currency, config.getManualBalanceAt()))));
            source = "SIMULATED";
            saveSnapshot(config, currency, balance, source, "SUCCESS", "ESTIMATED", null, null);
        }
        config.setCurrentBalance(balance);
        config.setCurrentSource(source);
        Date checkedAt = new Date();
        config.setLastCheckTime(checkedAt);
        config.setLastError(queryError);
        ProviderBalanceIncident recovery = null;
        if (SOURCE_UNLIMITED.equals(source)) {
            config.setLastSuccessTime(checkedAt);
            config.setConsecutiveLow(0);
            config.setCurrentStatus(STATUS_NORMAL);
            recovery = resolveIncidentIfRecovered(config, null, source);
        } else if (balance != null) {
            config.setLastSuccessTime(checkedAt);
            if (currency.equals(config.getCurrency())) {
                recovery = evaluateNumericBalance(config, balance, source);
            }
        } else {
            config.setConsecutiveLow(0);
        }
        if (official != null) {
            int failures = queryError == null ? 0 : Objects.requireNonNullElse(config.getOfficialFailureCount(), 0) + 1;
            config.setOfficialFailureCount(failures);
            if (failures >= OFFICIAL_FAILURE_LIMIT) config.setOfficialOutageId(UUID.randomUUID().toString());
            configMapper.update(null, Wrappers.<ProviderBalanceConfig>lambdaUpdate()
                    .eq(ProviderBalanceConfig::getId, config.getId())
                    .set(ProviderBalanceConfig::getOfficialFailureCount, failures)
                    .set(ProviderBalanceConfig::getOfficialOutageId, config.getOfficialOutageId()));
        }
        persistCheckState(config);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("providerId", providerId);
        result.put("balance", balance);
        result.put("unlimited", SOURCE_UNLIMITED.equals(source));
        result.put("currency", currency);
        result.put("source", source);
        result.put("status", config.getCurrentStatus());
        result.put("queryError", queryError);
        result.put("officialPaused", isOfficialPaused(config));
        result.put("officialFailureCount", config.getOfficialFailureCount());
        return new SavedCheck(result, recovery);
    }

    /** 真实请求被明确余额不足规则命中时调用；只处理已勾选且开启错误规则检测的供应商。 */
    @Transactional(rollbackFor = Exception.class)
    public void handleBalanceError(String providerCode, String modelCode, String taskId) {
        if (!getSettings().isEnabled() || StrUtil.isBlank(providerCode)) {
            return;
        }
        AidAiProvider provider = providerService.getOne(Wrappers.<AidAiProvider>lambdaQuery()
                .eq(AidAiProvider::getProviderCode, providerCode).last("limit 1"));
        if (provider == null) {
            return;
        }
        ProviderBalanceConfig config = findConfig(provider.getId());
        if (!monitoringActive(config) || isOfficialPaused(config) || !Objects.equals(config.getErrorRuleEnabled(), 1)) {
            return;
        }
        try {
            if (!redisCache.setCacheObjectIfAbsent(ERROR_TRIGGER_CACHE_PREFIX + provider.getId(), "1", 15,
                    TimeUnit.SECONDS)) {
                return;
            }
        } catch (Exception ex) {
            log.warn("供应商余额错误去重不可用，继续记录。providerId={}", provider.getId(), ex);
        }
        config = findConfigForUpdate(provider.getId());
        if (!monitoringActive(config) || isOfficialPaused(config) || !Objects.equals(config.getErrorRuleEnabled(), 1)) {
            return;
        }
        String reason = "供应商返回余额不足" + (StrUtil.isBlank(modelCode) ? "" : "，触发模型：" + safeText(modelCode, 80));
        config.setCurrentStatus(STATUS_CRITICAL);
        config.setCurrentSource("ERROR_RULE");
        config.setCurrentBalance(null);
        config.setLastCheckTime(new Date());
        config.setLastError(reason);
        configMapper.update(null, Wrappers.<ProviderBalanceConfig>lambdaUpdate()
                .eq(ProviderBalanceConfig::getId, config.getId())
                .set(ProviderBalanceConfig::getCurrentStatus, STATUS_CRITICAL)
                .set(ProviderBalanceConfig::getCurrentSource, "ERROR_RULE")
                .set(ProviderBalanceConfig::getCurrentBalance, null)
                .set(ProviderBalanceConfig::getLastCheckTime, config.getLastCheckTime())
                .set(ProviderBalanceConfig::getLastError, reason));
        openOrUpdateIncident(config, STATUS_CRITICAL, "ERROR_RULE", null,
                null, reason);
    }

    public void testRecipient(Long recipientId) {
        ProviderBalanceRecipient recipient = recipientMapper.selectById(recipientId);
        if (recipient == null) {
            throw new ServiceException("提醒人不存在");
        }
        assertChannelEnabled(recipient.getChannel());
        var outcome = sendOne(recipient, null, "余额监控测试",
                "这是一条供应商余额监控测试消息，收到此消息表示通道配置可用。", "测试",
                "通道测试", DATE_TIME.format(LocalDateTime.now()), "TEST:" + UUID.randomUUID());
        recordDelivery(null, null, recipient, "TEST", outcome);
        if (outcome.state() != State.SUCCESS) {
            log.info("供应商余额提醒通道测试失败: recipientId={}, reason={}", recipientId, outcome.error());
            throw new ServiceException("测试发送失败");
        }
    }

    /** 成功终态事件在事务提交后产生，台账写入失败只记录日志，不反向影响用户任务。 */
    @EventListener
    public void onMediaTaskCompleted(MediaTaskCompletedEvent event) {
        costRecorder.execute(() -> {
            try {
                if (!getSettings().isEnabled() || event.getTaskId() == null) return;
                AidMediaTask task = mediaTaskMapper.selectById(event.getTaskId());
                if (task == null || !("SUCCEEDED".equals(task.getStatus()) || "FAILED".equals(task.getStatus()))) return;
                BillingSnapshot snapshot = readBillingSnapshot(task);
                if (snapshot == null || snapshot.getModelId() == null) return;
                Long providerId = effectiveTaskProviderId(task, snapshot);
                if (providerId == null) return;
                ProviderBalanceConfig config = findConfig(providerId);
                if (!monitoringActive(config) || !hasManualBalance(config)) return;
                AidAiProvider provider = providerService.getById(providerId);
                if (provider == null || supportsOfficial(upstreamOperationsService.balanceCapabilities(provider))) return;
                transactions.executeWithoutResult(status -> {
                    ProviderBalanceConfig current = findConfigForUpdate(providerId);
                    if (monitoringActive(current) && hasManualBalance(current)) {
                        recordTaskCost(current, task, snapshot);
                    }
                });
            } catch (Exception ex) {
                log.error("供应商成本记录失败: taskId={}", event.getTaskId(), ex);
            }
        });
    }

    private Long effectiveTaskProviderId(AidMediaTask task, BillingSnapshot snapshot) {
        try {
            if (StrUtil.isNotBlank(task.getProviderRouteSnapshotJson())) {
                var route = JSON.parseObject(task.getProviderRouteSnapshotJson());
                if (route != null) {
                    Long relayId = route.getLong("officialRelayProviderId");
                    if (relayId != null) return relayId;
                    Long providerId = route.getLong("providerId");
                    if (providerId != null) return providerId;
                }
            }
        } catch (RuntimeException ex) {
            return null;
        }
        AidAiModel model = modelService.getById(snapshot.getModelId());
        return model == null ? null : model.getProviderId();
    }

    private BillingSnapshot readBillingSnapshot(AidMediaTask task) {
        if (StrUtil.isBlank(task.getBillingSnapshotJson())) return null;
        try {
            return JSON.parseObject(task.getBillingSnapshotJson(), BillingSnapshot.class);
        } catch (RuntimeException ex) {
            return null;
        }
    }

    private void recordTaskCost(ProviderBalanceConfig config, AidMediaTask task, BillingSnapshot snapshot) {
        Date occurredAt = task.getTerminalTime() == null ? task.getUpdateTime() : task.getTerminalTime();
        if (occurredAt == null || !occurredAt.after(config.getManualBalanceAt())) return;
        BigDecimal cost = upstreamCost(snapshot, "SUCCEEDED".equals(task.getStatus()));
        boolean verified = cost != null && cost.signum() >= 0 && cost.compareTo(MAX_AMOUNT) <= 0;
        if (!verified) cost = BigDecimal.ZERO;
        ProviderCostLedger entry = new ProviderCostLedger();
        entry.setEventKey("MEDIA_TASK_SUCCESS:" + task.getId());
        entry.setProviderId(config.getProviderId());
        entry.setModelId(snapshot == null ? null : snapshot.getModelId());
        entry.setTaskId(task.getId());
        entry.setModelCode(task.getModelName());
        entry.setEntryType("COST");
        entry.setAmount(cost);
        entry.setBalanceDelta(cost.negate());
        entry.setCurrency(MANUAL_CURRENCY);
        entry.setPrecisionType(verified ? "EXACT" : "UNVERIFIED");
        entry.setOccurredAt(occurredAt);
        entry.setCreateBy("system");
        entry.setCreateTime(new Date());
        try {
            ledgerMapper.insert(entry);
        } catch (DuplicateKeyException ignored) {
            // 完成事件与补偿检查可以并发，按任务幂等。
        }
    }

    private BigDecimal upstreamCost(BillingSnapshot snapshot, boolean succeeded) {
        if (snapshot == null) return null;
        if (snapshot.getProviderActualCostCny() != null) return normalize(snapshot.getProviderActualCostCny());
        if (!succeeded || "TOKEN".equals(snapshot.getMeterType()) || snapshot.getCompositeVideoTokens() != null) return null;
        if ("PER_IMAGE".equals(snapshot.getMeterType()) && snapshot.getUnitPrice() != null) {
            Integer count = snapshot.getSettledImageCount() != null
                    ? snapshot.getSettledImageCount() : snapshot.getActualImageCount();
            return count == null ? null : normalize(snapshot.getUnitPrice()
                    .multiply(BigDecimal.valueOf(count)).add(value(snapshot.getInputMediaAmount())));
        }
        if ("PER_SECOND".equals(snapshot.getMeterType()) && snapshot.getPricePerSecond() != null) {
            BigDecimal duration = snapshot.getActualDurationExactSeconds();
            if (duration == null && snapshot.getActualDurationSeconds() != null) {
                duration = BigDecimal.valueOf(snapshot.getActualDurationSeconds());
            }
            return duration == null ? null : normalize(snapshot.getPricePerSecond().multiply(duration)
                    .add(value(snapshot.getInputMediaAmount())));
        }
        return "FIXED".equals(snapshot.getBillingMode()) ? normalize(snapshot.getBaseAmount()) : null;
    }

    private ProviderBalanceIncident evaluateNumericBalance(ProviderBalanceConfig config, BigDecimal balance, String source) {
        String severity = STATUS_NORMAL;
        BigDecimal threshold = null;
        String reason = null;
        if (config.getCriticalThreshold() != null && balance.compareTo(config.getCriticalThreshold()) <= 0) {
            severity = STATUS_CRITICAL;
            threshold = config.getCriticalThreshold();
            reason = "余额达到或低于严重阈值";
        } else if (config.getWarningThreshold() != null && balance.compareTo(config.getWarningThreshold()) <= 0) {
            severity = STATUS_WARNING;
            threshold = config.getWarningThreshold();
            reason = "余额达到或低于预警阈值";
        }
        if (STATUS_NORMAL.equals(severity)) {
            config.setConsecutiveLow(0);
            ProviderBalanceIncident incident = currentIncident(config.getProviderId());
            BigDecimal recovery = config.getRecoveryThreshold() == null
                    ? config.getWarningThreshold() : config.getRecoveryThreshold();
            if (incident != null && (isUnverifiedRecovery(incident, source)
                    || recovery != null && balance.compareTo(recovery) < 0)) {
                config.setCurrentStatus(incident.getSeverity());
                return null;
            }
            config.setCurrentStatus(STATUS_NORMAL);
            return resolveIncidentIfRecovered(config, balance, source);
        }
        int lowCount = Objects.requireNonNullElse(config.getConsecutiveLow(), 0) + 1;
        config.setConsecutiveLow(lowCount);
        config.setCurrentStatus(severity);
        int confirm = Math.max(1, Objects.requireNonNullElse(config.getConfirmCount(), 2));
        if (lowCount >= confirm) {
            openOrUpdateIncident(config, severity, source, balance, threshold, reason);
        }
        return null;
    }

    private void openOrUpdateIncident(ProviderBalanceConfig config, String severity, String source,
                                      BigDecimal balance, BigDecimal threshold, String reason) {
        Date now = new Date();
        ProviderBalanceIncident incident = currentIncident(config.getProviderId());
        if (incident == null) {
            ProviderBalanceIncident created = new ProviderBalanceIncident();
            created.setProviderId(config.getProviderId());
            created.setSeverity(severity);
            created.setStatus("OPEN");
            created.setTriggerSource(source);
            created.setBalance(balance);
            created.setThresholdAmount(threshold);
            created.setCurrency(config.getCurrency());
            created.setReason(safeText(reason, 300));
            created.setOpenedAt(now);
            created.setLastTriggeredAt(now);
            created.setCreateBy("system");
            created.setCreateTime(now);
            try {
                incidentMapper.insert(created);
                return;
            } catch (DuplicateKeyException ex) {
                incident = currentIncidentForUpdate(config.getProviderId());
                if (incident == null) throw ex;
            }
        }
        for (int attempt = 0; attempt < 2 && incident != null; attempt++) {
            if (isUnverifiedRecovery(incident, config.getCurrentSource())) return;
            var update = Wrappers.<ProviderBalanceIncident>lambdaUpdate()
                    .eq(ProviderBalanceIncident::getId, incident.getId())
                    .in(ProviderBalanceIncident::getStatus, "OPEN", "ACKED")
                    .eq(ProviderBalanceIncident::getSeverity, incident.getSeverity())
                    .set(ProviderBalanceIncident::getSeverity, severity)
                    .set(ProviderBalanceIncident::getTriggerSource, source)
                    .set(ProviderBalanceIncident::getBalance, balance)
                    .set(ProviderBalanceIncident::getThresholdAmount, threshold)
                    .set(ProviderBalanceIncident::getCurrency, config.getCurrency())
                    .set(ProviderBalanceIncident::getReason, safeText(reason, 300))
                    .set(ProviderBalanceIncident::getLastTriggeredAt, now)
                    .set(ProviderBalanceIncident::getUpdateTime, now);
            if (STATUS_WARNING.equals(incident.getSeverity()) && STATUS_CRITICAL.equals(severity)) {
                update.set(ProviderBalanceIncident::getStatus, "OPEN")
                        .set(ProviderBalanceIncident::getAcknowledgedAt, null)
                        .set(ProviderBalanceIncident::getAcknowledgedBy, null)
                        .set(ProviderBalanceIncident::getLastNotifiedAt, null)
                        .set(ProviderBalanceIncident::getNextNotifyAt, null)
                        .setSql("notification_round = notification_round + 1");
            }
            if (incidentMapper.update(null, update) != 0) return;
            incident = currentIncident(config.getProviderId());
        }
    }

    private void notifyDueIncident(Long providerId) {
        dispatch.withProviderLock(providerId, () -> {
            ProviderBalanceConfig current = findConfig(providerId);
            if (!monitoringActive(current) || isOfficialPaused(current) || isSilenced(current)) return;
            ProviderBalanceIncident incident = currentIncident(current.getProviderId());
            if (incident == null || "FORECAST".equals(incident.getTriggerSource()) || incident.getNextNotifyAt() != null && incident.getNextNotifyAt().after(new Date())) return;
            if (!"ERROR_RULE".equals(incident.getTriggerSource()) && current.getCurrentBalance() == null) return;
            if ("API".equals(incident.getTriggerSource()) && !"API".equals(current.getCurrentSource())) return;
            sendIncident(incident, current, false);
        });
    }

    private void notifyOfficialOutage(Long providerId) {
        if (!mailEnabled()) return;
        dispatch.withProviderLock(providerId, () -> {
            ProviderBalanceConfig config = findConfig(providerId);
            if (!monitoringActive(config) || !isOfficialPaused(config)) return;
            List<ProviderBalanceRecipient> recipients = activeRecipients(providerId, false).stream()
                    .filter(recipient -> "EMAIL".equals(recipient.getChannel())).toList();
            if (recipients.isEmpty()) return;
            String prefix = "API_OUTAGE:" + config.getOfficialOutageId() + ":";
            var deliveries = dispatch.find(recipients, prefix);
            var provider = providerService.getById(providerId);
            String name = provider == null ? "供应商#" + providerId : provider.getProviderName();
            String title = name + "官方余额接口异常";
            String content = "官方余额接口连续查询失败 3 次，已暂停监控。请检查供应商凭证与接口配置，"
                    + "然后在后台「供应商余额监控」点击「恢复查询」。";
            int retryMinutes = getSettings().getFailureRetryMinutes();
            for (var recipient : recipients) {
                String key = prefix + recipient.getId();
                if (!dispatch.isDue(deliveries.get(key), retryMinutes)) continue;
                dispatch.send(key, deliveries.get(key), null, providerId, recipient, "API_OUTAGE", retryMinutes,
                        () -> assertChannelEnabled("EMAIL"),
                        () -> sendOne(recipient, provider, title, content, "", "", "", key));
            }
        });
    }

    private ProviderBalanceIncident resolveIncidentIfRecovered(ProviderBalanceConfig config, BigDecimal balance, String source) {
        ProviderBalanceIncident incident = currentIncident(config.getProviderId());
        BigDecimal recovery = config.getRecoveryThreshold() == null ? config.getWarningThreshold() : config.getRecoveryThreshold();
        if (incident == null || isUnverifiedRecovery(incident, source)) return null;
        boolean unlimited = SOURCE_UNLIMITED.equals(source);
        if (!unlimited && (recovery == null || balance.compareTo(recovery) < 0)) return null;
        if (unlimited && "ERROR_RULE".equals(incident.getTriggerSource())) return null;
        BigDecimal threshold = unlimited ? null : recovery;
        String reason = unlimited ? "官方额度已确认为不限额" : "余额已达到恢复阈值";
        Date now = new Date();
        int resolved = incidentMapper.update(null, Wrappers.<ProviderBalanceIncident>lambdaUpdate()
                .eq(ProviderBalanceIncident::getId, incident.getId())
                .in(ProviderBalanceIncident::getStatus, "OPEN", "ACKED")
                .eq(ProviderBalanceIncident::getLastTriggeredAt, incident.getLastTriggeredAt())
                .set(ProviderBalanceIncident::getStatus, "RESOLVED")
                .set(ProviderBalanceIncident::getBalance, balance)
                .set(ProviderBalanceIncident::getTriggerSource, source)
                .set(ProviderBalanceIncident::getThresholdAmount, threshold)
                .set(ProviderBalanceIncident::getReason, reason)
                .set(ProviderBalanceIncident::getNextNotifyAt, null)
                .set(ProviderBalanceIncident::getResolvedAt, now)
                .set(ProviderBalanceIncident::getUpdateTime, now));
        if (resolved == 0 || "FORECAST".equals(incident.getTriggerSource())) return null;
        incident.setBalance(balance);
        incident.setTriggerSource(source);
        incident.setThresholdAmount(threshold);
        incident.setReason(reason);
        incident.setResolvedAt(now);
        return incident;
    }

    private static boolean isUnverifiedRecovery(ProviderBalanceIncident incident, String newSource) {
        return "SIMULATED".equals(newSource)
                && ("API".equals(incident.getTriggerSource()) || "ERROR_RULE".equals(incident.getTriggerSource()));
    }

    private void sendIncident(ProviderBalanceIncident incident, ProviderBalanceConfig config, boolean recovery) {
        AidAiProvider provider = providerService.selectAidAiProviderById(config.getProviderId());
        if (provider == null) return;
        ProviderBalanceSettings settings = getSettings();
        List<ProviderBalanceRecipient> recipients = activeRecipients(config.getProviderId(), false);
        String type = recovery ? "RECOVERY" : "ALERT";
        String prefix = type + ":" + incident.getId() + ":" + (recovery ? 0 : incident.getNotificationRound()) + ":";
        Map<String, ProviderBalanceDelivery> deliveries = dispatch.find(recipients, prefix);
        int repeatMinutes = Math.max(5, Objects.requireNonNullElse(config.getRepeatIntervalMinutes(),
                settings.getDefaultRepeatIntervalMinutes()));
        Set<Long> previousSuccess = recovery ? Set.of() : previousAlertSuccess(incident, repeatMinutes);
        String balance = SOURCE_UNLIMITED.equals(incident.getTriggerSource()) ? "不限额"
                : amountText(incident.getBalance(), incident.getCurrency());
        String source = balanceSourceName(incident.getTriggerSource(), incident.getCurrency());
        String title = recovery ? "供应商余额恢复"
                : switch (incident.getTriggerSource()) {
                    case "FORECAST" -> "供应商余额预计耗尽";
                    case "ERROR_RULE" -> "供应商拒单｜余额不足";
                    default -> source + (STATUS_CRITICAL.equals(incident.getSeverity()) ? "严重不足" : "预警");
                };
        Date observed = recovery ? incident.getResolvedAt() : incident.getLastTriggeredAt();
        String time = DateUtils.parseDateToStr("yyyy-MM-dd HH:mm:ss", observed);
        String content = "供应商：" + provider.getProviderName() + "；来源：" + source + "；采样值：" + balance
                + (incident.getThresholdAmount() == null ? "" : "；阈值：" + amountText(incident.getThresholdAmount(), incident.getCurrency()))
                + "；" + incident.getReason() + "；采样或触发时间：" + time;
        boolean retry = recipients.isEmpty();
        Date latestSuccess = incident.getLastNotifiedAt();
        if (!recovery && incident.getLastNotifiedAt() != null && deliveries.isEmpty()) title += "｜周期提醒";
        String messageTitle = title;
        for (ProviderBalanceRecipient recipient : recipients) {
            if (previousSuccess.contains(recipient.getId())) continue;
            String key = prefix + recipient.getId();
            ProviderBalanceDelivery existing = deliveries.get(key);
            State state = dispatch.send(key, existing, incident.getId(), provider.getId(), recipient,
                    type, recovery ? null : settings.getFailureRetryMinutes(),
                    () -> assertChannelEnabled(recipient.getChannel()),
                    () -> sendOne(recipient, provider, messageTitle, content, balance,
                            recovery ? source + "已恢复" : messageTitle, time, key));
            retry |= state == State.FAILED;
            if (state == State.SUCCESS) {
                Date succeeded = existing != null && State.SUCCESS.name().equals(existing.getStatus())
                        ? existing.getSucceededAt() : new Date();
                if (succeeded != null && (latestSuccess == null || succeeded.after(latestSuccess))) {
                    latestSuccess = succeeded;
                }
            }
        }
        if (recovery) return;
        Date now = new Date();
        var schedule = Wrappers.<ProviderBalanceIncident>lambdaUpdate()
                .eq(ProviderBalanceIncident::getId, incident.getId())
                .in(ProviderBalanceIncident::getStatus, "OPEN", "ACKED")
                .eq(ProviderBalanceIncident::getNotificationRound, incident.getNotificationRound())
                .set(ProviderBalanceIncident::getNextNotifyAt,
                        new Date(now.getTime() + (retry ? Math.max(1, settings.getFailureRetryMinutes()) : repeatMinutes) * 60_000L))
                .set(ProviderBalanceIncident::getUpdateBy, "system")
                .set(ProviderBalanceIncident::getUpdateTime, now);
        if (incident.getNextNotifyAt() == null) schedule.isNull(ProviderBalanceIncident::getNextNotifyAt);
        else schedule.eq(ProviderBalanceIncident::getNextNotifyAt, incident.getNextNotifyAt());
        if (latestSuccess != null && !Objects.equals(latestSuccess, incident.getLastNotifiedAt())) {
            schedule.set(ProviderBalanceIncident::getLastNotifiedAt, latestSuccess);
        }
        if (!retry) schedule.setSql("notification_round = notification_round + 1");
        incidentMapper.update(null, schedule);
    }

    private Set<Long> previousAlertSuccess(ProviderBalanceIncident incident, int repeatMinutes) {
        Date last = incident.getLastNotifiedAt();
        if (incident.getNotificationRound() != 1L || last == null
                || last.getTime() + repeatMinutes * 60_000L <= System.currentTimeMillis()) return Set.of();
        return deliveryMapper.selectList(Wrappers.<ProviderBalanceDelivery>lambdaQuery()
                        .select(ProviderBalanceDelivery::getRecipientId)
                        .eq(ProviderBalanceDelivery::getIncidentId, incident.getId())
                        .eq(ProviderBalanceDelivery::getDeliveryType, "ALERT")
                        .eq(ProviderBalanceDelivery::getStatus, State.SUCCESS.name())
                        .isNull(ProviderBalanceDelivery::getDedupKey)
                        .ge(ProviderBalanceDelivery::getAttemptedAt, last))
                .stream().map(ProviderBalanceDelivery::getRecipientId).collect(Collectors.toSet());
    }

    private static String balanceSourceName(String source, String unit) {
        return switch (Objects.requireNonNullElse(source, "")) {
            case SOURCE_UNLIMITED -> "官方额度";
            case "API" -> "RESOURCE_UNITS".equals(unit) ? "官方资源包余量（汇总估算）" : "官方余额";
            case "SIMULATED" -> "模拟余额（估算）";
            case "FORECAST" -> "预计耗尽（估算）";
            case "ERROR_RULE" -> "因服务商余额不足被拒绝";
            default -> "未取得余额";
        };
    }

    private String amountText(BigDecimal amount, String unit) {
        if (amount == null) return "未取得余额";
        return normalize(amount).toPlainString() + " " + StrUtil.nullToEmpty(unit);
    }

    private ProviderBalanceDispatch.Outcome sendOne(ProviderBalanceRecipient recipient, AidAiProvider provider,
                                    String title, String content, String balanceText, String statusText,
                                    String observedAt, String key) {
        if ("EMAIL".equals(recipient.getChannel())) {
            String html = "<div style=\"font-family:Arial,sans-serif;line-height:1.7\"><h2>"
                    + HtmlUtils.htmlEscape(title) + "</h2><p>" + HtmlUtils.htmlEscape(content)
                    + "</p><p>本消息由供应商余额监控自动发送。</p></div>";
            String messageId = mailTemplateFactory.sendHtml(recipient.getTargetValue(), "[AID] " + title, html);
            return new ProviderBalanceDispatch.Outcome(State.SUCCESS, messageId, null);
        }
        ProviderBalanceSettings settings = getSettings();
        if ("SMS".equals(recipient.getChannel())) {
            if (StrUtil.isBlank(settings.getSmsTemplateId())) {
                return new ProviderBalanceDispatch.Outcome(State.FAILED, null, "余额提醒短信模板未配置");
            }
            Map<String, String> params = new LinkedHashMap<>();
            params.put("provider", provider == null ? "供应商" : safeText(provider.getProviderName(), 20));
            params.put("balance", balanceText);
            params.put("status", statusText);
            SmsResult result = smsTemplateFactory.send(recipient.getTargetValue(), settings.getSmsTemplateId(), params);
            if (result == null || StrUtil.isBlank(result.getResponse()) || "短信宝连接失败".equals(result.getMessage())) {
                return new ProviderBalanceDispatch.Outcome(State.UNKNOWN, null, "未能确认短信受理结果");
            }
            return new ProviderBalanceDispatch.Outcome(result.isSuccess() ? State.SUCCESS : State.FAILED, null,
                    result.isSuccess() ? null : result.getMessage());
        }
        if ("WECHAT".equals(recipient.getChannel())) {
            if (StrUtil.isBlank(settings.getWechatTemplateId())) {
                return new ProviderBalanceDispatch.Outcome(State.FAILED, null, "微信模板 ID 未配置");
            }
            WechatTemplatePayload payload = new WechatTemplatePayload();
            payload.setOpenid(recipient.getTargetValue());
            payload.setTemplateId(settings.getWechatTemplateId());
            payload.setUrl(settings.getWechatJumpUrl());
            payload.setClientMsgId("pbal_" + sha256(key).substring(0, 32));
            payload.getData().put(settings.getWechatProviderField(), provider == null ? "余额监控测试" : provider.getProviderName());
            payload.getData().put(settings.getWechatBalanceField(), balanceText);
            payload.getData().put(settings.getWechatStatusField(), statusText);
            payload.getData().put(settings.getWechatTimeField(), observedAt);
            WechatTemplateSendResult result = wechatSender.send(payload);
            if (result == null || result.getErrcode() == null || result.getErrcode() == -1 || result.getErrcode() == -2) {
                return new ProviderBalanceDispatch.Outcome(State.UNKNOWN, null, "未能确认微信受理结果");
            }
            return new ProviderBalanceDispatch.Outcome(result.success() ? State.SUCCESS : State.FAILED,
                    result.getMsgid() == null ? null : String.valueOf(result.getMsgid()),
                    result.success() ? null : result.getErrmsg());
        }
        return new ProviderBalanceDispatch.Outcome(State.FAILED, null, "不支持的通知渠道");
    }

    private void sendDailyReportIfDue(ProviderBalanceSettings settings) {
        if (!settings.isDailyReportEnabled() || !mailEnabled()) {
            return;
        }
        LocalTime reportTime = parseReportTime(settings.getDailyReportTime());
        if (LocalTime.now().isBefore(reportTime)) {
            return;
        }
        List<ProviderBalanceRecipient> recipients = activeRecipients(null, true).stream()
                .filter(v -> "EMAIL".equals(v.getChannel())).toList();
        if (recipients.isEmpty()) {
            return;
        }
        LocalDate today = LocalDate.now();
        String prefix = "DAILY:" + today + ":";
        var deliveries = dispatch.find(recipients, prefix);
        Date dayStart = Date.from(today.atStartOfDay(ZoneId.systemDefault()).toInstant());
        Set<Long> previousRecipients = deliveryMapper.selectList(Wrappers.<ProviderBalanceDelivery>lambdaQuery()
                        .select(ProviderBalanceDelivery::getRecipientId)
                        .in(ProviderBalanceDelivery::getRecipientId, recipients.stream().map(ProviderBalanceRecipient::getId).toList())
                        .eq(ProviderBalanceDelivery::getDeliveryType, "DAILY")
                        .eq(ProviderBalanceDelivery::getStatus, State.SUCCESS.name())
                        .isNull(ProviderBalanceDelivery::getDedupKey)
                        .ge(ProviderBalanceDelivery::getAttemptedAt, dayStart))
                .stream().map(ProviderBalanceDelivery::getRecipientId).collect(Collectors.toSet());
        List<ProviderBalanceRecipient> dueRecipients = recipients.stream()
                .filter(recipient -> !previousRecipients.contains(recipient.getId()))
                .filter(recipient -> dispatch.isDue(deliveries.get(prefix + recipient.getId()), settings.getFailureRetryMinutes()))
                .toList();
        if (dueRecipients.isEmpty()) return;
        List<ProviderBalanceConfig> configs = configMapper.selectList(Wrappers.<ProviderBalanceConfig>lambdaQuery()
                .select(ProviderBalanceConfig::getProviderId, ProviderBalanceConfig::getCurrentBalance,
                        ProviderBalanceConfig::getCurrency,
                        ProviderBalanceConfig::getCurrentSource, ProviderBalanceConfig::getCurrentStatus,
                        ProviderBalanceConfig::getLastCheckTime,
                        ProviderBalanceConfig::getLastError, ProviderBalanceConfig::getOfficialOutageId)
                .eq(ProviderBalanceConfig::getEnabled, 1)
                .eq(ProviderBalanceConfig::getNotificationEnabled, 1));
        if (configs.isEmpty()) return;
        Map<Long, AidAiProvider> providers = providerService.list(
                        Wrappers.<AidAiProvider>lambdaQuery().select(AidAiProvider::getId, AidAiProvider::getProviderName,
                                        AidAiProvider::getProviderCode, AidAiProvider::getTaskQuerySuffix)
                                .in(AidAiProvider::getId, configs.stream().map(ProviderBalanceConfig::getProviderId).toList()))
                .stream().collect(Collectors.toMap(AidAiProvider::getId, provider -> provider));
        for (ProviderBalanceRecipient recipient : dueRecipients) {
            Set<Long> subscribed = parseProviderIds(recipient.getProviderIds());
            List<ProviderBalanceConfig> reportRows = configs.stream()
                    .filter(v -> subscribed.contains(v.getProviderId())).toList();
            if (reportRows.isEmpty()) continue;
            String key = prefix + recipient.getId();
            dispatch.send(key, deliveries.get(key), null, null, recipient, "DAILY", settings.getFailureRetryMinutes(),
                    () -> assertChannelEnabled("EMAIL"), () -> {
                        String html = buildDailyReport(reportRows, providers);
                        String messageId = mailTemplateFactory.sendHtml(recipient.getTargetValue(),
                                "[AID] 供应商余额日报 " + today, html);
                        return new ProviderBalanceDispatch.Outcome(State.SUCCESS, messageId, null);
                    });
        }
    }

    private String buildDailyReport(List<ProviderBalanceConfig> configs, Map<Long, AidAiProvider> providers) {
        StringBuilder html = new StringBuilder("<div><h2>供应商余额日报</h2><p>").append(LocalDate.now()).append("</p>")
                .append("<table border=\"1\" cellpadding=\"8\" style=\"border-collapse:collapse\"><thead><tr>")
                .append("<th>供应商</th><th>余额来源</th><th>当前余额</th><th>现状</th><th>最近检查</th>")
                .append("</tr></thead><tbody>");
        for (ProviderBalanceConfig config : configs) {
            AidAiProvider provider = providers.get(config.getProviderId());
            if (provider == null) continue;
            Map<String, Object> capabilities = upstreamOperationsService.balanceCapabilities(provider);
            boolean official = supportsOfficial(capabilities);
            boolean current = matchesMode(config, official);
            boolean unlimited = current && SOURCE_UNLIMITED.equals(config.getCurrentSource());
            boolean failed = current && official && StrUtil.isNotBlank(config.getLastError());
            BigDecimal amount = current ? config.getCurrentBalance() : null;
            String balance = isOfficialPaused(config) ? "暂不可查询" : unlimited ? "不限额" : failed ? "查询失败"
                    : amountText(amount, balanceCurrency(capabilities, config.getCurrency()));
            String time = config.getLastCheckTime() == null ? "尚未检查"
                    : DateUtils.parseDateToStr("yyyy-MM-dd HH:mm:ss", config.getLastCheckTime());
            String status = isOfficialPaused(config) ? "官方接口异常，检查配置后在供应商余额监控中恢复查询"
                    : "ERROR_RULE".equals(config.getCurrentSource()) ? "因服务商余额不足被拒绝"
                    : unlimited ? "不限额" : amount == null ? "余额未知" : severityName(config.getCurrentStatus());
            html.append("<tr><td>").append(HtmlUtils.htmlEscape(provider.getProviderName()))
                    .append("</td><td>").append(official ? "官方接口" : "按用量估算")
                    .append("</td><td>").append(HtmlUtils.htmlEscape(balance))
                    .append("</td><td>").append(HtmlUtils.htmlEscape(status))
                    .append("</td><td>").append(HtmlUtils.htmlEscape(time)).append("</td></tr>");
        }
        return html.append("</tbody></table></div>").toString();
    }

    private void cleanupHistoryIfDue(ProviderBalanceSettings settings) {
        LocalDate today = LocalDate.now();
        if (LocalTime.now().getHour() < 3 || Objects.equals(lastCleanupDate, today)) {
            return;
        }
        try {
            Date snapshotBefore = Date.from(today.minusDays(settings.getSnapshotRetentionDays())
                    .atStartOfDay(ZoneId.systemDefault()).toInstant());
            Date deliveryBefore = Date.from(today.minusDays(settings.getDeliveryRetentionDays())
                    .atStartOfDay(ZoneId.systemDefault()).toInstant());
            deleteOldSnapshots(snapshotBefore);
            deleteOldDeliveries(deliveryBefore);
            lastCleanupDate = today;
        } catch (Exception ex) {
            log.error("供应商余额监控历史清理失败", ex);
        }
    }

    private void deleteOldSnapshots(Date before) {
        for (int i = 0; i < 10; i++) {
            int deleted = snapshotMapper.delete(Wrappers.<ProviderBalanceSnapshot>lambdaQuery()
                    .lt(ProviderBalanceSnapshot::getCheckedAt, before).last("limit 1000"));
            if (deleted < 1000) return;
        }
    }

    private void deleteOldDeliveries(Date before) {
        for (int i = 0; i < 10; i++) {
            int deleted = deliveryMapper.delete(Wrappers.<ProviderBalanceDelivery>lambdaQuery()
                    .lt(ProviderBalanceDelivery::getAttemptedAt, before)
                    .notExists("SELECT 1 FROM aid_provider_balance_incident i"
                            + " WHERE i.id = aid_provider_balance_delivery.incident_id AND i.status IN ('OPEN','ACKED')"
                            + " AND aid_provider_balance_delivery.dedup_key = CONCAT('ALERT:', i.id, ':',"
                            + " i.notification_round, ':', aid_provider_balance_delivery.recipient_id)")
                    .notExists("SELECT 1 FROM aid_provider_balance_config c"
                            + " WHERE c.provider_id = aid_provider_balance_delivery.provider_id"
                            + " AND aid_provider_balance_delivery.delivery_type = 'API_OUTAGE'"
                            + " AND aid_provider_balance_delivery.dedup_key = CONCAT('API_OUTAGE:',"
                            + " c.official_outage_id, ':', aid_provider_balance_delivery.recipient_id)")
                    .last("limit 1000"));
            if (deleted < 1000) return;
        }
    }

    private void saveSnapshot(ProviderBalanceConfig config, String currency, BigDecimal balance, String source, String status,
                              String precision, Object detail, String error) {
        ProviderBalanceSnapshot snapshot = new ProviderBalanceSnapshot();
        snapshot.setProviderId(config.getProviderId());
        snapshot.setSourceType(source);
        snapshot.setBalance(balance);
        snapshot.setCurrency(currency);
        snapshot.setStatus(status);
        snapshot.setPrecisionType(precision);
        snapshot.setDetailJson(detail == null ? null : safeText(JSON.toJSONString(detail), 2000));
        snapshot.setErrorMessage(safeText(error, 300));
        snapshot.setCheckedAt(new Date());
        snapshot.setCreateBy("system");
        snapshot.setCreateTime(new Date());
        snapshotMapper.insert(snapshot);
    }

    /** 补偿异步事件丢失或重启中断的记录。尚有积压时等下一轮补齐，再按余额告警。 */
    private boolean reconcileProviderCosts(ProviderBalanceConfig config) {
        List<AidMediaTask> tasks = mediaTaskMapper.selectUnledgeredProviderCosts(
                config.getProviderId(), config.getManualBalanceAt(), RECONCILE_LIMIT + 1);
        for (AidMediaTask task : tasks.subList(0, Math.min(tasks.size(), RECONCILE_LIMIT))) {
            recordTaskCost(config, task, readBillingSnapshot(task));
        }
        return tasks.size() > RECONCILE_LIMIT;
    }

    private List<ProviderBalanceRecipient> activeRecipients(Long providerId, boolean daily) {
        List<ProviderBalanceRecipient> all = recipientMapper.selectList(Wrappers.<ProviderBalanceRecipient>lambdaQuery()
                .eq(ProviderBalanceRecipient::getEnabled, 1)
                .eq(daily, ProviderBalanceRecipient::getDailyReportEnabled, 1));
        if (providerId == null) return all;
        return all.stream().filter(v -> parseProviderIds(v.getProviderIds()).contains(providerId)).toList();
    }

    private ProviderBalanceIncident currentIncident(Long providerId) {
        return incidentMapper.selectOne(Wrappers.<ProviderBalanceIncident>lambdaQuery()
                .eq(ProviderBalanceIncident::getProviderId, providerId)
                .in(ProviderBalanceIncident::getStatus, "OPEN", "ACKED")
                .orderByDesc(ProviderBalanceIncident::getId).last("limit 1"));
    }

    private ProviderBalanceIncident currentIncidentForUpdate(Long providerId) {
        return incidentMapper.selectOne(Wrappers.<ProviderBalanceIncident>lambdaQuery()
                .eq(ProviderBalanceIncident::getProviderId, providerId)
                .in(ProviderBalanceIncident::getStatus, "OPEN", "ACKED")
                .orderByDesc(ProviderBalanceIncident::getId).last("limit 1 for update"));
    }

    private void closeIncidentForDisabledProvider(Long providerId, String username) {
        configMapper.update(null, Wrappers.<ProviderBalanceConfig>lambdaUpdate()
                .eq(ProviderBalanceConfig::getProviderId, providerId)
                .set(ProviderBalanceConfig::getSilenceUntil, null)
                .set(ProviderBalanceConfig::getCurrentStatus, STATUS_NORMAL)
                .set(ProviderBalanceConfig::getConsecutiveLow, 0));
        ProviderBalanceIncident incident = currentIncident(providerId);
        if (incident == null) {
            return;
        }
        Date now = new Date();
        incident.setStatus("RESOLVED");
        incident.setResolvedAt(now);
        incident.setReason(safeText(StrUtil.nullToEmpty(incident.getReason()) + "；监控已关闭", 300));
        incident.setUpdateBy(username);
        incident.setUpdateTime(now);
        incidentMapper.updateById(incident);
    }

    private ProviderBalanceConfig findConfig(Long providerId) {
        return configMapper.selectOne(Wrappers.<ProviderBalanceConfig>lambdaQuery()
                .eq(ProviderBalanceConfig::getProviderId, providerId).last("limit 1"));
    }

    private ProviderBalanceConfig findConfigForUpdate(Long providerId) {
        return configMapper.selectOne(Wrappers.<ProviderBalanceConfig>lambdaQuery()
                .eq(ProviderBalanceConfig::getProviderId, providerId).last("limit 1 for update"));
    }

    /** 显式写入可空字段，防止查询失败后沿用历史余额或历史错误摘要。 */
    private void persistCheckState(ProviderBalanceConfig config) {
        configMapper.update(null, Wrappers.<ProviderBalanceConfig>lambdaUpdate()
                .eq(ProviderBalanceConfig::getId, config.getId())
                .set(ProviderBalanceConfig::getCurrentBalance, config.getCurrentBalance())
                .set(ProviderBalanceConfig::getCurrentSource, config.getCurrentSource())
                .set(ProviderBalanceConfig::getCurrentStatus, config.getCurrentStatus())
                .set(ProviderBalanceConfig::getLastCheckTime, config.getLastCheckTime())
                .set(ProviderBalanceConfig::getLastSuccessTime, config.getLastSuccessTime())
                .set(ProviderBalanceConfig::getConsecutiveLow, config.getConsecutiveLow())
                .set(ProviderBalanceConfig::getLastError, config.getLastError()));
    }

    private void clearManualBalance(ProviderBalanceConfig config) {
        configMapper.update(null, Wrappers.<ProviderBalanceConfig>lambdaUpdate()
                .eq(ProviderBalanceConfig::getId, config.getId())
                .set(ProviderBalanceConfig::getManualBalanceAmount, null));
    }

    private static boolean isOfficialPaused(ProviderBalanceConfig config) {
        return config.getOfficialOutageId() != null;
    }

    private static boolean hasManualBalance(ProviderBalanceConfig config) {
        return config.getManualBalanceAmount() != null && config.getManualBalanceAt() != null;
    }

    private static boolean monitoringActive(ProviderBalanceConfig config) {
        return config != null && Objects.equals(config.getEnabled(), 1) && notificationsEnabled(config);
    }

    private ProviderBalanceConfig requireMonitoring(ProviderBalanceConfig config) {
        if (config == null || !Objects.equals(config.getEnabled(), 1)) {
            throw new ServiceException("该供应商未选择监控");
        }
        if (!notificationsEnabled(config)) throw new ServiceException("该供应商监控已暂停，请开启后再检查");
        return config;
    }

    private static boolean notificationsEnabled(ProviderBalanceConfig config) {
        return !Objects.equals(config.getNotificationEnabled(), 0);
    }

    private void recordDelivery(Long incidentId, Long providerId, ProviderBalanceRecipient recipient,
                                String type, ProviderBalanceDispatch.Outcome outcome) {
        ProviderBalanceDelivery delivery = new ProviderBalanceDelivery();
        delivery.setIncidentId(incidentId);
        delivery.setProviderId(providerId);
        delivery.setRecipientId(recipient.getId());
        delivery.setChannel(recipient.getChannel());
        delivery.setDeliveryType(type);
        delivery.setStatus(outcome.state().name());
        delivery.setMessageId(safeText(outcome.messageId(), 128));
        delivery.setErrorMessage(safeText(outcome.error(), 300));
        delivery.setAttemptedAt(new Date());
        delivery.setSucceededAt(outcome.state() == State.SUCCESS ? new Date() : null);
        delivery.setCreateBy("system");
        delivery.setCreateTime(new Date());
        try {
            deliveryMapper.insert(delivery);
        } catch (Exception ex) {
            log.error("供应商余额通知结果落库失败: recipientId={}", recipient.getId(), ex);
        }
    }

    private Map<String, Object> recipientView(ProviderBalanceRecipient recipient) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", recipient.getId());
        result.put("recipientName", recipient.getRecipientName());
        result.put("channel", recipient.getChannel());
        result.put("displayValue", recipient.getDisplayValue());
        result.put("wechatNickname", recipient.getWechatNickname());
        result.put("enabled", Objects.equals(recipient.getEnabled(), 1));
        result.put("dailyReportEnabled", Objects.equals(recipient.getDailyReportEnabled(), 1));
        result.put("providerIds", parseProviderIds(recipient.getProviderIds()));
        result.put("createTime", recipient.getCreateTime());
        return result;
    }

    private void normalizeAndValidateProvider(ProviderBalanceConfig input, Map<String, Object> capabilities) {
        input.setEnabled(Objects.equals(input.getEnabled(), 1) ? 1 : 0);
        input.setErrorRuleEnabled(Objects.equals(input.getErrorRuleEnabled(), 0) ? 0 : 1);
        String configured = StrUtil.trimToEmpty(input.getCurrency()).toUpperCase(Locale.ROOT);
        String currency = balanceCurrency(capabilities, configured);
        if (!configured.isEmpty() && !currency.equals(configured)) {
            throw new ServiceException("请使用 " + currency + " 设置余额阈值");
        }
        input.setCurrency(currency);
        input.setRepeatIntervalMinutes(clamp(input.getRepeatIntervalMinutes(), 5, 10080, 360));
        input.setQueryIntervalMinutes(clamp(input.getQueryIntervalMinutes(), 1, 1440, 10));
        input.setConfirmCount(clamp(input.getConfirmCount(), 1, 10, 2));
        validateNonNegativeAmount(input.getManualBalanceAmount(), "此刻金额超出范围");
        if (input.getCriticalThreshold() == null || input.getWarningThreshold() == null) {
            throw new ServiceException("请填写预警阈值和严重阈值");
        }
        validateNonNegativeAmount(input.getCriticalThreshold(), "严重阈值超出范围");
        validateNonNegativeAmount(input.getWarningThreshold(), "预警阈值超出范围");
        if (input.getCriticalThreshold().compareTo(input.getWarningThreshold()) > 0) {
            throw new ServiceException("严重阈值不能高于预警阈值");
        }
        if (input.getRecoveryThreshold() == null) {
            input.setRecoveryThreshold(input.getWarningThreshold());
        }
        validateNonNegativeAmount(input.getRecoveryThreshold(), "恢复阈值超出范围");
        if (input.getRecoveryThreshold().compareTo(input.getWarningThreshold()) < 0) {
            throw new ServiceException("恢复阈值不能低于预警阈值");
        }
    }

    private void validateSettings(ProviderBalanceSettings settings) {
        settings.setDailyReportTime(parseReportTime(settings.getDailyReportTime())
                .format(DateTimeFormatter.ofPattern("HH:mm")));
        settings.setDefaultRepeatIntervalMinutes(clamp(settings.getDefaultRepeatIntervalMinutes(), 5, 10080, 360));
        settings.setFailureRetryMinutes(clamp(settings.getFailureRetryMinutes(), 1, 1440, 10));
        settings.setSnapshotRetentionDays(clamp(settings.getSnapshotRetentionDays(), 7, 3650, 90));
        settings.setDeliveryRetentionDays(clamp(settings.getDeliveryRetentionDays(), 7, 3650, 180));
        settings.setSmsTemplateId(safeText(settings.getSmsTemplateId(), 500));
        settings.setWechatTemplateId(safeText(settings.getWechatTemplateId(), 128));
        settings.setWechatJumpUrl(safeText(settings.getWechatJumpUrl(), 500));
        settings.setWechatProviderField(validWechatField(settings.getWechatProviderField(), "thing1"));
        settings.setWechatBalanceField(validWechatField(settings.getWechatBalanceField(), "amount2"));
        settings.setWechatStatusField(validWechatField(settings.getWechatStatusField(), "thing3"));
        settings.setWechatTimeField(validWechatField(settings.getWechatTimeField(), "time4"));
        if (settings.isEnabled()) {
            List<ProviderBalanceConfig> providers = configMapper.selectList(Wrappers.<ProviderBalanceConfig>lambdaQuery()
                    .eq(ProviderBalanceConfig::getEnabled, 1));
            List<ProviderBalanceRecipient> recipients = recipientMapper.selectList(
                    Wrappers.<ProviderBalanceRecipient>lambdaQuery().eq(ProviderBalanceRecipient::getEnabled, 1));
            if (providers.isEmpty()) throw new ServiceException("开启模块前请至少选择一个供应商");
            providers = providers.stream().filter(ProviderBalanceService::notificationsEnabled).toList();
            if (providers.isEmpty()) return;
            if (recipients.isEmpty()) throw new ServiceException("开启模块前请至少添加一个提醒人");
            Set<Long> coveredProviders = new LinkedHashSet<>();
            for (ProviderBalanceRecipient recipient : recipients) {
                assertChannelEnabled(recipient.getChannel());
                if ("SMS".equals(recipient.getChannel()) && StrUtil.isBlank(settings.getSmsTemplateId())) {
                    throw new ServiceException("短信提醒人已启用，请配置余额短信模板");
                }
                if ("WECHAT".equals(recipient.getChannel()) && StrUtil.isBlank(settings.getWechatTemplateId())) {
                    throw new ServiceException("微信提醒人已启用，请配置微信模板 ID");
                }
                coveredProviders.addAll(parseProviderIds(recipient.getProviderIds()));
            }
            if (providers.stream().map(ProviderBalanceConfig::getProviderId)
                    .anyMatch(providerId -> !coveredProviders.contains(providerId))) {
                throw new ServiceException("每个监控供应商至少配置一个提醒人");
            }
            if (settings.isDailyReportEnabled()) {
                if (!mailEnabled()) throw new ServiceException("开启余额日报前请先启用邮箱服务");
                List<ProviderBalanceRecipient> reportRecipients = recipients.stream()
                        .filter(v -> "EMAIL".equals(v.getChannel())
                                && Objects.equals(v.getDailyReportEnabled(), 1)).toList();
                if (reportRecipients.isEmpty()) throw new ServiceException("开启余额日报前请至少设置一个日报邮箱");
                Set<Long> reportCovered = reportRecipients.stream()
                        .flatMap(v -> parseProviderIds(v.getProviderIds()).stream())
                        .collect(Collectors.toSet());
                if (providers.stream().map(ProviderBalanceConfig::getProviderId)
                        .anyMatch(providerId -> !reportCovered.contains(providerId))) {
                    throw new ServiceException("日报邮箱需覆盖全部监控供应商");
                }
            }
        }
    }

    private void validateRunningConfiguration() {
        ProviderBalanceSettings settings = getSettings();
        if (settings.isEnabled()) {
            validateSettings(settings);
        }
    }

    private String validWechatField(String value, String fallback) {
        String field = StrUtil.blankToDefault(StrUtil.trim(value), fallback);
        if (!field.matches("[A-Za-z_][A-Za-z0-9_]{0,31}")) {
            throw new ServiceException("微信模板字段名格式不正确");
        }
        return field;
    }

    private LocalTime parseReportTime(String value) {
        try {
            return LocalTime.parse(StrUtil.blankToDefault(value, "09:00"), DateTimeFormatter.ofPattern("HH:mm"));
        } catch (DateTimeParseException ex) {
            throw new ServiceException("日报时间格式应为 HH:mm");
        }
    }

    private void assertChannelEnabled(String channel) {
        boolean enabled = switch (StrUtil.nullToEmpty(channel).toUpperCase(Locale.ROOT)) {
            case "EMAIL" -> mailEnabled();
            case "SMS" -> smsConfigManager.isEnabled();
            case "WECHAT" -> wxLoginTemplateFactory.isEnabled();
            default -> false;
        };
        if (!enabled) {
            throw new ServiceException("所选通知渠道尚未在系统配置中启用");
        }
    }

    private void validateTarget(String channel, String target) {
        if (StrUtil.isBlank(target)) {
            throw new ServiceException("接收地址不能为空");
        }
        if ("EMAIL".equals(channel) && !target.matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")) {
            throw new ServiceException("邮箱格式不正确");
        }
        if (target.length() > 255) {
            throw new ServiceException("接收地址过长");
        }
        if ("SMS".equals(channel) && !target.matches("^\\+?[0-9]{6,20}$")) {
            throw new ServiceException("手机号格式不正确");
        }
    }

    public void validateProviderIds(String raw) {
        Set<Long> ids = parseProviderIds(raw);
        if (ids.isEmpty()) {
            throw new ServiceException("至少选择一个供应商");
        }
        long enabled = configMapper.selectCount(Wrappers.<ProviderBalanceConfig>lambdaQuery()
                .in(ProviderBalanceConfig::getProviderId, ids)
                .eq(ProviderBalanceConfig::getEnabled, 1));
        if (enabled != ids.size()) {
            throw new ServiceException("提醒人只能关联已选择监控的供应商");
        }
    }

    public String normalizeProviderIds(Object ids) {
        if (ids == null) return "";
        Set<Long> values = new LinkedHashSet<>();
        if (ids instanceof Iterable<?> iterable) {
            for (Object item : iterable) {
                try { values.add(Long.valueOf(String.valueOf(item))); } catch (Exception ignored) { }
            }
        } else {
            values.addAll(parseProviderIds(String.valueOf(ids)));
        }
        return values.stream().map(String::valueOf).collect(Collectors.joining(","));
    }

    private Set<Long> parseProviderIds(String raw) {
        Set<Long> result = new LinkedHashSet<>();
        for (String part : StrUtil.nullToEmpty(raw).split(",")) {
            try {
                long id = Long.parseLong(part.trim());
                if (id > 0) result.add(id);
            } catch (Exception ignored) { }
        }
        return result;
    }

    private Map<String, Object> defaultProviderValues() {
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("enabled", false);
        values.put("notificationEnabled", true);
        values.put("errorRuleEnabled", true);
        values.put("currency", "CNY");
        values.put("warningThreshold", BigDecimal.valueOf(100));
        values.put("criticalThreshold", BigDecimal.valueOf(20));
        values.put("recoveryThreshold", BigDecimal.valueOf(120));
        values.put("repeatIntervalMinutes", 360);
        values.put("queryIntervalMinutes", 10);
        values.put("confirmCount", 2);
        values.put("currentStatus", STATUS_NORMAL);
        return values;
    }

    private boolean isCheckDue(ProviderBalanceConfig config) {
        int minutes = Math.max(1, Objects.requireNonNullElse(config.getQueryIntervalMinutes(), 10));
        return config.getLastCheckTime() == null
                || config.getLastCheckTime().getTime() + minutes * 60_000L <= System.currentTimeMillis();
    }

    private boolean isSilenced(ProviderBalanceConfig config) {
        return config.getSilenceUntil() != null && config.getSilenceUntil().after(new Date());
    }

    private String severityName(String severity) {
        if (STATUS_CRITICAL.equals(severity)) return "严重不足";
        if (STATUS_WARNING.equals(severity)) return "余额预警";
        return STATUS_NORMAL.equals(severity) ? "正常" : "待检查";
    }

    private int clamp(Integer value, int min, int max, int fallback) {
        return value == null ? fallback : Math.max(min, Math.min(max, value));
    }

    private void validateNonNegativeAmount(BigDecimal amount, String message) {
        if (amount != null && (amount.compareTo(BigDecimal.ZERO) < 0
                || amount.compareTo(MAX_AMOUNT) > 0)) {
            throw new ServiceException(message);
        }
    }

    private BigDecimal value(BigDecimal amount) {
        return amount == null ? BigDecimal.ZERO : amount;
    }

    private BigDecimal normalize(BigDecimal amount) {
        return amount == null ? null : amount.setScale(8, RoundingMode.HALF_UP).stripTrailingZeros();
    }

    private String safeText(String value, int max) {
        String text = StrUtil.trimToEmpty(value).replace('\r', ' ').replace('\n', ' ');
        return text.length() <= max ? text : text.substring(0, max);
    }

    private String maskTarget(String channel, String target) {
        if ("EMAIL".equals(channel)) {
            int at = target.indexOf('@');
            return at > 0 ? target.substring(0, 1) + "***" + target.substring(at) : "***";
        }
        if ("SMS".equals(channel) && target.length() >= 7) {
            return target.substring(0, 3) + "****" + target.substring(target.length() - 4);
        }
        return target.length() <= 8 ? "****" : target.substring(0, 4) + "****" + target.substring(target.length() - 4);
    }

    private String sha256(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder result = new StringBuilder();
            for (byte b : digest) result.append(String.format("%02x", b));
            return result.toString();
        } catch (Exception ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

}
