package com.aid.aid.mapper;

import com.aid.aid.domain.ProviderBalanceConfig;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;

public interface ProviderBalanceConfigMapper extends BaseMapper<ProviderBalanceConfig> {
    @Insert("""
            INSERT INTO aid_provider_balance_config
                (provider_id, notification_enabled, error_rule_enabled, create_by, create_time, update_by, update_time)
            VALUES (#{providerId}, #{enabled}, 1, #{operator}, NOW(), #{operator}, NOW())
            ON DUPLICATE KEY UPDATE notification_enabled = #{enabled}, update_by = #{operator}, update_time = NOW()
            """)
    void setNotificationEnabled(@Param("providerId") Long providerId, @Param("enabled") int enabled,
                                @Param("operator") String operator);
}
