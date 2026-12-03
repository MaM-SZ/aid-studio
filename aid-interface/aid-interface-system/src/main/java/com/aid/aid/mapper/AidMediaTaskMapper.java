package com.aid.aid.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.aid.aid.domain.media.AidMediaTask;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.Date;
import java.util.List;

@Mapper
public interface AidMediaTaskMapper extends BaseMapper<AidMediaTask> {

    /**
     * 查询待补偿轮询的任务
     * @param status 目标状态（PROCESSING）
     * @param updateBefore 仅查询最近更新时间早于该时间的任务，避免扫到刚被前端轮询过的任务
     * @param maxRetry 最大重试次数阈值（用于控制补偿窗口）
     * @param limit 单次批量拉取上限，避免一次补偿过大
     * @return 待补偿任务列表（SQL 见 mapper/aid/AidMediaTaskMapper.xml）
     */
    List<AidMediaTask> selectTasksForCompensation(@Param("status") String status,
                                                  @Param("updateBefore") Date updateBefore,
                                                  @Param("maxRetry") Integer maxRetry,
                                                  @Param("limit") Integer limit);

    /**
     * 查询新增基准之后尚未写入供应商成本台账的任务。模型归属取任务冻结快照。
     */
    @Select("""
            SELECT t.id, t.status, t.model_name, t.billing_snapshot_json, t.terminal_time, t.update_time
            FROM aid_media_task t
            LEFT JOIN aid_ai_model m ON m.id = CAST(JSON_UNQUOTE(JSON_EXTRACT(
                CASE WHEN JSON_VALID(t.billing_snapshot_json) THEN t.billing_snapshot_json ELSE '{}' END,
                '$.modelId')) AS UNSIGNED)
            LEFT JOIN aid_provider_cost_ledger l ON l.task_id = t.id AND l.entry_type = 'COST'
            WHERE t.status IN ('SUCCEEDED', 'FAILED') AND t.update_time > #{initialTime}
              AND COALESCE(t.terminal_time, t.update_time) > #{initialTime}
              AND JSON_VALID(t.billing_snapshot_json) = 1 AND l.id IS NULL
              AND COALESCE(
                  CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(
                      CASE WHEN JSON_VALID(t.provider_route_snapshot_json) THEN t.provider_route_snapshot_json ELSE '{}' END,
                      '$.officialRelayProviderId')), 'null') AS UNSIGNED),
                  CAST(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(
                      CASE WHEN JSON_VALID(t.provider_route_snapshot_json) THEN t.provider_route_snapshot_json ELSE '{}' END,
                      '$.providerId')), 'null') AS UNSIGNED), m.provider_id
              ) = #{providerId}
            ORDER BY t.update_time ASC, t.id ASC LIMIT #{limit}
            """)
    List<AidMediaTask> selectUnledgeredProviderCosts(@Param("providerId") Long providerId,
                                                     @Param("initialTime") Date initialTime,
                                                     @Param("limit") Integer limit);

    /** No actor filter: a conflicting identity also blocks negative entry recovery. */
    @Select("SELECT id FROM aid_media_task WHERE biz_task_id = #{stepId} "
            + "AND biz_task_type = #{bizTaskType} LIMIT 2 FOR UPDATE")
    List<Long> selectAssistantEntryStepForUpdate(@Param("bizTaskType") String bizTaskType,
                                                @Param("stepId") Long stepId);

    @Select("SELECT id FROM aid_media_task WHERE idempotency_key = #{logicalCallKey} LIMIT 2 FOR UPDATE")
    List<Long> selectAssistantEntryCallForUpdate(@Param("logicalCallKey") String logicalCallKey);

    /** Diagnostic veto only, after Runtime locks and adapter intent absence fence first entry.
     * A trace has no index on older installations: never take full-table write locks here. */
    @Select("SELECT id FROM aid_media_task WHERE billing_trace_id = #{billingTraceId} LIMIT 2")
    List<Long> selectAssistantEntryTrace(@Param("billingTraceId") String billingTraceId);

    @Select("SELECT * FROM aid_media_task WHERE user_id = #{userId} "
            + "AND biz_task_type = #{bizTaskType} AND biz_task_id = #{bizTaskId} "
            + "AND idempotency_key = #{logicalCallKey} LIMIT 1 FOR UPDATE")
    AidMediaTask selectByAssistantOperationForUpdate(@Param("userId") Long userId,
                                                     @Param("bizTaskType") String bizTaskType,
                                                     @Param("bizTaskId") Long bizTaskId,
                                                     @Param("logicalCallKey") String logicalCallKey);
}

