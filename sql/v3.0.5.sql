-- 本站积分不足由计费模块判断，停用旧的全局供应商关键词规则。
UPDATE aid_provider_error_rule
SET enabled = 0, update_by = 'system', update_time = NOW()
WHERE id = 11 AND is_builtin = 1 AND enabled = 1
  AND provider_code IS NULL AND model_code IS NULL
  AND match_type = 'KEYWORD' AND match_pattern = '余额不足'
  AND error_code = 'USER_BALANCE_NOT_ENOUGH';

-- 只修复有明确上游拒绝回执、且回执也记录了该错误分类的历史任务。
-- 同一条语句更新任务和会话，保留原始回执、计费状态和快照中的其他字段。
UPDATE aid_media_task AS task
JOIN aid_media_submission_evidence AS evidence
  ON evidence.task_id = task.id
  AND evidence.evidence_type = 'PROVIDER_RESPONSE'
  AND evidence.verdict = 'TERMINAL'
  AND evidence.terminal_status = 'FAILED'
  AND evidence.terminal_confirmed = 1
  AND evidence.del_flag = '0'
  AND COALESCE(evidence.provider_task_id, '') = ''
LEFT JOIN aid_chat_message AS message
  ON message.media_task_id = task.id
  AND message.role = 'ASSISTANT' AND message.status = 'FAILED' AND message.del_flag = '0'
  AND message.error_message = '账户余额不足'
SET task.error_detail_json = JSON_SET(task.error_detail_json,
      '$.errorCode', IF(LOWER(JSON_UNQUOTE(JSON_EXTRACT(evidence.sanitized_payload_json,
          '$.submissionErrorMessage'))) LIKE '%accountoverdueerror%',
          'MERCHANT_QUOTA_EXHAUSTED', 'PROVIDER_BALANCE_INSUFFICIENT'),
      '$.userMessage', '当前模型暂不可用，请稍后重试或更换模型'),
    task.error_message = '当前模型暂不可用，请稍后重试或更换模型',
    message.error_message = '当前模型暂不可用，请稍后重试或更换模型'
WHERE task.status = 'FAILED'
  AND task.media_type IN ('IMAGE', 'VIDEO')
  AND COALESCE(task.provider_task_id, '') = ''
  AND JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(task.error_detail_json), task.error_detail_json, '{}'),
      '$.errorCode')) = 'USER_BALANCE_NOT_ENOUGH'
  AND JSON_UNQUOTE(JSON_EXTRACT(
      CASE WHEN JSON_VALID(evidence.sanitized_payload_json) THEN
          CASE WHEN JSON_VALID(JSON_UNQUOTE(JSON_EXTRACT(evidence.sanitized_payload_json, '$.errorDetailJson'))) THEN
              JSON_UNQUOTE(JSON_EXTRACT(evidence.sanitized_payload_json, '$.errorDetailJson'))
          ELSE '{}' END
      ELSE '{}' END, '$.errorCode')) = 'USER_BALANCE_NOT_ENOUGH';
