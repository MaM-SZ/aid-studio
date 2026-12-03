package com.aid.aid.mapper;

import com.aid.aid.domain.ProviderCostLedger;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.math.BigDecimal;
import java.util.Date;

public interface ProviderCostLedgerMapper extends BaseMapper<ProviderCostLedger> {
    @Select("""
            SELECT SUM(balance_delta)
            FROM aid_provider_cost_ledger
            WHERE provider_id = #{providerId} AND occurred_at > #{since} AND currency = #{currency}
            """)
    BigDecimal sumBalanceDelta(@Param("providerId") Long providerId, @Param("currency") String currency,
                               @Param("since") Date since);
}
