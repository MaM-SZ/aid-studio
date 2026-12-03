package com.aid.aid.domain;

import com.aid.common.core.domain.BaseEntity;
import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.fasterxml.jackson.annotation.JsonFormat;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.math.BigDecimal;
import java.util.Date;

/** 供应商余额监控配置。 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("aid_provider_balance_config")
public class ProviderBalanceConfig extends BaseEntity {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long providerId;
    private Integer enabled;
    @TableField(updateStrategy = FieldStrategy.NEVER)
    private Integer notificationEnabled;
    private Integer errorRuleEnabled;
    private String currency;
    private BigDecimal manualBalanceAmount;
    private Date manualBalanceAt;
    private Integer officialFailureCount;
    private String officialOutageId;
    private BigDecimal warningThreshold;
    private BigDecimal criticalThreshold;
    private BigDecimal recoveryThreshold;
    private Integer repeatIntervalMinutes;
    private Integer queryIntervalMinutes;
    private Integer confirmCount;
    private String currentStatus;
    private String currentSource;
    private BigDecimal currentBalance;
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss")
    private Date lastCheckTime;
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss")
    private Date lastSuccessTime;
    private String lastError;
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss")
    private Date silenceUntil;
    private Integer consecutiveLow;
}
