package com.aid.aid.mapper;

import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.aid.aid.domain.AidAiModel;

/**
 * AI底层模型配置与算力计费Mapper接口
 *
 * @author 视觉AID
 */
public interface AidAiModelMapper extends BaseMapper<AidAiModel>
{
    java.util.List<Long> selectManagementIds(@Param("providerId") Long providerId, @Param("type") String type,
            @Param("mode") String mode, @Param("input") String input, @Param("pool") String pool,
            @Param("keyword") String keyword);

    @Select("""
            SELECT m.id, m.provider_id, m.model_code
            FROM aid_ai_model m JOIN aid_ai_provider p ON p.id=m.provider_id
            WHERE p.provider_category='OFFICIAL' AND p.del_flag='0' AND m.del_flag='0'
              AND m.real_model_code=#{code} AND (#{modelId} IS NULL OR m.id<>#{modelId})
            ORDER BY m.id LIMIT 1
            """)
    AidAiModel selectOfficialIdentityConflict(@Param("code") String code, @Param("modelId") Long modelId);
}
