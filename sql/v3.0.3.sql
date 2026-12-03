-- 视觉AID官方中转。原模型、SKU 和业务绑定按原模型 ID 复用。
CREATE TABLE IF NOT EXISTS aid_ai_relay_credential (
    id BIGINT NOT NULL AUTO_INCREMENT,
    provider_id BIGINT NOT NULL,
    encrypted_key VARCHAR(4096) NOT NULL,
    key_hint VARCHAR(32) NOT NULL,
    authorized_models JSON NOT NULL,
    is_valid TINYINT(1) NOT NULL DEFAULT 1,
    synced_at DATETIME(3) NOT NULL,
    updated_by VARCHAR(64) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_aid_ai_relay_credential_provider (provider_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS aid_ai_relay_selection (
    provider_id BIGINT NOT NULL,
    model_id BIGINT NOT NULL,
    selected TINYINT(1) NOT NULL DEFAULT 0,
    displayed TINYINT(1) NOT NULL DEFAULT 1,
    version BIGINT NOT NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by VARCHAR(64) NOT NULL,
    PRIMARY KEY (provider_id, model_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Preserve the visibility of previously configured entries.
SET @aid_relay_display_ddl := IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema=DATABASE() AND table_name='aid_ai_relay_selection' AND column_name='displayed'),
    'SELECT 1',
    'ALTER TABLE aid_ai_relay_selection ADD COLUMN displayed TINYINT(1) NOT NULL DEFAULT 1 AFTER selected'
);
PREPARE aid_relay_display_stmt FROM @aid_relay_display_ddl;
EXECUTE aid_relay_display_stmt;
DEALLOCATE PREPARE aid_relay_display_stmt;

START TRANSACTION;

INSERT INTO aid_ai_provider
    (provider_name,provider_code,provider_category,logo_url,base_url,api_key,auth_header,auth_prefix,
     status,del_flag,create_by,create_time,remark,supports_callback,task_query_suffix)
SELECT 'Relay','visual_aid_official','AGGREGATOR','/brand-icons/visual_aid_official.png',
       'https://api.aidstudio.com.cn','','Authorization','Bearer ',
       '1','0','system',NOW(),'视觉AID官方中转站',0,'/v1/videos/%s'
WHERE NOT EXISTS (SELECT 1 FROM aid_ai_provider WHERE provider_code='visual_aid_official');

-- 自有模型使用独立站内编码。保留原 DMC 和视觉AID旧供应商同名记录。
SET @aid_relay_new_h3 := NOT EXISTS (SELECT 1 FROM aid_ai_model WHERE model_code='visual-aid-official-minimax-h3');
SET @aid_relay_new_hd := NOT EXISTS (SELECT 1 FROM aid_ai_model WHERE model_code='visual-aid-official-auto-hd');
-- 视觉AID公开目录和实际扣费记录均按人民币输出秒核验。
SET @aid_relay_h3_price := JSON_OBJECT('mode','SKU','meterType','PER_SECOND','chargeType','VIDEO',
    'preHold',TRUE,'matchStrategy','FIRST_HIT','params',JSON_ARRAY(
      JSON_OBJECT('code','resolution','name','分辨率','type','ENUM','required',TRUE,'options',JSON_ARRAY('768P')),
      JSON_OBJECT('code','duration','name','时长','type','NUMBER','unit','秒','required',TRUE)),
    'skus',JSON_ARRAY(JSON_OBJECT('skuCode','AID_H3_768P_SECOND','skuName','MiniMax-H3 768P 按秒',
      'priority',1,'enabled',TRUE,'match',JSON_OBJECT('resolution','768P'),
      'price',0.06,'pricePerSecond',0.06,'remark','按名义输出秒计费')),
    'settleRule',JSON_OBJECT('settleMode','REFUND_ONLY','usageSource','PROVIDER_USAGE','allowRefund',TRUE,'allowExtraCharge',FALSE));
SET @aid_relay_hd_price := JSON_OBJECT('mode','SKU','meterType','PER_SECOND','chargeType','VIDEO',
    'preHold',TRUE,'matchStrategy','FIRST_HIT','params',JSON_ARRAY(
      JSON_OBJECT('code','resolution','name','目标分辨率','type','ENUM','required',TRUE,'options',JSON_ARRAY('720p','1080p','2K','4K')),
      JSON_OBJECT('code','duration','name','时长','type','NUMBER','unit','秒','required',TRUE)),
    'skus',JSON_ARRAY(
      JSON_OBJECT('skuCode','AID_HD_720P','skuName','720p 按秒','priority',4,'enabled',TRUE,
        'match',JSON_OBJECT('resolution','720p'),'price',0.01,'pricePerSecond',0.01),
      JSON_OBJECT('skuCode','AID_HD_1080P','skuName','1080p 按秒','priority',3,'enabled',TRUE,
        'match',JSON_OBJECT('resolution','1080p'),'price',0.01,'pricePerSecond',0.01),
      JSON_OBJECT('skuCode','AID_HD_2K','skuName','2K 按秒','priority',2,'enabled',TRUE,
        'match',JSON_OBJECT('resolution','2K'),'price',0.01,'pricePerSecond',0.01),
      JSON_OBJECT('skuCode','AID_HD_4K','skuName','4K 按秒','priority',1,'enabled',TRUE,
        'match',JSON_OBJECT('resolution','4K'),'price',0.01,'pricePerSecond',0.01)),
    'settleRule',JSON_OBJECT('settleMode','DIRECT_SETTLE','usageSource','PROVIDER_USAGE','allowRefund',TRUE,'allowExtraCharge',TRUE));

SET @aid_relay_h3_cap := JSON_OBJECT('requiresConfiguredBilling',TRUE,'sizeOptions',JSON_ARRAY('768P'),
  'durationOptions',JSON_ARRAY(1,2,3,4,5,6,7,8,9,10,11,12,13,14,15),
  'defaultSize','768P','defaultDurationSeconds',1,'maxPromptCharacters',7000,
  'maxReferenceImages',9,'maxReferenceVideos',3,'maxReferenceAudios',3,
  'supportsReferenceAudio',TRUE,'supportsVideoInput',TRUE,'referenceAudioRequiresGeneratedAudio',FALSE,
  'referenceAudioMinDurationSeconds',2,'referenceAudioMaxDurationSeconds',15,
  'referenceAudioClipDurationSeconds',15,'referenceAudioMaxTotalDurationSeconds',15,
  'referenceVideoMinDurationSeconds',2,'referenceVideoMaxDurationSeconds',15,
  'referenceVideoClipDurationSeconds',15,'referenceVideoMaxTotalDurationSeconds',15,
  'referenceImageMinDimensionPixels',256,'referenceImageMaxDimensionPixels',5760,
  'referenceImageMaxPixels',33177600,'referenceImageMinAspectRatio',0.4,
  'referenceImageMaxAspectRatio',2.5,'maxFrameAspectRatioDifference',0.02,
  'referenceImageFormats',JSON_ARRAY('jpg','jpeg','png','webp','heic','heif'),
  'referenceVideoFormats',JSON_ARRAY('mp4','mov'),
  'referenceAudioFormats',JSON_ARRAY('wav','pcm','mp3','m4a','aac','adts'));
INSERT INTO aid_ai_model (provider_id, model_code, real_model_code, model_name, model_type,
  generate_mode, api_suffix, protocol, priority, status, del_flag, create_time, create_by,
  billing_mode, billing_rule_json, cost_credits, billing_multiplier, is_free,
  supports_text_input, supports_image_input, supports_multi_image_input,
  supports_aspect_ratio, supports_size_preset, supports_duration, supports_first_frame,
  supports_last_frame, default_size_code, default_aspect_ratio, default_duration_seconds,
  capability_json, official_price_url)
SELECT p.id, 'visual-aid-official-minimax-h3', 'MiniMax-H3', 'MiniMax-H3', 'video', 'text_to_video',
  '/v1/videos', 'official-relay-video', 100, '1', '0', NOW(), 'system',
  'SKU', @aid_relay_h3_price, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1,
  '768P', '16:9', 1, @aid_relay_h3_cap, 'https://api.aidstudio.com.cn/pricing'
FROM aid_ai_provider p WHERE p.provider_code='visual_aid_official' AND p.del_flag='0'
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model WHERE model_code='visual-aid-official-minimax-h3');

-- 五项能力共用原生编辑器配置的 768P 输出秒 SKU。
INSERT INTO aid_ai_model_capability (model_id, capability_code, generate_mode,
  definition_json, sort_order, create_time, create_by)
SELECT m.id, c.code, c.mode,
  JSON_OBJECT('code',c.code,'label',c.label,'generateMode',c.mode,
    'enabled',TRUE,'defaultCapability',c.code='text_to_video',
    'evidenceStatus','VERIFIED_OFFICIAL','sourceUrls',JSON_ARRAY('https://zy7iohi7at.apifox.cn/9548144m0'),
    'parameters',JSON_ARRAY(
      JSON_OBJECT('name','prompt','label','提示词','type','string','widget','textarea'),
      JSON_OBJECT('name','durationSeconds','label','视频时长','type','integer','minimum',1,'maximum',15,'defaultValue',1),
      JSON_OBJECT('name','aspectRatio','label','画面比例','type','string','defaultValue','16:9',
        'choices',IF(c.code='text_to_video',JSON_ARRAY('21:9','16:9','4:3','1:1','3:4','9:16'),
          JSON_ARRAY('21:9','16:9','4:3','1:1','3:4','9:16','adaptive'))),
      JSON_OBJECT('name','imageUrl','label','首帧或参考图片','type','string','materialRole','reference_image',
        'formats',JSON_ARRAY('jpg','jpeg','png','webp','heic','heif'),'maxFileSizeBytes',30000000),
      JSON_OBJECT('name','referenceVideoRecordIds','label','参考视频','type','array',
        'materialRole','reference_video','formats',JSON_ARRAY('mp4','mov'),'maxFileSizeBytes',50000000,
        'minDurationSeconds',2,'maxDurationSeconds',15,'clipDurationSeconds',15,
        'maxTotalDurationSeconds',15,'items',JSON_OBJECT('name','item','label','视频ID','type','integer')),
      JSON_OBJECT('name','referenceAudios','label','参考音频','type','array',
        'materialRole','reference_audio','formats',JSON_ARRAY('wav','pcm','mp3','m4a','aac','adts'),
        'maxFileSizeBytes',15000000,'minDurationSeconds',2,'maxDurationSeconds',15,
        'clipDurationSeconds',15,'maxTotalDurationSeconds',15,
        'items',JSON_OBJECT('name','item','label','参考音频','type','object','properties',JSON_ARRAY())),
      JSON_OBJECT('name','options','label','生成参数','type','object','properties',JSON_ARRAY(
        JSON_OBJECT('name','resolution','label','输出规格','type','string','defaultValue','768P','choices',JSON_ARRAY('768P')),
        JSON_OBJECT('name','lastFrameImageUrl','label','尾帧图片','type','string',
          'materialRole','last_frame','formats',JSON_ARRAY('jpg','jpeg','png','webp','heic','heif'),
          'maxFileSizeBytes',30000000),
        JSON_OBJECT('name','referenceImages','label','参考图片','type','array',
          'materialRole','reference_image','formats',JSON_ARRAY('jpg','jpeg','png','webp','heic','heif'),
          'maxFileSizeBytes',30000000,
          'items',JSON_OBJECT('name','item','label','图片URL','type','string'))))),
    'presentation',JSON_OBJECT('supportsTextInput',TRUE,'supportsImageInput',c.code<>'text_to_video',
      'supportsFirstFrame',c.code IN ('image_to_video','start_end_to_video'),
      'supportsLastFrame',c.code IN ('last_frame_to_video','start_end_to_video'),
      'supportsMultiImageInput',c.code IN ('start_end_to_video','reference_to_video'),
      'supportsDuration',TRUE,'supportsSizePreset',TRUE,'supportsAspectRatio',TRUE,
      'defaultSizeCode','768P','defaultAspectRatio','16:9','defaultDurationSeconds',1),
    'rules',JSON_ARRAY()), c.sort_order, NOW(), 'system'
FROM aid_ai_model m JOIN (
  SELECT 'text_to_video' code,'文生视频' label,'text_to_video' mode,0 sort_order UNION ALL
  SELECT 'image_to_video','首帧视频','image_to_video',1 UNION ALL
  SELECT 'last_frame_to_video','尾帧视频','last_frame_to_video',2 UNION ALL
  SELECT 'start_end_to_video','首尾帧视频','start_end_to_video',3 UNION ALL
  SELECT 'reference_to_video','多素材参考视频','reference_to_video',4
) c WHERE @aid_relay_new_h3 AND m.model_code='visual-aid-official-minimax-h3'
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model_capability x WHERE x.model_id=m.id AND x.capability_code=c.code);

INSERT INTO aid_ai_model_protocol_binding (model_id, capability_code, binding_code,
  protocol, definition_json, sort_order, create_time, create_by)
SELECT m.id, c.code, 'official-relay-h3', 'official-relay-video',
  JSON_OBJECT('code','official-relay-h3','protocol','official-relay-video','enabled',TRUE,
    'defaultBinding',TRUE,'apiSuffix','/v1/videos',
    'taskQuerySuffix','/v1/videos/%s',
    'billingMode','SKU','upstreamModel','MiniMax-H3',
    'capability',JSON_SET(JSON_EXTRACT(@aid_relay_h3_cap,'$'),'$.videoScenario',c.scenario,
      '$.aspectRatioOptions',IF(c.code='text_to_video',JSON_ARRAY('21:9','16:9','4:3','1:1','3:4','9:16'),
        JSON_ARRAY('21:9','16:9','4:3','1:1','3:4','9:16','adaptive')),
      '$.defaultAspectRatio','16:9',
      '$.supportsReferenceAudio',c.code='reference_to_video',
      '$.supportsVideoInput',c.code='reference_to_video',
      '$.maxReferenceAudios',IF(c.code='reference_to_video',3,0),
      '$.maxReferenceVideos',IF(c.code='reference_to_video',3,0),
      '$.maxReferenceImages',IF(c.code='text_to_video',0,IF(c.code='reference_to_video',9,
        IF(c.code='start_end_to_video',2,1))))),
  c.sort_order,NOW(),'system'
FROM aid_ai_model m JOIN (
  SELECT 'text_to_video' code,'text_to_video' scenario,0 sort_order UNION ALL
  SELECT 'image_to_video','first_frame',1 UNION ALL
  SELECT 'last_frame_to_video','last_frame',2 UNION ALL
  SELECT 'start_end_to_video','first_last_frame',3 UNION ALL
  SELECT 'reference_to_video','multimodal_reference',4
) c WHERE @aid_relay_new_h3 AND m.model_code='visual-aid-official-minimax-h3'
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model_protocol_binding x
    WHERE x.model_id=m.id AND x.capability_code=c.code AND x.binding_code='official-relay-h3');

INSERT INTO aid_ai_model
    (provider_id,model_code,real_model_code,model_name,model_type,generate_mode,protocol,api_suffix,status,del_flag,
     billing_mode,billing_rule_json,is_free,supports_text_input,supports_size_preset,default_size_code,capability_json,capability_inited,create_by,create_time)
SELECT p.id,'visual-aid-official-auto-hd','auto-hd','auto-hd-aid','video','video_to_video','official-relay-video','/v1/videos','1','0',
       'SKU',@aid_relay_hd_price,0,0,1,'720p',JSON_OBJECT('sizeOptions',JSON_ARRAY('720p','1080p','2K','4K'),
          'requiresConfiguredBilling',TRUE,'supportsVideoInput',TRUE,'maxReferenceVideos',1,
          'targetResolutionOptions',JSON_ARRAY('720p','1080p','2K','4K')),1,'system',NOW()
FROM aid_ai_provider p WHERE p.provider_code='visual_aid_official' AND p.del_flag='0' AND @aid_relay_new_hd;

-- 视频高清沿用现有画布工具的参数契约。
INSERT INTO aid_ai_model_capability (model_id,capability_code,generate_mode,definition_json,sort_order,create_time,create_by)
SELECT m.id,'video_enhance','video_to_video',
  JSON_OBJECT('code','video_enhance','label','视频高清','generateMode','video_to_video',
    'enabled',TRUE,'defaultCapability',TRUE,'evidenceStatus','VERIFIED_OFFICIAL',
    'sourceUrls',JSON_ARRAY('https://zy7iohi7at.apifox.cn/9548568m0'),
    'presentation',JSON_OBJECT('supportsTextInput',FALSE,'supportsVideoInput',TRUE,'supportsSizePreset',TRUE),
    'parameters',JSON_ARRAY(
      JSON_OBJECT('name','referenceVideoRecordIds','label','源视频','type','array',
        'items',JSON_OBJECT('name','resourceId','label','视频资源 ID','type','integer'),
        'required',TRUE,'minimum',1,'maximum',1,
        'formats',JSON_ARRAY('mp4','mov','mkv','webm'),
        'maxFileSizeBytes',5368709120),
      JSON_OBJECT('name','options','label','视频高清设置','type','object','properties',JSON_ARRAY(
        JSON_OBJECT('name','targetResolution','label','目标分辨率','type','string',
          'defaultValue','720p','choices',JSON_ARRAY('720p','1080p','2K','4K')))))),
  0,NOW(),'system'
FROM aid_ai_model m JOIN aid_ai_provider p ON p.id=m.provider_id
WHERE @aid_relay_new_hd AND p.provider_code='visual_aid_official' AND m.model_code='visual-aid-official-auto-hd'
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model_capability c WHERE c.model_id=m.id AND c.capability_code='video_enhance');

INSERT INTO aid_ai_model_protocol_binding
    (model_id,capability_code,binding_code,protocol,definition_json,sort_order,create_time,create_by)
SELECT m.id,'video_enhance','official-relay-hd','official-relay-video',
  JSON_OBJECT('code','official-relay-hd','protocol','official-relay-video','upstreamModel','auto-hd',
    'apiSuffix','/v1/videos','taskQuerySuffix','/v1/videos/%s','billingMode','SKU','defaultBinding',TRUE,'enabled',TRUE,
    'capability',CAST(m.capability_json AS JSON)),0,NOW(),'system'
FROM aid_ai_model m JOIN aid_ai_provider p ON p.id=m.provider_id
WHERE @aid_relay_new_hd AND p.provider_code='visual_aid_official' AND m.model_code='visual-aid-official-auto-hd'
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model_protocol_binding b WHERE b.model_id=m.id AND b.binding_code='official-relay-hd');

-- 池成员与业务能力按现有两张表写入，同一次迁移重复执行不恢复用户已移走的成员。
DROP TEMPORARY TABLE IF EXISTS tmp_aid_official_relay_binding;
CREATE TEMPORARY TABLE tmp_aid_official_relay_binding (
    model_code VARCHAR(100) NOT NULL,
    func_code VARCHAR(100) NOT NULL,
    capability_code VARCHAR(64) NOT NULL,
    is_default TINYINT NOT NULL,
    sort_order INT NOT NULL,
    PRIMARY KEY (model_code,func_code,capability_code)
);
INSERT INTO tmp_aid_official_relay_binding
SELECT 'visual-aid-official-minimax-h3','canvas.video.generate',capability_code,
       capability_code='text_to_video',sort_order
FROM aid_ai_model_capability c JOIN aid_ai_model m ON m.id=c.model_id
WHERE @aid_relay_new_h3 AND m.model_code='visual-aid-official-minimax-h3';

INSERT INTO tmp_aid_official_relay_binding
SELECT 'visual-aid-official-minimax-h3',targets.func_code,targets.capability_code,1,0
FROM (
  SELECT 'main_storyboard_video_image' func_code, 'image_to_video' capability_code UNION ALL
  SELECT 'main_storyboard_video_edge','start_end_to_video' UNION ALL
  SELECT 'main_storyboard_video','reference_to_video' UNION ALL
  SELECT 'main_storyboard_video_multi_pro','reference_to_video' UNION ALL
  SELECT 'main_storyboard_video_grid','reference_to_video'
) targets
WHERE @aid_relay_new_h3;
INSERT INTO tmp_aid_official_relay_binding
SELECT 'visual-aid-official-auto-hd','video_enhance','video_enhance',1,0
WHERE @aid_relay_new_hd;

UPDATE aid_ai_model_func_config f
JOIN (SELECT DISTINCT func_code,model_code FROM tmp_aid_official_relay_binding) t ON BINARY t.func_code=BINARY f.func_code
JOIN aid_ai_model m ON BINARY m.model_code=BINARY t.model_code
JOIN aid_ai_provider p ON p.id=m.provider_id AND p.provider_code='visual_aid_official'
SET f.model_ids=IF(JSON_VALID(f.model_ids),
        JSON_ARRAY_APPEND(f.model_ids,'$',m.id),JSON_ARRAY(m.id)),
    f.update_by='system',f.update_time=NOW()
WHERE f.del_flag='0' AND f.model_type='video'
  AND NOT IF(JSON_VALID(f.model_ids),
        JSON_CONTAINS(f.model_ids,CAST(m.id AS CHAR),'$')=1
        OR JSON_CONTAINS(f.model_ids,JSON_QUOTE(CAST(m.id AS CHAR)),'$')=1,FALSE);

INSERT INTO aid_ai_business_model_binding
    (func_code,model_id,capability_code,default_capability,sort_order,create_by,create_time)
SELECT f.func_code,m.id,t.capability_code,t.is_default,t.sort_order,'system',NOW()
FROM tmp_aid_official_relay_binding t
JOIN aid_ai_model_func_config f ON BINARY f.func_code=BINARY t.func_code AND f.del_flag='0' AND f.model_type='video'
JOIN aid_ai_model m ON BINARY m.model_code=BINARY t.model_code
JOIN aid_ai_provider p ON p.id=m.provider_id AND p.provider_code='visual_aid_official'
JOIN aid_ai_model_capability c ON c.model_id=m.id AND BINARY c.capability_code=BINARY t.capability_code
WHERE NOT EXISTS (SELECT 1 FROM aid_ai_business_model_binding b
                  WHERE b.func_code=f.func_code AND b.model_id=m.id AND BINARY b.capability_code=BINARY t.capability_code);

DROP TEMPORARY TABLE tmp_aid_official_relay_binding;
COMMIT;

-- 修正已安装的 auto-hd-aid 参数结构。保留正在使用的规格和业务设置。
START TRANSACTION;
UPDATE aid_ai_model_capability c
JOIN aid_ai_model m ON m.id=c.model_id AND m.model_code='visual-aid-official-auto-hd' AND m.del_flag='0'
JOIN aid_ai_provider p ON p.id=m.provider_id AND p.provider_code='visual_aid_official' AND p.del_flag='0'
SET c.definition_json=JSON_SET(c.definition_json,'$.parameters[1]',
        JSON_OBJECT('name','options','label','视频高清设置','type','object',
          'properties',JSON_ARRAY(JSON_EXTRACT(c.definition_json,'$.parameters[1]')))),
    c.update_by='system',c.update_time=NOW()
WHERE c.capability_code='video_enhance'
  AND JSON_UNQUOTE(JSON_EXTRACT(c.definition_json,'$.parameters[1].name'))='targetResolution';
SET @aid_relay_hd_definition_changed := ROW_COUNT();
UPDATE aid_ai_model_protocol_binding b
JOIN aid_ai_model m ON m.id=b.model_id AND m.model_code='visual-aid-official-auto-hd' AND m.del_flag='0'
JOIN aid_ai_provider p ON p.id=m.provider_id AND p.provider_code='visual_aid_official' AND p.del_flag='0'
SET b.definition_json=JSON_SET(b.definition_json,'$.capability.targetResolutionOptions',
                        JSON_EXTRACT(b.definition_json,'$.capability.sizeOptions')),
    b.update_by='system',b.update_time=NOW()
WHERE b.capability_code='video_enhance' AND b.binding_code='official-relay-hd'
  AND JSON_TYPE(JSON_EXTRACT(b.definition_json,'$.capability.sizeOptions'))='ARRAY'
  AND JSON_CONTAINS_PATH(b.definition_json,'one','$.capability.targetResolutionOptions')=0;
SET @aid_relay_hd_binding_changed := ROW_COUNT();
UPDATE aid_ai_model m JOIN aid_ai_provider p ON p.id=m.provider_id
SET m.config_version=COALESCE(m.config_version,0)+1,m.update_by='system',m.update_time=NOW()
WHERE p.provider_code='visual_aid_official' AND p.del_flag='0'
  AND m.model_code='visual-aid-official-auto-hd' AND m.del_flag='0'
  AND (@aid_relay_hd_definition_changed+@aid_relay_hd_binding_changed)>0;
COMMIT;

-- Update the built-in Relay identity on existing sites.
UPDATE aid_ai_provider
SET provider_name='Relay', logo_url='/brand-icons/visual_aid_official.png'
WHERE provider_code='visual_aid_official' AND del_flag='0'
  AND (NOT (provider_name <=> 'Relay') OR NOT (logo_url <=> '/brand-icons/visual_aid_official.png'));

-- A code-only alias keeps the active model ID usable after a rename.
ALTER TABLE aid_ai_model_alias MODIFY COLUMN legacy_model_id BIGINT NULL;

-- Bind Vidu lip-sync to the existing workflow pool mechanism; preserve administrator choices.
START TRANSACTION;
SET @relay_lip_sync_id := (
    SELECT m.id FROM aid_ai_model m JOIN aid_ai_provider p ON p.id=m.provider_id
    JOIN aid_ai_model_capability c ON c.model_id=m.id AND c.capability_code='lip_sync'
    WHERE p.provider_code='vidu' AND p.del_flag='0' AND m.del_flag='0'
      AND m.model_code IN ('lip-sync','vidu-q3-lipsync')
    ORDER BY (m.model_code='lip-sync') DESC LIMIT 1
);
INSERT INTO aid_ai_model_func_config(func_name,func_code,model_type,generate_mode,model_ids,status,del_flag,create_by,create_time)
SELECT '分镜对口型','storyboard_lip_sync','video','lip_sync',JSON_ARRAY(@relay_lip_sync_id),'0','0','system',NOW()
WHERE @relay_lip_sync_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model_func_config WHERE func_code='storyboard_lip_sync');
INSERT INTO aid_ai_business_model_binding(func_code,model_id,capability_code,default_capability,sort_order,create_by,create_time)
SELECT f.func_code,@relay_lip_sync_id,'lip_sync',1,0,'system',NOW()
FROM aid_ai_model_func_config f
WHERE f.func_code='storyboard_lip_sync' AND f.del_flag='0'
  AND JSON_CONTAINS(f.model_ids, CAST(@relay_lip_sync_id AS CHAR), '$')=1
  AND NOT EXISTS (SELECT 1 FROM aid_ai_business_model_binding b
                  WHERE b.model_id=@relay_lip_sync_id AND b.func_code=f.func_code);

-- Bind the documented Topaz image upscaler to the existing image-upscale pool.
SET @relay_topaz_upscale_id := (
    SELECT m.id FROM aid_ai_model m JOIN aid_ai_provider p ON p.id=m.provider_id
    JOIN aid_ai_model_capability c ON c.model_id=m.id AND c.capability_code='image_upscale'
    WHERE p.provider_code='topaz' AND p.del_flag='0' AND m.del_flag='0'
      AND m.model_code IN ('Standard V2','topaz-standard-2')
    ORDER BY (m.model_code='Standard V2') DESC LIMIT 1
);
UPDATE aid_ai_model_func_config f
SET f.model_ids=JSON_ARRAY_APPEND(f.model_ids,'$',@relay_topaz_upscale_id)
WHERE f.func_code='image_upscale' AND f.del_flag='0' AND @relay_topaz_upscale_id IS NOT NULL
  AND JSON_CONTAINS(f.model_ids, CAST(@relay_topaz_upscale_id AS CHAR), '$')=0
  AND JSON_CONTAINS(f.model_ids, JSON_QUOTE(CAST(@relay_topaz_upscale_id AS CHAR)), '$')=0;
INSERT INTO aid_ai_business_model_binding(func_code,model_id,capability_code,default_capability,sort_order,create_by,create_time)
SELECT f.func_code,@relay_topaz_upscale_id,'image_upscale',1,JSON_LENGTH(f.model_ids)-1,'system',NOW()
FROM aid_ai_model_func_config f
WHERE f.func_code='image_upscale' AND f.del_flag='0' AND @relay_topaz_upscale_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM aid_ai_business_model_binding b
                  WHERE b.model_id=@relay_topaz_upscale_id AND b.func_code=f.func_code);
COMMIT;

-- GPT-6.1 / GPT-6.2 first-party model definitions and DeepSeek Flash identity.
-- Official rates: https://developers.openai.com/api/docs/pricing#text-tokens
-- Runtime prices use the same CNY conversion as the existing OpenAI catalog (USD * 7).
START TRANSACTION;

SET @aid_deepseek := (SELECT id FROM aid_ai_provider WHERE provider_code='deepseek' AND del_flag='0' LIMIT 1);
SET @aid_openai := (SELECT id FROM aid_ai_provider WHERE provider_code='openai' AND del_flag='0' LIMIT 1);
SET @aid_wrong_flash := (
    SELECT m.id FROM aid_ai_model m
    WHERE m.provider_id=@aid_deepseek AND m.del_flag='0' AND m.model_code='deepseek-v4.1-flash'
      AND NOT EXISTS (SELECT 1 FROM aid_ai_model occupied WHERE occupied.model_code='deepseek-flash')
      AND NOT EXISTS (SELECT 1 FROM aid_ai_model_alias a
                      WHERE a.legacy_model_code='deepseek-flash' AND a.model_id<>m.id)
    LIMIT 1
);

UPDATE aid_ai_model
SET model_code='deepseek-flash', real_model_code='deepseek-flash', update_time=NOW(), update_by='system',
    config_version=COALESCE(config_version,0)+1
WHERE id=@aid_wrong_flash;
UPDATE aid_ai_model_protocol_binding
SET definition_json=JSON_SET(definition_json,'$.upstreamModel','deepseek-flash'), update_time=NOW(), update_by='system'
WHERE model_id=@aid_wrong_flash AND JSON_VALID(definition_json)
  AND JSON_UNQUOTE(JSON_EXTRACT(definition_json,'$.upstreamModel'))='deepseek-v4.1-flash';

INSERT INTO aid_ai_model_alias (legacy_model_code,model_id,capability_code,binding_code,create_by,create_time)
SELECT 'deepseek-v4.1-flash',b.model_id,b.capability_code,b.binding_code,'system',NOW()
FROM aid_ai_model_protocol_binding b
WHERE b.model_id=@aid_wrong_flash AND JSON_VALID(b.definition_json)
  AND JSON_UNQUOTE(JSON_EXTRACT(b.definition_json,'$.defaultBinding'))='true'
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model_alias a WHERE a.legacy_model_code='deepseek-v4.1-flash')
ORDER BY (b.protocol='deepseek:chat-completions') DESC,b.sort_order,b.id LIMIT 1;

SET @aid_flash_id := (SELECT id FROM aid_ai_model WHERE provider_id=@aid_deepseek AND del_flag='0' AND model_code='deepseek-flash' LIMIT 1);
UPDATE aid_agent SET model_code='deepseek-flash',update_time=NOW(),update_by='system'
WHERE @aid_flash_id IS NOT NULL AND model_code='deepseek-v4.1-flash';
UPDATE aid_skill SET model_code='deepseek-flash',update_time=NOW(),update_by='system'
WHERE @aid_flash_id IS NOT NULL AND model_code='deepseek-v4.1-flash';
UPDATE aid_gen_agent_pool SET model_code='deepseek-flash',update_time=NOW(),update_by='system'
WHERE @aid_flash_id IS NOT NULL AND model_code='deepseek-v4.1-flash';
UPDATE aid_project_gen_config SET model_code='deepseek-flash',update_time=NOW(),update_by='system'
WHERE @aid_flash_id IS NOT NULL AND model_code='deepseek-v4.1-flash';
UPDATE aid_previz_project SET model_code='deepseek-flash',update_time=NOW()
WHERE @aid_flash_id IS NOT NULL AND model_code='deepseek-v4.1-flash';
UPDATE aid_provider_error_rule SET model_code='deepseek-flash',update_time=NOW(),update_by='system'
WHERE @aid_flash_id IS NOT NULL AND provider_code='deepseek' AND model_code='deepseek-v4.1-flash';

DROP TEMPORARY TABLE IF EXISTS tmp_openai_61_62;
CREATE TEMPORARY TABLE tmp_openai_61_62 (
    code VARCHAR(50) PRIMARY KEY, name VARCHAR(80) NOT NULL,
    input_usd DECIMAL(10,4) NOT NULL, output_usd DECIMAL(10,4) NOT NULL,
    flex_enabled TINYINT NOT NULL, ultra_enabled TINYINT NOT NULL, background_enabled TINYINT NOT NULL,
    none_enabled TINYINT NOT NULL, capability JSON NULL, billing JSON NULL
);
INSERT INTO tmp_openai_61_62
    (code,name,input_usd,output_usd,flex_enabled,ultra_enabled,background_enabled,none_enabled)
VALUES ('gpt-6.2-astra','GPT-6.2 Astra',8,40,0,1,1,0),
       ('gpt-6.2-sol','GPT-6.2 Sol',2,10,0,1,1,0),
       ('gpt-6.1-sol','GPT-6.1 Sol',2,10,1,1,0,0),
       ('gpt-6.1-terra','GPT-6.1 Terra',1,5,1,0,1,1);

UPDATE tmp_openai_61_62
SET capability=JSON_OBJECT(
    'inputModalities', JSON_ARRAY('TEXT','IMAGE','DOCUMENT'), 'outputModalities', JSON_ARRAY('TEXT'),
    'supportsImageInput', TRUE, 'supportsMultiImageInput', TRUE, 'supportsVideoInput', FALSE,
    'supportsAudioInput', FALSE, 'supportsDocumentInput', TRUE,
    'maxInputDocumentFileSizeMb',50,'inputDocumentFormats',JSON_ARRAY(
        'application/csv','application/graphql','application/javascript','application/json','application/json5','application/msword','application/pdf','application/rtf',
        'application/toml','application/typescript','application/vnd.apple.iwork','application/vnd.apple.keynote','application/vnd.apple.pages','application/vnd.google-apps.document','application/vnd.google-apps.presentation','application/vnd.google-apps.spreadsheet',
        'application/vnd.ms-excel','application/vnd.ms-powerpoint','application/vnd.oasis.opendocument.text','application/vnd.openxmlformats-officedocument.presentationml.presentation','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/x-awk','application/x-bash',
        'application/x-graphql','application/x-httpd-php','application/x-httpd-php-source','application/x-iif','application/x-json5','application/x-ndjson','application/x-patch','application/x-php',
        'application/x-powershell','application/x-protobuf','application/x-rust','application/x-scala','application/x-sql','application/x-subrip','application/x-terraform','application/x-toml',
        'application/x-yaml','application/yaml','asm','bat','c','cc','conf','cpp',
        'css','csv','cxx','def','dic','doc','docx','dot',
        'eml','h','hh','htm','html','ics','ifb','iif',
        'in','js','json','ksh','list','log','markdown','md',
        'message/rfc822','mht','mhtml','mime','mjs','nws','odt','pdf',
        'pl','pot','ppa','pps','ppt','pptx','pwz','py',
        'rst','rtf','s','sql','srt','text','text/calendar','text/css',
        'text/csv','text/html','text/javascript','text/jsx','text/markdown','text/plain','text/rtf','text/srt',
        'text/tsv','text/tsx','text/vbscript','text/vtt','text/x-asm','text/x-astro','text/x-awk','text/x-bash',
        'text/x-c','text/x-c++','text/x-clojure','text/x-cmake','text/x-csharp','text/x-dart','text/x-diff','text/x-dockerfile',
        'text/x-ejs','text/x-elixir','text/x-erb','text/x-erlang','text/x-go','text/x-golang','text/x-gradle','text/x-graphql',
        'text/x-groovy','text/x-handlebars','text/x-haskell','text/x-hcl','text/x-iif','text/x-ini','text/x-jade','text/x-java',
        'text/x-jinja2','text/x-julia','text/x-kotlin','text/x-less','text/x-liquid','text/x-lisp','text/x-lua','text/x-makefile',
        'text/x-mustache','text/x-objectivec','text/x-objectivec++','text/x-patch','text/x-perl','text/x-php','text/x-properties','text/x-protobuf',
        'text/x-pug','text/x-python','text/x-r','text/x-rst','text/x-ruby','text/x-rust','text/x-sass','text/x-scala',
        'text/x-script.python','text/x-scss','text/x-sh','text/x-shellscript','text/x-sql','text/x-subrip','text/x-swift','text/x-terraform',
        'text/x-tex','text/x-tmpl','text/x-toml','text/x-twig','text/x-typescript','text/x-vcard','text/x-yaml','text/x-zsh',
        'text/xml','tsv','txt','vcf','vtt','wiz','xla','xlb',
        'xlc','xlm','xls','xlsx','xlt','xlw','xml'),
    'inputImageFormats', JSON_ARRAY('jpeg','jpg','png','webp','gif'), 'maxInputImages',1500,
    'maxInputMediaTotalFileSizeMb',512,
    'supportsStreaming', TRUE, 'supportsStructuredOutput', TRUE, 'supportsJsonObject', TRUE,
    'supportsJsonSchema', TRUE, 'supportsJsonSchemaStreaming', TRUE, 'supportsFunctionCalling', TRUE, 'supportsToolCalling', TRUE,
    'supportsReasoning', TRUE, 'defaultReasoningEnabled', TRUE, 'supportsReasoningDisable',
        JSON_EXTRACT(IF(none_enabled=1,'true','false'),'$'),
    'supportsReasoningSummary',TRUE,'reasoningApiStyle','OPENAI','outputTokenApiField','max_output_tokens',
    'allowedReasoningLevels', JSON_EXTRACT(IF(none_enabled=1,'["none","low","medium","high","xhigh","max"]',
                                              '["low","medium","high","xhigh","max"]'),'$'),
    'defaultReasoningLevel','medium','contextWindowTokens',1050000,'maxInputTokens',922000,'maxOutputTokens',128000,
    'capabilitySourceUrls', JSON_ARRAY(CONCAT('https://developers.openai.com/api/docs/models/',code),
                                      'https://developers.openai.com/api/docs/pricing#text-tokens'),
    'officialEndpoints',JSON_ARRAY('/v1/responses','/v1/chat/completions','/v1/batches'),
    'officialTools',JSON_ARRAY('web_search','file_search','image_generation','code_interpreter',
                                   'hosted_shell','apply_patch','skills','computer_use','mcp','tool_search'),
    'officialBatchRate',0.5,'officialFastRate',2,'officialRegionalUplift',0.1,
    'officialFlexRate',IF(flex_enabled=1,0.5,NULL),
    'officialUltrafastRate',IF(ultra_enabled=1,6,NULL),
    'officialUltrafastPromotion',IF(code LIKE 'gpt-6.2-%',
         JSON_OBJECT('rate',3,'endsExclusive','2027-03-01T08:00:00Z'),NULL),
    'officialBackgroundWindows',IF(background_enabled=1,JSON_OBJECT('2h',0.7,'8h',0.6),NULL),
    'promptCacheRetention',JSON_ARRAY('30m','12h'));

DROP TEMPORARY TABLE IF EXISTS tmp_openai_61_62_prices;
CREATE TEMPORARY TABLE tmp_openai_61_62_prices (
    code VARCHAR(50) PRIMARY KEY, skus JSON NOT NULL
);
SET @aid_previous_group_concat := @@SESSION.group_concat_max_len;
SET SESSION group_concat_max_len=65536;
INSERT INTO tmp_openai_61_62_prices
SELECT catalog.code, CAST(CONCAT('[',GROUP_CONCAT(JSON_OBJECT(
    'skuCode',CONCAT(UPPER(REPLACE(REPLACE(catalog.code,'-','_'),'.','_')),'_',UPPER(t.tier),'_',UPPER(c.ttl),'_',r.lo),
    'skuName',CONCAT(t.tier,' / ',c.ttl,' / ',IF(r.lo=0,'短上下文','长上下文')),
    'priority',10,'enabled',TRUE,
    'match',JSON_OBJECT('openAiTier',t.tier,'openAiCacheTtl',c.ttl,'inputTokensMin',r.lo,'inputTokensMax',r.hi),
    'inputPricePerMillion',ROUND(catalog.input_usd*7*t.factor*r.input_factor,8),
    'cachedInputPricePerMillion',ROUND(catalog.input_usd*0.05*7*t.factor*r.input_factor,8),
    'cacheWritePricePerMillion',ROUND(catalog.input_usd*c.factor*7*t.factor*r.input_factor,8),
    'outputPricePerMillion',ROUND(catalog.output_usd*7*t.factor*r.output_factor,8),
    'reasoningPricePerMillion',ROUND(catalog.output_usd*7*t.factor*r.output_factor,8)
) ORDER BY t.tier,c.ttl,r.lo SEPARATOR ','),']') AS JSON)
FROM tmp_openai_61_62 catalog
CROSS JOIN (
    SELECT 'default' tier,1 factor UNION ALL SELECT 'fast',2 UNION ALL SELECT 'flex',0.5
    UNION ALL SELECT 'ultrafast',6 UNION ALL SELECT 'ultrafast_promo',3
) t
CROSS JOIN (SELECT '30m' ttl,1.25 factor UNION ALL SELECT '12h',2.5) c
CROSS JOIN (SELECT 0 lo,272000 hi,1 input_factor,1 output_factor UNION ALL SELECT 272001,922000,2,1.5) r
WHERE (t.tier NOT IN ('ultrafast','ultrafast_promo') OR catalog.ultra_enabled=1)
  AND (t.tier <> 'flex' OR catalog.flex_enabled=1)
  AND (t.tier <> 'ultrafast_promo' OR catalog.code LIKE 'gpt-6.2-%')
GROUP BY catalog.code;
SET SESSION group_concat_max_len=@aid_previous_group_concat;
UPDATE tmp_openai_61_62 catalog JOIN tmp_openai_61_62_prices prices ON prices.code=catalog.code
SET catalog.billing=JSON_OBJECT('mode','SKU','meterType','TOKEN','chargeType','TEXT',
    'preHold',TRUE,'matchStrategy','FIRST_HIT','params',JSON_ARRAY(),'skus',prices.skus,
    'settleRule',JSON_OBJECT('settleMode','REFUND_ONLY','allowRefund',TRUE,'allowExtraCharge',FALSE,
        'usageSource','PROVIDER_USAGE','charToTokenRatio',2,'usagePricingMode','BUCKETED'));
DROP TEMPORARY TABLE tmp_openai_61_62_prices;

-- Seed default text pools only when this provider first acquires the model.
DROP TEMPORARY TABLE IF EXISTS tmp_openai_new_pool_model;
CREATE TEMPORARY TABLE tmp_openai_new_pool_model (code VARCHAR(50) PRIMARY KEY);
INSERT INTO tmp_openai_new_pool_model(code)
SELECT c.code FROM tmp_openai_61_62 c
WHERE NOT EXISTS (SELECT 1 FROM aid_ai_model m WHERE m.provider_id=@aid_openai
    AND m.model_code=c.code AND m.del_flag='0');

SET @aid_legacy_terra := (SELECT id FROM aid_ai_model
    WHERE provider_id=@aid_deepseek AND model_code='gpt-6.1-terra' AND del_flag='0'
      AND COALESCE(dedicated_connection_enabled,0)=0 LIMIT 1);
UPDATE aid_ai_model m JOIN tmp_openai_61_62 c ON BINARY c.code=BINARY m.model_code
SET m.provider_id=@aid_openai,m.real_model_code=c.code,m.model_name=c.name,m.model_type='text',m.generate_mode='text',
    m.protocol='openai-responses',m.api_suffix='/v1/responses',m.billing_mode='SKU',m.billing_rule_json=c.billing,
    m.billing_version=COALESCE(m.billing_version,0)+1,m.billing_multiplier=1,m.is_free=0,
    m.capability_json=c.capability,m.capability_inited=1,m.supports_text_input=1,m.supports_image_input=1,
    m.supports_multi_image_input=1,m.supports_system_prompt=1,m.official_price_url='https://developers.openai.com/api/docs/pricing#text-tokens',
    m.config_version=COALESCE(m.config_version,0)+1,m.update_time=NOW(),m.update_by='system'
WHERE @aid_openai IS NOT NULL AND m.id=@aid_legacy_terra;

INSERT INTO aid_ai_model
    (provider_id,model_code,real_model_code,model_name,model_type,generate_mode,protocol,api_suffix,
     priority,status,del_flag,create_time,create_by,billing_mode,billing_rule_json,billing_version,
     billing_multiplier,supports_text_input,supports_system_prompt,supports_image_input,supports_multi_image_input,
     max_output_count,default_output_count,capability_json,capability_inited,official_price_url,is_free,config_version)
SELECT @aid_openai,c.code,c.code,c.name,'text','text','openai-responses','/v1/responses',100,'1','0',NOW(),'system',
       'SKU',c.billing,1,1,1,1,1,1,1,1,c.capability,1,'https://developers.openai.com/api/docs/pricing#text-tokens',0,1
FROM tmp_openai_61_62 c
WHERE @aid_openai IS NOT NULL AND NOT EXISTS (SELECT 1 FROM aid_ai_model m WHERE BINARY m.model_code=BINARY c.code);

INSERT INTO aid_ai_model_capability
    (model_id,capability_code,generate_mode,definition_json,sort_order,create_time,create_by)
SELECT m.id,'text','text',JSON_OBJECT('code','text','label','文本生成与图片理解','generateMode','text',
    'enabled',TRUE,'defaultCapability',TRUE,'evidenceStatus','OFFICIAL','parameters',JSON_ARRAY(),
    'presentation',JSON_OBJECT('supportsTextInput',TRUE,'supportsImageInput',TRUE,'supportsMultiImageInput',TRUE,
       'supportsSystemPrompt',TRUE,'maxOutputCount',1,'defaultOutputCount',1)),0,NOW(),'system'
FROM aid_ai_model m JOIN tmp_openai_61_62 c ON BINARY c.code=BINARY m.model_code
WHERE m.provider_id=@aid_openai AND m.del_flag='0'
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model_capability existing WHERE existing.model_id=m.id AND existing.capability_code='text');

-- Reuse the migrated Terra default binding and its code if it is referenced by existing work.
UPDATE aid_ai_model_protocol_binding b JOIN aid_ai_model m ON m.id=b.model_id
JOIN tmp_openai_61_62 c ON BINARY c.code=BINARY m.model_code
SET b.protocol='openai-responses', b.definition_json=JSON_SET(b.definition_json,
    '$.protocol','openai-responses','$.upstreamModel',c.code,'$.apiSuffix','/v1/responses',
    '$.capability',c.capability,'$.billingMode','SKU','$.billingRule',c.billing), b.update_time=NOW(),b.update_by='system'
WHERE m.provider_id=@aid_openai AND m.id=@aid_legacy_terra AND b.capability_code='text'
  AND JSON_VALID(b.definition_json) AND JSON_UNQUOTE(JSON_EXTRACT(b.definition_json,'$.defaultBinding'))='true'
  AND b.protocol<>'openai-responses';

INSERT INTO aid_ai_model_protocol_binding
    (model_id,capability_code,binding_code,protocol,definition_json,sort_order,create_time,create_by)
SELECT m.id,'text',r.code,r.protocol,JSON_OBJECT(
    'code',r.code,'protocol',r.protocol,'apiSuffix',r.path,'upstreamModel',m.real_model_code,
    'enabled',TRUE,'defaultBinding',JSON_EXTRACT(IF(r.sort_order=0,'true','false'),'$'),
    'costCredits',0,'billingMode','SKU','billingRule',c.billing,
    'capability',IF(r.sort_order=0,c.capability,JSON_SET(c.capability,'$.outputTokenApiField',r.output_field,
        '$.inputModalities',JSON_ARRAY('TEXT','IMAGE'),'$.supportsDocumentInput',JSON_EXTRACT('false','$'),
        '$.supportsToolCalling',JSON_EXTRACT('false','$'))),
    'presentation',JSON_OBJECT('supportsTextInput',TRUE,'supportsImageInput',TRUE,'supportsMultiImageInput',TRUE,
       'supportsSystemPrompt',TRUE,'maxOutputCount',1,'defaultOutputCount',1),
    'fixedParameters',JSON_OBJECT(),'parameterMapping',JSON_OBJECT()),r.sort_order,NOW(),'system'
FROM aid_ai_model m JOIN tmp_openai_61_62 c ON BINARY c.code=BINARY m.model_code
CROSS JOIN (SELECT 'openai_responses' code,'openai-responses' protocol,'/v1/responses' path,'max_output_tokens' output_field,0 sort_order
        UNION ALL SELECT 'openai_chat','openai-compatible-text','/v1/chat/completions','max_completion_tokens',1) r
WHERE m.provider_id=@aid_openai AND m.del_flag='0'
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model_protocol_binding b
                  WHERE b.model_id=m.id AND b.capability_code='text' AND BINARY b.protocol=BINARY r.protocol);

-- Upgrade model and route flags when the first configuration is already present.
UPDATE aid_ai_model m JOIN tmp_openai_61_62 c ON BINARY c.code=BINARY m.model_code
SET m.capability_json=JSON_SET(m.capability_json,'$.supportsToolCalling',JSON_EXTRACT('true','$')),
    m.config_version=COALESCE(m.config_version,0)+1
WHERE m.provider_id=@aid_openai AND m.del_flag='0' AND m.protocol='openai-responses'
  AND JSON_VALID(m.capability_json)
  AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(m.capability_json,'$.supportsToolCalling')),'')<>'true';
UPDATE aid_ai_model_protocol_binding r JOIN aid_ai_model m ON m.id=r.model_id
JOIN tmp_openai_61_62 c ON BINARY c.code=BINARY m.model_code
SET r.definition_json=JSON_SET(r.definition_json,'$.capability.supportsToolCalling',JSON_EXTRACT('true','$'))
WHERE m.provider_id=@aid_openai AND m.del_flag='0' AND r.protocol='openai-responses'
  AND JSON_VALID(r.definition_json)
  AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.definition_json,'$.capability.supportsToolCalling')),'')<>'true';

-- Add selectable models without changing the existing defaults.

SET @aid_openai_model_id := (SELECT m.id FROM aid_ai_model m JOIN tmp_openai_new_pool_model fresh ON fresh.code=m.model_code
    WHERE provider_id=@aid_openai AND del_flag='0' AND model_code='gpt-6.1-sol' LIMIT 1);
UPDATE aid_ai_model_func_config f
SET f.model_ids=JSON_ARRAY_APPEND(f.model_ids,'$',@aid_openai_model_id)
WHERE @aid_openai_model_id IS NOT NULL AND f.model_type='text' AND f.status='0' AND f.del_flag='0'
  AND JSON_CONTAINS(f.model_ids,CAST(@aid_openai_model_id AS CHAR),'$')=0
  AND JSON_CONTAINS(f.model_ids,JSON_QUOTE(CAST(@aid_openai_model_id AS CHAR)),'$')=0;
INSERT INTO aid_ai_business_model_binding(func_code,model_id,capability_code,default_capability,sort_order,create_by,create_time)
SELECT f.func_code,@aid_openai_model_id,'text',1,JSON_LENGTH(f.model_ids)-1,'system',NOW()
FROM aid_ai_model_func_config f
WHERE @aid_openai_model_id IS NOT NULL AND f.model_type='text' AND f.status='0' AND f.del_flag='0'
  AND NOT EXISTS (SELECT 1 FROM aid_ai_business_model_binding b
     WHERE b.model_id=@aid_openai_model_id AND b.func_code=f.func_code AND b.capability_code='text');

SET @aid_openai_model_id := (SELECT m.id FROM aid_ai_model m JOIN tmp_openai_new_pool_model fresh ON fresh.code=m.model_code
    WHERE provider_id=@aid_openai AND del_flag='0' AND model_code='gpt-6.1-terra' LIMIT 1);
UPDATE aid_ai_model_func_config f
SET f.model_ids=JSON_ARRAY_APPEND(f.model_ids,'$',@aid_openai_model_id)
WHERE @aid_openai_model_id IS NOT NULL AND f.model_type='text' AND f.status='0' AND f.del_flag='0'
  AND JSON_CONTAINS(f.model_ids,CAST(@aid_openai_model_id AS CHAR),'$')=0
  AND JSON_CONTAINS(f.model_ids,JSON_QUOTE(CAST(@aid_openai_model_id AS CHAR)),'$')=0;
INSERT INTO aid_ai_business_model_binding(func_code,model_id,capability_code,default_capability,sort_order,create_by,create_time)
SELECT f.func_code,@aid_openai_model_id,'text',1,JSON_LENGTH(f.model_ids)-1,'system',NOW()
FROM aid_ai_model_func_config f
WHERE @aid_openai_model_id IS NOT NULL AND f.model_type='text' AND f.status='0' AND f.del_flag='0'
  AND NOT EXISTS (SELECT 1 FROM aid_ai_business_model_binding b
     WHERE b.model_id=@aid_openai_model_id AND b.func_code=f.func_code AND b.capability_code='text');

SET @aid_openai_model_id := (SELECT m.id FROM aid_ai_model m JOIN tmp_openai_new_pool_model fresh ON fresh.code=m.model_code
    WHERE provider_id=@aid_openai AND del_flag='0' AND model_code='gpt-6.2-astra' LIMIT 1);
UPDATE aid_ai_model_func_config f
SET f.model_ids=JSON_ARRAY_APPEND(f.model_ids,'$',@aid_openai_model_id)
WHERE @aid_openai_model_id IS NOT NULL AND f.model_type='text' AND f.status='0' AND f.del_flag='0'
  AND JSON_CONTAINS(f.model_ids,CAST(@aid_openai_model_id AS CHAR),'$')=0
  AND JSON_CONTAINS(f.model_ids,JSON_QUOTE(CAST(@aid_openai_model_id AS CHAR)),'$')=0;
INSERT INTO aid_ai_business_model_binding(func_code,model_id,capability_code,default_capability,sort_order,create_by,create_time)
SELECT f.func_code,@aid_openai_model_id,'text',1,JSON_LENGTH(f.model_ids)-1,'system',NOW()
FROM aid_ai_model_func_config f
WHERE @aid_openai_model_id IS NOT NULL AND f.model_type='text' AND f.status='0' AND f.del_flag='0'
  AND NOT EXISTS (SELECT 1 FROM aid_ai_business_model_binding b
     WHERE b.model_id=@aid_openai_model_id AND b.func_code=f.func_code AND b.capability_code='text');

SET @aid_openai_model_id := (SELECT m.id FROM aid_ai_model m JOIN tmp_openai_new_pool_model fresh ON fresh.code=m.model_code
    WHERE provider_id=@aid_openai AND del_flag='0' AND model_code='gpt-6.2-sol' LIMIT 1);
UPDATE aid_ai_model_func_config f
SET f.model_ids=JSON_ARRAY_APPEND(f.model_ids,'$',@aid_openai_model_id)
WHERE @aid_openai_model_id IS NOT NULL AND f.model_type='text' AND f.status='0' AND f.del_flag='0'
  AND JSON_CONTAINS(f.model_ids,CAST(@aid_openai_model_id AS CHAR),'$')=0
  AND JSON_CONTAINS(f.model_ids,JSON_QUOTE(CAST(@aid_openai_model_id AS CHAR)),'$')=0;
INSERT INTO aid_ai_business_model_binding(func_code,model_id,capability_code,default_capability,sort_order,create_by,create_time)
SELECT f.func_code,@aid_openai_model_id,'text',1,JSON_LENGTH(f.model_ids)-1,'system',NOW()
FROM aid_ai_model_func_config f
WHERE @aid_openai_model_id IS NOT NULL AND f.model_type='text' AND f.status='0' AND f.del_flag='0'
  AND NOT EXISTS (SELECT 1 FROM aid_ai_business_model_binding b
     WHERE b.model_id=@aid_openai_model_id AND b.func_code=f.func_code AND b.capability_code='text');
DROP TEMPORARY TABLE tmp_openai_new_pool_model;
DROP TEMPORARY TABLE tmp_openai_61_62;

INSERT INTO aid_provider_error_rule(provider_code,rule_name,match_type,match_pattern,error_code,priority,enabled,is_builtin,create_by,create_time)
SELECT 'openai',rules.name,'CODE',rules.pattern,rules.code,rules.priority,1,1,'system',NOW()
FROM (
    SELECT 'OpenAI API Key' name,'invalid_api_key' pattern,'UPSTREAM_AUTH_INVALID' code,5 priority
    UNION ALL SELECT 'OpenAI 模型授权','model_not_found,permission_denied','UPSTREAM_MODEL_ACCESS_DENIED',6
    UNION ALL SELECT 'OpenAI 额度','insufficient_quota,billing_hard_limit_reached','PROVIDER_QUOTA_EXHAUSTED',7
    UNION ALL SELECT 'OpenAI 限流','rate_limit_exceeded','UPSTREAM_RATE_LIMITED',8
    UNION ALL SELECT 'OpenAI 参数','context_length_exceeded,unsupported_value,invalid_value,invalid_type','MODEL_PARAMETER_INCOMPATIBLE',9
    UNION ALL SELECT 'OpenAI 内容限制','content_policy_violation,content_filter','UPSTREAM_CONTENT_FILTERED',10
    UNION ALL SELECT 'OpenAI 服务错误','server_error,internal_error','UPSTREAM_SERVER_ERROR',11
) rules
WHERE NOT EXISTS (SELECT 1 FROM aid_provider_error_rule existing
    WHERE existing.provider_code='openai' AND existing.model_code IS NULL AND BINARY existing.rule_name=BINARY rules.name);
COMMIT;

-- OpenAI Responses 2h/8h 窗口，按稳定 SKU 编码补齐，保留现有费率、倍率和业务绑定。
DROP TEMPORARY TABLE IF EXISTS tmp_openai_background_sku;
CREATE TEMPORARY TABLE tmp_openai_background_sku (
  model_code VARCHAR(50) NOT NULL, sku_code VARCHAR(90) NOT NULL, sku JSON NOT NULL,
  PRIMARY KEY (model_code,sku_code)
);
INSERT INTO tmp_openai_background_sku
SELECT model.code,
  CONCAT(UPPER(REPLACE(REPLACE(model.code,'-','_'),'.','_')),'_',UPPER(t.tier),'_',UPPER(c.ttl),'_',r.lo),
  JSON_OBJECT(
    'skuCode', CONCAT(UPPER(REPLACE(REPLACE(model.code,'-','_'),'.','_')),'_',UPPER(t.tier),'_',UPPER(c.ttl),'_',r.lo),
    'skuName', CONCAT(t.tier,' / ',c.ttl,' / ',IF(r.lo=0,'短上下文','长上下文')),
    'priority',10,'enabled',TRUE,
    'match',JSON_OBJECT('openAiTier',t.tier,'openAiCacheTtl',c.ttl,'inputTokensMin',r.lo,'inputTokensMax',r.hi),
    'inputPricePerMillion',ROUND(model.input_usd*7*t.factor*r.input_factor,8),
    'cachedInputPricePerMillion',ROUND(model.input_usd*0.05*7*t.factor*r.input_factor,8),
    'cacheWritePricePerMillion',ROUND(model.input_usd*c.factor*7*t.factor*r.input_factor,8),
    'outputPricePerMillion',ROUND(model.output_usd*7*t.factor*r.output_factor,8),
    'reasoningPricePerMillion',ROUND(model.output_usd*7*t.factor*r.output_factor,8))
FROM (SELECT 'gpt-6.2-astra' code,8 input_usd,40 output_usd
      UNION ALL SELECT 'gpt-6.2-sol',2,10 UNION ALL SELECT 'gpt-6.1-terra',1,5) model
CROSS JOIN (SELECT 'background_2h' tier,0.7 factor UNION ALL SELECT 'background_8h',0.6) t
CROSS JOIN (SELECT '30m' ttl,1.25 factor UNION ALL SELECT '12h',2.5) c
CROSS JOIN (SELECT 0 lo,272000 hi,1 input_factor,1 output_factor UNION ALL SELECT 272001,922000,2,1.5) r;

SET @aid_background_chunk_limit := @@SESSION.group_concat_max_len;
SET SESSION group_concat_max_len=32768;
UPDATE aid_ai_model m JOIN (
  SELECT existing_rule.id, CAST(CONCAT('[',GROUP_CONCAT(new_sku.sku ORDER BY new_sku.sku_code SEPARATOR ','),']') AS JSON) additions
  FROM aid_ai_model existing_rule
  JOIN aid_ai_provider p ON p.id=existing_rule.provider_id AND p.provider_code='openai' AND p.del_flag='0'
  JOIN tmp_openai_background_sku new_sku ON BINARY new_sku.model_code=BINARY existing_rule.model_code
  WHERE existing_rule.del_flag='0' AND existing_rule.protocol='openai-responses' AND JSON_VALID(existing_rule.billing_rule_json)
    AND JSON_TYPE(JSON_EXTRACT(existing_rule.billing_rule_json,'$.skus'))='ARRAY'
    AND COALESCE(JSON_CONTAINS(JSON_EXTRACT(existing_rule.billing_rule_json,'$.skus[*].skuCode'),JSON_QUOTE(new_sku.sku_code)),0)=0
  GROUP BY existing_rule.id
) missing ON missing.id=m.id
SET m.billing_rule_json=JSON_SET(m.billing_rule_json,'$.skus',
  JSON_MERGE(JSON_EXTRACT(m.billing_rule_json,'$.skus'),missing.additions)),
  m.billing_version=COALESCE(m.billing_version,0)+1, m.update_time=NOW(), m.update_by='system';

UPDATE aid_ai_model_protocol_binding b JOIN (
  SELECT existing_rule.id, CAST(CONCAT('[',GROUP_CONCAT(new_sku.sku ORDER BY new_sku.sku_code SEPARATOR ','),']') AS JSON) additions
  FROM aid_ai_model_protocol_binding existing_rule
  JOIN aid_ai_model m ON m.id=existing_rule.model_id AND m.del_flag='0'
  JOIN aid_ai_provider p ON p.id=m.provider_id AND p.provider_code='openai' AND p.del_flag='0'
  JOIN tmp_openai_background_sku new_sku ON BINARY new_sku.model_code=BINARY m.model_code
  WHERE existing_rule.protocol='openai-responses' AND JSON_VALID(existing_rule.definition_json)
    AND JSON_TYPE(JSON_EXTRACT(existing_rule.definition_json,'$.billingRule.skus'))='ARRAY'
    AND COALESCE(JSON_CONTAINS(JSON_EXTRACT(existing_rule.definition_json,'$.billingRule.skus[*].skuCode'),JSON_QUOTE(new_sku.sku_code)),0)=0
  GROUP BY existing_rule.id
) missing ON missing.id=b.id
SET b.definition_json=JSON_SET(b.definition_json,'$.billingRule.skus',
  JSON_MERGE(JSON_EXTRACT(b.definition_json,'$.billingRule.skus'),missing.additions)),
  b.update_time=NOW(), b.update_by='system';
SET SESSION group_concat_max_len=@aid_background_chunk_limit;
DROP TEMPORARY TABLE tmp_openai_background_sku;

-- 画布文本节点通过 canvas.text.generate 查询。仅缺失时初始化，兼容原来文本目录的型号范围。
DROP TEMPORARY TABLE IF EXISTS tmp_aid_canvas_text_model;
CREATE TEMPORARY TABLE tmp_aid_canvas_text_model (
  model_id BIGINT NOT NULL PRIMARY KEY, model_priority INT NOT NULL, capability_code VARCHAR(96) NULL
);
INSERT INTO tmp_aid_canvas_text_model (model_id,model_priority,capability_code)
SELECT m.id,COALESCE(m.priority,0),COALESCE((
    SELECT c.capability_code FROM aid_ai_model_capability c
    WHERE c.model_id=m.id AND c.generate_mode IN ('text','text_to_text')
      AND JSON_VALID(c.definition_json)
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(c.definition_json,'$.enabled')),'true') IN ('true','1')
    ORDER BY (c.capability_code='text') DESC,
      (JSON_UNQUOTE(JSON_EXTRACT(c.definition_json,'$.defaultCapability')) IN ('true','1')) DESC,
      c.sort_order,c.id LIMIT 1
  ), IF(NOT EXISTS (SELECT 1 FROM aid_ai_model_capability any_cap WHERE any_cap.model_id=m.id),'text',NULL))
FROM aid_ai_model m JOIN aid_ai_provider p ON p.id=m.provider_id AND p.del_flag='0'
WHERE m.model_type='text' AND m.del_flag='0';

SET @aid_canvas_text_concat := @@SESSION.group_concat_max_len;
SET SESSION group_concat_max_len=32768;
INSERT INTO aid_ai_model_func_config
  (func_name,func_code,model_type,generate_mode,model_ids,status,create_by,create_time,del_flag)
SELECT '画布文本生成','canvas.text.generate','text','text',
  CAST(CONCAT('[',GROUP_CONCAT(eligible.model_id ORDER BY eligible.model_priority DESC,eligible.model_id),']') AS JSON),
  '0','system',NOW(),'0'
FROM tmp_aid_canvas_text_model eligible
WHERE eligible.capability_code IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model_func_config f WHERE f.func_code='canvas.text.generate')
HAVING COUNT(*)>0;
SET @aid_canvas_text_created := ROW_COUNT();
INSERT INTO aid_ai_business_model_binding
  (func_code,model_id,capability_code,default_capability,sort_order,create_time,create_by)
SELECT 'canvas.text.generate',eligible.model_id,eligible.capability_code,1,0,NOW(),'system'
FROM tmp_aid_canvas_text_model eligible
WHERE @aid_canvas_text_created=1 AND eligible.capability_code IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM aid_ai_business_model_binding b
    WHERE b.func_code='canvas.text.generate' AND b.model_id=eligible.model_id);
SET SESSION group_concat_max_len=@aid_canvas_text_concat;
DROP TEMPORARY TABLE tmp_aid_canvas_text_model;


-- GPT-6.1 / 6.2 Batch and regional processing. USD rates use the existing USD × 7 model catalog conversion.
-- https://developers.openai.com/api/docs/pricing
-- https://developers.openai.com/api/docs/guides/data-residency
DROP TEMPORARY TABLE IF EXISTS tmp_openai_extended_sku;
CREATE TEMPORARY TABLE tmp_openai_extended_sku (
    model_code VARCHAR(70) NOT NULL, sku_code VARCHAR(100) NOT NULL,
    tier VARCHAR(32) NOT NULL, sku JSON NOT NULL, PRIMARY KEY (model_code,sku_code)
);
INSERT INTO tmp_openai_extended_sku
SELECT r.code, r.sku_code, r.tier, JSON_OBJECT(
    'skuCode',r.sku_code,'skuName',CONCAT(r.tier,' / ',r.ttl,' / ',IF(r.lo=0,'短上下文','长上下文')),
    'priority',10,'enabled',TRUE,'match',JSON_OBJECT('openAiTier',r.tier,'openAiCacheTtl',r.ttl,
        'inputTokensMin',r.lo,'inputTokensMax',r.hi),
    'inputPricePerMillion',ROUND(r.input_rate,8),'cachedInputPricePerMillion',ROUND(r.input_rate*0.05,8),
    'cacheWritePricePerMillion',ROUND(r.input_rate*r.cache_factor,8),
    'outputPricePerMillion',ROUND(r.output_rate,8),'reasoningPricePerMillion',ROUND(r.output_rate,8))
FROM (
    SELECT m.code, CONCAT(t.tier,IF(z.regional=1,'_regional','')) tier, c.ttl,c.factor cache_factor,r.lo,r.hi,
        CONCAT(UPPER(REPLACE(REPLACE(m.code,'-','_'),'.','_')),'_',UPPER(t.tier),
            IF(z.regional=1,'_REGIONAL',''),'_',UPPER(c.ttl),'_',r.lo) sku_code,
        m.input_usd*7*t.factor*IF(z.regional=1,1.1,1)*r.input_factor input_rate,
        m.output_usd*7*t.factor*IF(z.regional=1,1.1,1)*r.output_factor output_rate
    FROM (
        SELECT 'gpt-6.2-astra' code,8 input_usd,40 output_usd,0 flex,1 ultra,1 discounted
        UNION ALL SELECT 'gpt-6.2-sol',2,10,0,1,1
        UNION ALL SELECT 'gpt-6.1-sol',2,10,1,1,0
        UNION ALL SELECT 'gpt-6.1-terra',1,5,1,0,1
    ) m
    CROSS JOIN (
        SELECT 'batch' tier,0.5 factor UNION ALL SELECT 'default',1 UNION ALL SELECT 'fast',2
        UNION ALL SELECT 'flex',0.5 UNION ALL SELECT 'ultrafast',6 UNION ALL SELECT 'ultrafast_promo',3
        UNION ALL SELECT 'background_2h',0.7 UNION ALL SELECT 'background_8h',0.6
    ) t
    CROSS JOIN (SELECT 0 regional UNION ALL SELECT 1) z
    CROSS JOIN (SELECT '30m' ttl,1.25 factor UNION ALL SELECT '12h',2.5) c
    CROSS JOIN (SELECT 0 lo,272000 hi,1 input_factor,1 output_factor UNION ALL SELECT 272001,922000,2,1.5) r
    WHERE (z.regional=1 OR t.tier='batch')
      AND (t.tier<>'flex' OR m.flex=1)
      AND (t.tier<>'ultrafast' OR m.ultra=1)
      AND (t.tier<>'ultrafast_promo' OR m.code LIKE 'gpt-6.2-%')
      AND (t.tier NOT LIKE 'background%' OR m.discounted=1)
) r;

SET @aid_openai_extended_previous_limit := @@SESSION.group_concat_max_len;
SET SESSION group_concat_max_len=65536;
START TRANSACTION;
UPDATE aid_ai_model m JOIN (
    SELECT existing.id,CAST(CONCAT('[',GROUP_CONCAT(s.sku ORDER BY s.sku_code SEPARATOR ','),']') AS JSON) additions
    FROM aid_ai_model existing
    JOIN aid_ai_provider p ON p.id=existing.provider_id AND p.provider_code='openai' AND p.del_flag='0'
    JOIN tmp_openai_extended_sku s ON BINARY s.model_code=BINARY existing.model_code
    WHERE existing.del_flag='0' AND existing.protocol='openai-responses' AND JSON_VALID(existing.billing_rule_json)
      AND JSON_TYPE(JSON_EXTRACT(existing.billing_rule_json,'$.skus'))='ARRAY'
      AND COALESCE(JSON_CONTAINS(JSON_EXTRACT(existing.billing_rule_json,'$.skus[*].skuCode'),JSON_QUOTE(s.sku_code)),0)=0
    GROUP BY existing.id
) missing ON missing.id=m.id
SET m.billing_rule_json=JSON_SET(m.billing_rule_json,'$.skus',
    JSON_MERGE(JSON_EXTRACT(m.billing_rule_json,'$.skus'),missing.additions)),
    m.billing_version=COALESCE(m.billing_version,0)+1,m.update_time=NOW(),m.update_by='system';

UPDATE aid_ai_model_protocol_binding b JOIN (
    SELECT existing.id,CAST(CONCAT('[',GROUP_CONCAT(s.sku ORDER BY s.sku_code SEPARATOR ','),']') AS JSON) additions
    FROM aid_ai_model_protocol_binding existing
    JOIN aid_ai_model m ON m.id=existing.model_id AND m.del_flag='0'
    JOIN aid_ai_provider p ON p.id=m.provider_id AND p.provider_code='openai' AND p.del_flag='0'
    JOIN tmp_openai_extended_sku s ON BINARY s.model_code=BINARY m.model_code
    WHERE existing.protocol='openai-responses' AND JSON_VALID(existing.definition_json)
      AND JSON_TYPE(JSON_EXTRACT(existing.definition_json,'$.billingRule.skus'))='ARRAY'
      AND COALESCE(JSON_CONTAINS(JSON_EXTRACT(existing.definition_json,'$.billingRule.skus[*].skuCode'),JSON_QUOTE(s.sku_code)),0)=0
    GROUP BY existing.id
) missing ON missing.id=b.id
SET b.definition_json=JSON_SET(b.definition_json,'$.billingRule.skus',
    JSON_MERGE(JSON_EXTRACT(b.definition_json,'$.billingRule.skus'),missing.additions)),
    b.update_time=NOW(),b.update_by='system';
COMMIT;
SET SESSION group_concat_max_len=@aid_openai_extended_previous_limit;
DROP TEMPORARY TABLE tmp_openai_extended_sku;

-- Restricted OpenAI legal and healthcare configurations. Keep disabled until provider-project access is confirmed.
-- https://developers.openai.com/api/docs/pricing#specialized-models
DROP TEMPORARY TABLE IF EXISTS tmp_openai_specialized;
CREATE TEMPORARY TABLE tmp_openai_specialized (
    model_code VARCHAR(70) PRIMARY KEY, base_code VARCHAR(70) NOT NULL, model_name VARCHAR(100) NOT NULL,
    input_usd DECIMAL(10,4) NOT NULL, output_usd DECIMAL(10,4) NOT NULL,
    fast_enabled TINYINT NOT NULL, cache_write TINYINT NOT NULL, billing JSON NULL
);
INSERT INTO tmp_openai_specialized VALUES
    ('gpt-6.2-astra-law','gpt-6.2-astra','GPT-6.2 Astra for Law',8,40,0,1,NULL),
    ('gpt-6.2-astra-healthcare','gpt-6.2-astra','GPT-6.2 Astra Healthcare',8,40,1,1,NULL),
    ('gpt-6.2-sol-healthcare','gpt-6.2-sol','GPT-6.2 Sol Healthcare',2,10,1,1,NULL),
    ('gpt-6.1-sol-healthcare','gpt-6.1-sol','GPT-6.1 Sol Healthcare',2,10,1,0,NULL);

DROP TEMPORARY TABLE IF EXISTS tmp_openai_specialized_rates;
CREATE TEMPORARY TABLE tmp_openai_specialized_rates (model_code VARCHAR(70) PRIMARY KEY, skus JSON NOT NULL);
SET @aid_openai_special_limit := @@SESSION.group_concat_max_len;
SET SESSION group_concat_max_len=16384;
INSERT INTO tmp_openai_specialized_rates
SELECT m.model_code,CAST(CONCAT('[',GROUP_CONCAT(JSON_OBJECT(
    'skuCode',CONCAT(UPPER(REPLACE(REPLACE(m.model_code,'-','_'),'.','_')),'_',UPPER(t.tier),'_',UPPER(c.ttl),'_',r.lo),
    'skuName',CONCAT(t.tier,' / ',c.ttl,' / ',IF(r.lo=0,'短上下文','长上下文')),
    'priority',10,'enabled',TRUE,'match',JSON_OBJECT('openAiTier',t.tier,'openAiCacheTtl',c.ttl,
        'inputTokensMin',r.lo,'inputTokensMax',r.hi),
    'inputPricePerMillion',ROUND(m.input_usd*7*t.factor*r.input_factor,8),
    'cachedInputPricePerMillion',ROUND(m.input_usd*0.05*7*t.factor*r.input_factor,8),
    'cacheWritePricePerMillion',IF(m.cache_write=1 AND t.tier='default',ROUND(m.input_usd*7*c.factor*r.input_factor,8),NULL),
    'outputPricePerMillion',ROUND(m.output_usd*7*t.factor*r.output_factor,8),
    'reasoningPricePerMillion',ROUND(m.output_usd*7*t.factor*r.output_factor,8)
) ORDER BY t.tier,c.ttl,r.lo SEPARATOR ','),']') AS JSON)
FROM tmp_openai_specialized m
CROSS JOIN (SELECT 'default' tier,1 factor UNION ALL SELECT 'fast',2) t
CROSS JOIN (SELECT '30m' ttl,1.25 factor UNION ALL SELECT '12h',2.5) c
CROSS JOIN (SELECT 0 lo,272000 hi,1 input_factor,1 output_factor UNION ALL SELECT 272001,922000,2,1.5) r
WHERE (t.tier='default' OR m.fast_enabled=1)
  AND (c.ttl='30m' OR (m.cache_write=1 AND t.tier='default'))
GROUP BY m.model_code;
SET SESSION group_concat_max_len=@aid_openai_special_limit;

UPDATE tmp_openai_specialized m JOIN tmp_openai_specialized_rates p USING(model_code)
SET m.billing=JSON_OBJECT('mode','SKU','meterType','TOKEN','chargeType','TEXT','preHold',TRUE,
    'matchStrategy','FIRST_HIT','params',JSON_ARRAY(),'skus',p.skus,
    'settleRule',JSON_OBJECT('settleMode','REFUND_ONLY','allowRefund',TRUE,'allowExtraCharge',FALSE,'requireProviderUsage',TRUE));

START TRANSACTION;
INSERT INTO aid_ai_model (provider_id,model_code,real_model_code,model_name,model_type,generate_mode,protocol,api_suffix,
    priority,status,del_flag,create_time,create_by,billing_mode,billing_rule_json,billing_version,billing_multiplier,
    supports_text_input,supports_system_prompt,supports_image_input,supports_multi_image_input,max_output_count,
    default_output_count,capability_json,capability_inited,official_price_url,is_free,config_version)
SELECT p.id,m.model_code,m.model_code,m.model_name,'text','text','openai-responses','/v1/responses',
    100,'1','0',NOW(),'system','SKU',m.billing,1,1,1,1,1,1,1,1,
    JSON_SET(base.capability_json,'$.accessRestricted',TRUE,'$.supportsFlex',FALSE,
        '$.supportsUltrafast',FALSE,'$.supportsBackgroundCompletionWindows',FALSE,
        '$.supportedServiceTiers',IF(m.fast_enabled=1,JSON_ARRAY('default','fast'),JSON_ARRAY('default')),
        '$.supportedCacheTtl',IF(m.cache_write=1,JSON_ARRAY('30m','12h'),JSON_ARRAY('30m')),
        '$.capabilitySourceUrls',JSON_ARRAY('https://developers.openai.com/api/docs/pricing#specialized-models',
            'https://developers.openai.com/api/reference/resources/responses/methods/create')),
    1,'https://developers.openai.com/api/docs/pricing#specialized-models',0,1
FROM tmp_openai_specialized m
JOIN aid_ai_provider p ON p.provider_code='openai' AND p.del_flag='0'
JOIN aid_ai_model base ON base.provider_id=p.id AND BINARY base.model_code=BINARY m.base_code AND base.del_flag='0'
WHERE JSON_VALID(base.capability_json)
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model existing WHERE BINARY existing.model_code=BINARY m.model_code);

INSERT INTO aid_ai_model_capability
    (model_id,capability_code,generate_mode,definition_json,sort_order,create_time,create_by)
SELECT a.id,'text','text',JSON_OBJECT('code','text','label','文本生成','generateMode','text',
    'enabled',TRUE,'defaultCapability',TRUE,'evidenceStatus','OFFICIAL','parameters',JSON_ARRAY(),
    'presentation',JSON_OBJECT('supportsTextInput',TRUE,'supportsImageInput',TRUE,'supportsMultiImageInput',TRUE,
        'supportsSystemPrompt',TRUE,'maxOutputCount',1,'defaultOutputCount',1)),0,NOW(),'system'
FROM tmp_openai_specialized m
JOIN aid_ai_model a ON BINARY a.model_code=BINARY m.model_code AND a.del_flag='0'
JOIN aid_ai_provider p ON p.id=a.provider_id AND p.provider_code='openai' AND p.del_flag='0'
WHERE NOT EXISTS (SELECT 1 FROM aid_ai_model_capability c WHERE c.model_id=a.id AND c.capability_code='text');

INSERT INTO aid_ai_model_protocol_binding
    (model_id,capability_code,binding_code,protocol,definition_json,sort_order,create_time,create_by)
SELECT a.id,'text','openai_responses','openai-responses',
    JSON_OBJECT('code','openai_responses','protocol','openai-responses','apiSuffix','/v1/responses','upstreamModel',a.real_model_code,
        'enabled',TRUE,'defaultBinding',TRUE,'costCredits',0,'billingMode','SKU','billingRule',CAST(a.billing_rule_json AS JSON),
        'capability',CAST(a.capability_json AS JSON),'presentation',JSON_OBJECT('supportsTextInput',TRUE,'supportsImageInput',TRUE,
            'supportsMultiImageInput',TRUE,'supportsSystemPrompt',TRUE,'maxOutputCount',1,'defaultOutputCount',1),
        'fixedParameters',JSON_OBJECT(),'parameterMapping',JSON_OBJECT()),0,NOW(),'system'
FROM tmp_openai_specialized m
JOIN aid_ai_model a ON BINARY a.model_code=BINARY m.model_code AND a.del_flag='0'
JOIN aid_ai_provider p ON p.id=a.provider_id AND p.provider_code='openai' AND p.del_flag='0'
WHERE NOT EXISTS (SELECT 1 FROM aid_ai_model_protocol_binding b
    WHERE b.model_id=a.id AND b.capability_code='text' AND b.protocol='openai-responses');
UPDATE aid_ai_model_protocol_binding b
JOIN aid_ai_model a ON a.id=b.model_id AND a.del_flag='0'
JOIN aid_ai_provider p ON p.id=a.provider_id AND p.provider_code='openai' AND p.del_flag='0'
JOIN tmp_openai_specialized m ON BINARY m.model_code=BINARY a.model_code
SET b.definition_json=JSON_SET(b.definition_json,
    '$.billingRule',CAST(JSON_UNQUOTE(JSON_EXTRACT(b.definition_json,'$.billingRule')) AS JSON),
    '$.capability',CAST(JSON_UNQUOTE(JSON_EXTRACT(b.definition_json,'$.capability')) AS JSON)),
    b.update_time=NOW(),b.update_by='system'
WHERE b.protocol='openai-responses' AND JSON_VALID(b.definition_json)
  AND JSON_VALID(JSON_UNQUOTE(JSON_EXTRACT(b.definition_json,'$.billingRule')))
  AND JSON_VALID(JSON_UNQUOTE(JSON_EXTRACT(b.definition_json,'$.capability')))
  AND (JSON_TYPE(JSON_EXTRACT(b.definition_json,'$.billingRule'))='STRING'
    OR JSON_TYPE(JSON_EXTRACT(b.definition_json,'$.capability'))='STRING');
COMMIT;
DROP TEMPORARY TABLE tmp_openai_specialized_rates;
DROP TEMPORARY TABLE tmp_openai_specialized;

-- OpenAI hosted web search, $10 per 1,000 search actions at the catalog USD × 7 conversion.
START TRANSACTION;
UPDATE aid_ai_model m JOIN aid_ai_provider p ON p.id=m.provider_id
SET m.billing_rule_json=JSON_SET(m.billing_rule_json,'$.openAiWebSearchPricePerCall',0.07),
    m.billing_version=COALESCE(m.billing_version,0)+1,m.update_time=NOW(),m.update_by='system'
WHERE p.provider_code='openai' AND p.del_flag='0' AND m.del_flag='0' AND m.protocol='openai-responses'
  AND m.model_code IN ('gpt-6.2-astra','gpt-6.2-sol','gpt-6.1-sol','gpt-6.1-terra')
  AND JSON_VALID(m.billing_rule_json)
  AND JSON_EXTRACT(m.billing_rule_json,'$.openAiWebSearchPricePerCall') IS NULL;
UPDATE aid_ai_model_protocol_binding b
JOIN aid_ai_model m ON m.id=b.model_id
JOIN aid_ai_provider p ON p.id=m.provider_id
SET b.definition_json=JSON_SET(b.definition_json,'$.billingRule.openAiWebSearchPricePerCall',0.07),
    b.update_time=NOW(),b.update_by='system'
WHERE p.provider_code='openai' AND p.del_flag='0' AND m.del_flag='0' AND b.protocol='openai-responses'
  AND m.model_code IN ('gpt-6.2-astra','gpt-6.2-sol','gpt-6.1-sol','gpt-6.1-terra')
  AND JSON_VALID(b.definition_json)
  AND JSON_TYPE(JSON_EXTRACT(b.definition_json,'$.billingRule'))='OBJECT'
  AND JSON_EXTRACT(b.definition_json,'$.billingRule.openAiWebSearchPricePerCall') IS NULL;
COMMIT;

-- Clear dangling model-pool references in both the legacy list and typed bindings.
-- Only live pools are rewritten. Valid disabled models and original member order are preserved.
SET @aid_pool_concat := @@session.group_concat_max_len;
SET SESSION group_concat_max_len = 1048576;
SET @aid_pool_max := (SELECT COALESCE(MAX(JSON_LENGTH(model_ids)),0)
  FROM aid_ai_model_func_config WHERE del_flag='0' AND JSON_TYPE(model_ids)='ARRAY');

DROP TEMPORARY TABLE IF EXISTS tmp_aid_pool_position;
CREATE TEMPORARY TABLE tmp_aid_pool_position (pos INT PRIMARY KEY) ENGINE=InnoDB;
INSERT INTO tmp_aid_pool_position (pos)
SELECT units.n + tens.n*10 + hundreds.n*100 + thousands.n*1000 AS pos
FROM (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) units
CROSS JOIN (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
            UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) tens
CROSS JOIN (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
            UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) hundreds
CROSS JOIN (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
            UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) thousands
WHERE units.n + tens.n*10 + hundreds.n*100 + thousands.n*1000 < LEAST(@aid_pool_max,10000);

DROP TEMPORARY TABLE IF EXISTS tmp_aid_pool_cleaned;
CREATE TEMPORARY TABLE tmp_aid_pool_cleaned (
  pool_id BIGINT PRIMARY KEY, previous_ids JSON NOT NULL, next_ids JSON NOT NULL
) ENGINE=InnoDB;
INSERT INTO tmp_aid_pool_cleaned (pool_id,previous_ids,next_ids)
SELECT f.id, ANY_VALUE(f.model_ids),
       CONCAT('[',COALESCE(GROUP_CONCAT(m.id ORDER BY n.pos SEPARATOR ','),''),']')
FROM aid_ai_model_func_config f
JOIN tmp_aid_pool_position n ON n.pos < JSON_LENGTH(f.model_ids)
LEFT JOIN aid_ai_model m ON m.id=CASE
    WHEN JSON_UNQUOTE(JSON_EXTRACT(f.model_ids,CONCAT('$[',n.pos,']'))) REGEXP '^[0-9]{1,19}$'
    THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(f.model_ids,CONCAT('$[',n.pos,']'))) AS UNSIGNED)
    ELSE NULL END AND m.del_flag='0' AND BINARY m.model_type=BINARY f.model_type
WHERE f.del_flag='0' AND JSON_TYPE(f.model_ids)='ARRAY' AND JSON_LENGTH(f.model_ids)<=10000
GROUP BY f.id
HAVING COUNT(*) > COUNT(m.id);

START TRANSACTION;
UPDATE aid_ai_model_func_config f JOIN tmp_aid_pool_cleaned c ON c.pool_id=f.id
SET f.model_ids=c.next_ids
WHERE f.del_flag='0' AND f.model_ids=c.previous_ids;

DELETE b FROM aid_ai_business_model_binding b
LEFT JOIN aid_ai_model m ON m.id=b.model_id AND m.del_flag='0'
LEFT JOIN aid_ai_model_func_config f ON BINARY f.func_code=BINARY b.func_code AND f.del_flag='0'
WHERE m.id IS NULL OR f.id IS NULL OR NOT (BINARY m.model_type <=> BINARY f.model_type);
COMMIT;

DROP TEMPORARY TABLE tmp_aid_pool_cleaned;
DROP TEMPORARY TABLE tmp_aid_pool_position;
SET SESSION group_concat_max_len = CAST(@aid_pool_concat AS UNSIGNED);

-- 将已保存的 Relay 密钥绑定到原地址，保留正在运行的任务使用的连接。
SET @aid_relay_origin_ddl := IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema=DATABASE() AND table_name='aid_ai_relay_credential' AND column_name='base_url'),
    'SELECT 1',
    'ALTER TABLE aid_ai_relay_credential ADD COLUMN base_url VARCHAR(255) NOT NULL DEFAULT ''https://api.aidstudio.com.cn'''
);
PREPARE aid_relay_origin_stmt FROM @aid_relay_origin_ddl;
EXECUTE aid_relay_origin_stmt;
DEALLOCATE PREPARE aid_relay_origin_stmt;

UPDATE aid_ai_model m
JOIN aid_ai_provider p ON p.id=m.provider_id AND p.provider_code='visual_aid_official' AND p.del_flag='0'
SET m.model_name='AID视频高清'
WHERE m.model_code='visual-aid-official-auto-hd' AND m.real_model_code='auto-hd'
  AND m.del_flag='0' AND BINARY m.model_name<>BINARY 'AID视频高清';

-- 供应商余额通知需要在请求通道前登记唯一的事件轮次及收件人。
SET @aid_balance_ddl := IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema=DATABASE() AND table_name='aid_provider_balance_incident' AND column_name='notification_round'),
    'SELECT 1',
    'ALTER TABLE aid_provider_balance_incident ADD COLUMN notification_round BIGINT NOT NULL DEFAULT 1 COMMENT ''通知轮次'''
);
PREPARE aid_balance_stmt FROM @aid_balance_ddl;
EXECUTE aid_balance_stmt;
DEALLOCATE PREPARE aid_balance_stmt;

SET @aid_balance_ddl := IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema=DATABASE() AND table_name='aid_provider_balance_delivery' AND column_name='dedup_key'),
    'SELECT 1',
    'ALTER TABLE aid_provider_balance_delivery ADD COLUMN dedup_key VARCHAR(96) NULL COMMENT ''轮次与收件人去重键'''
);
PREPARE aid_balance_stmt FROM @aid_balance_ddl;
EXECUTE aid_balance_stmt;
DEALLOCATE PREPARE aid_balance_stmt;

SET @aid_balance_ddl := IF(
    EXISTS (SELECT 1 FROM information_schema.statistics
            WHERE table_schema=DATABASE() AND table_name='aid_provider_balance_delivery' AND index_name='uk_provider_balance_delivery_dedup'),
    'SELECT 1',
    'ALTER TABLE aid_provider_balance_delivery ADD UNIQUE KEY uk_provider_balance_delivery_dedup (dedup_key)'
);
PREPARE aid_balance_stmt FROM @aid_balance_ddl;
EXECUTE aid_balance_stmt;
DEALLOCATE PREPARE aid_balance_stmt;

-- Align existing DeepSeek Flash bindings after the canonical model identity migration.
START TRANSACTION;

SET @aid_native_flash_id := (
    SELECT m.id FROM aid_ai_model m
    JOIN aid_ai_provider p ON p.id=m.provider_id
    WHERE p.provider_code='deepseek' AND p.del_flag='0' AND m.del_flag='0'
      AND m.model_code='deepseek-flash' AND m.real_model_code='deepseek-flash'
    LIMIT 1
);

UPDATE aid_ai_model m
SET m.config_version=COALESCE(m.config_version,0)+1, m.update_by='system', m.update_time=NOW()
WHERE m.id=@aid_native_flash_id AND EXISTS (
    SELECT 1 FROM aid_ai_model_protocol_binding b
    WHERE b.model_id=m.id AND b.protocol IN ('deepseek:chat-completions','deepseek:fim')
      AND JSON_VALID(b.definition_json)
      AND (JSON_UNQUOTE(JSON_EXTRACT(b.definition_json,'$.upstreamModel'))='deepseek-v4.1-flash'
           OR (b.protocol='deepseek:fim' AND JSON_UNQUOTE(JSON_EXTRACT(b.definition_json,'$.apiSuffix'))='/v1/beta/completions'))
);

UPDATE aid_ai_model_protocol_binding
SET definition_json=JSON_SET(definition_json,'$.upstreamModel','deepseek-flash'), update_by='system', update_time=NOW()
WHERE model_id=@aid_native_flash_id AND protocol IN ('deepseek:chat-completions','deepseek:fim')
  AND JSON_VALID(definition_json) AND JSON_UNQUOTE(JSON_EXTRACT(definition_json,'$.upstreamModel'))='deepseek-v4.1-flash';

UPDATE aid_ai_model_protocol_binding
SET definition_json=JSON_SET(definition_json,'$.apiSuffix','/beta/completions'), update_by='system', update_time=NOW()
WHERE model_id=@aid_native_flash_id AND protocol='deepseek:fim'
  AND JSON_VALID(definition_json) AND JSON_UNQUOTE(JSON_EXTRACT(definition_json,'$.apiSuffix'))='/v1/beta/completions';

COMMIT;

-- 供应商通知独立开关。已有供应商沿用原有通知设置。
SET @aid_balance_notify_ddl := IF(
    EXISTS (SELECT 1 FROM information_schema.columns
            WHERE table_schema=DATABASE() AND table_name='aid_provider_balance_config'
              AND column_name='notification_enabled'),
    'SELECT 1',
    'ALTER TABLE aid_provider_balance_config ADD COLUMN notification_enabled TINYINT(1) NOT NULL DEFAULT 1 COMMENT ''是否发送该供应商的余额通知'''
);
PREPARE aid_balance_notify_stmt FROM @aid_balance_notify_ddl;
EXECUTE aid_balance_notify_stmt;
DEALLOCATE PREPARE aid_balance_notify_stmt;

-- 余额来源由供应商能力决定。兼容原有按人民币 1:1 估算的基准，保留台账与历史告警。
SET @aid_balance_manual_amount := IF(
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
        AND table_name='aid_provider_balance_config' AND column_name='manual_balance_amount'),
    'SELECT 1',
    'ALTER TABLE aid_provider_balance_config ADD COLUMN manual_balance_amount DECIMAL(20,8) NULL COMMENT ''录入的此刻金额（CNY）'''
);
PREPARE aid_balance_manual_stmt FROM @aid_balance_manual_amount;
EXECUTE aid_balance_manual_stmt;
DEALLOCATE PREPARE aid_balance_manual_stmt;

SET @aid_balance_manual_at := IF(
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
        AND table_name='aid_provider_balance_config' AND column_name='manual_balance_at'),
    'SELECT 1',
    'ALTER TABLE aid_provider_balance_config ADD COLUMN manual_balance_at DATETIME NULL COMMENT ''此刻金额录入时间'''
);
PREPARE aid_balance_manual_stmt FROM @aid_balance_manual_at;
EXECUTE aid_balance_manual_stmt;
DEALLOCATE PREPARE aid_balance_manual_stmt;

UPDATE aid_provider_balance_config
SET manual_balance_amount=initial_amount, manual_balance_at=DATE_SUB(initial_time, INTERVAL 1 SECOND)
WHERE manual_balance_at IS NULL AND manual_balance_amount IS NULL AND simulated_enabled=1
    AND currency='CNY' AND cost_unit_multiplier=1 AND initial_amount IS NOT NULL AND initial_time IS NOT NULL;

SET @aid_balance_outage_ddl := IF(
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
        AND table_name='aid_provider_balance_config' AND column_name='official_failure_count'),
    'SELECT 1',
    'ALTER TABLE aid_provider_balance_config ADD COLUMN official_failure_count TINYINT(3) UNSIGNED NOT NULL DEFAULT 0 COMMENT ''官方余额连续查询失败次数'''
);
PREPARE aid_balance_outage_stmt FROM @aid_balance_outage_ddl;
EXECUTE aid_balance_outage_stmt;
DEALLOCATE PREPARE aid_balance_outage_stmt;

SET @aid_balance_outage_ddl := IF(
    EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
        AND table_name='aid_provider_balance_config' AND column_name='official_outage_id'),
    'SELECT 1',
    'ALTER TABLE aid_provider_balance_config ADD COLUMN official_outage_id VARCHAR(36) NULL COMMENT ''暂停的官方余额查询异常标识'''
);
PREPARE aid_balance_outage_stmt FROM @aid_balance_outage_ddl;
EXECUTE aid_balance_outage_stmt;
DEALLOCATE PREPARE aid_balance_outage_stmt;

-- Sand AI Magi-2 通过 Native v2 提交与查询，保留现有模型 ID、价格和仍适用的业务绑定。
SET NAMES utf8mb4;
START TRANSACTION;
INSERT INTO aid_ai_provider
  (provider_code,provider_name,logo_url,base_url,api_key,auth_header,auth_prefix,api_key_apply_url,
   official_doc_url,official_price_url,task_query_suffix,supports_callback,schedule_strategy_json,
   provider_category,integration_type,status,del_flag,create_by,create_time)
SELECT 'sand_ai','Sand AI','/brand-icons/sand-ai.png','https://api.sand.ai','','Authorization','Bearer ',
  'https://platform.sand.ai/docs/api-keys/','https://platform.sand.ai/docs/api-reference/','https://platform.sand.ai/docs/model-pricing/',
  '/v2/generations/%s',0,'{"dispatchMode":"POLL_ONLY","supportsCallback":false,"firstPollDelaySeconds":20,"baseIntervalSeconds":20,"maxIntervalSeconds":60,"backoffFactor":1.4,"maxRetryCount":90,"maxLifeSeconds":3600,"maxConcurrency":5,"providerConcurrency":5,"progressTimeoutSeconds":900}',
  'OFFICIAL','NATIVE','1','0','system',NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM aid_ai_provider WHERE provider_code='sand_ai');

SET @aid_sand_provider := (SELECT id FROM aid_ai_provider WHERE provider_code='sand_ai' AND del_flag='0');
UPDATE aid_ai_provider
SET task_query_suffix='/v2/generations/%s', official_doc_url='https://platform.sand.ai/docs/api-reference/'
WHERE id=@aid_sand_provider
  AND (task_query_suffix IS NULL OR task_query_suffix='' OR task_query_suffix='/compatible/ark/api/v3/contents/generations/tasks/%s');

INSERT INTO aid_ai_model
  (provider_id,model_code,real_model_code,model_name,model_type,generate_mode,protocol,api_suffix,logo_url,
   official_price_url,billing_mode,billing_rule_json,capability_json,capability_inited,supports_system_prompt,
   supports_image_input,supports_multi_image_input,supports_first_frame,supports_last_frame,
   supports_size_preset,supports_aspect_ratio,supports_duration,default_size_code,default_aspect_ratio,
   default_duration_seconds,status,del_flag,create_by,create_time)
SELECT @aid_sand_provider,'magi-2','magi-2','Magi-2','video','text_to_video','sand-native-video',
  '/v2/generations','/brand-icons/sand-ai.png','https://platform.sand.ai/docs/model-pricing/',
  'SKU','{"priceCurrency":"CNY","mode":"SKU","meterType":"PER_SECOND","chargeType":"VIDEO","preHold":true,"matchStrategy":"FIRST_HIT","params":[{"code":"resolution","name":"分辨率","type":"ENUM","options":["1080P"],"required":true},{"code":"duration","name":"成片时长","type":"NUMBER","unit":"秒","required":true}],"skus":[{"skuCode":"SAND_MAGI2_1080P","skuName":"1080p 成片","enabled":true,"priority":10,"meterType":"PER_SECOND","match":{"resolution":"1080P"},"price":0.56,"pricePerSecond":0.56,"remark":"Sand 官方 0.08 USD/s，AID 按 1 USD = 7 CNY 固定折算"},{"skuCode":"SAND_MAGI2_1080P_FALLBACK","skuName":"1080p 计费兜底","enabled":true,"priority":999,"meterType":"PER_SECOND","match":{},"price":0.56,"pricePerSecond":0.56,"remark":"仅用于合法 1080p 参数归一后的兜底"}]}','{"strictSceneRules":true,"requiresConfiguredBilling":true,"defaultOutputFormat":"mp4","supportsOutputFormatParameter":false,"supportsTextInput":true,"supportsDuration":true,"supportsSizePreset":true,"supportsAspectRatio":true,"supportsAudio":true,"defaultAudio":true,"supportsSeed":true,"supportsPromptEnhancement":true,"defaultSize":"1080P","defaultAspectRatio":"16:9","defaultDurationSeconds":4,"sizeOptions":["1080P"],"aspectRatioOptions":["21:9","16:9","4:3","1:1","3:4","9:16"],"durationOptions":[4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30],"maxPromptLength":15000,"maxOutputCount":1,"defaultOutputCount":1,"outputModalities":["VIDEO"]}',1,0,1,1,0,0,1,1,1,'1080P','16:9',4,'1','0','system',NOW()
FROM DUAL WHERE @aid_sand_provider IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model m WHERE m.provider_id=@aid_sand_provider
    AND m.real_model_code='magi-2' AND m.del_flag='0');
SET @aid_sand_new_model:=ROW_COUNT();

SET @aid_sand_model := (SELECT id FROM aid_ai_model
 WHERE provider_id=@aid_sand_provider AND real_model_code='magi-2' AND del_flag='0'
 ORDER BY (BINARY model_code=BINARY 'magi-2') DESC,id LIMIT 1);
UPDATE aid_ai_model
SET protocol='sand-native-video',api_suffix='/v2/generations',supports_first_frame=0,supports_last_frame=0,
    capability_json=JSON_SET(JSON_REMOVE(IF(JSON_VALID(capability_json),capability_json,JSON_OBJECT()),'$.strictArkCompatibility'),
      '$.supportsFirstFrame',CAST('false' AS JSON),'$.supportsLastFrame',CAST('false' AS JSON)),
    config_version=COALESCE(config_version,0)+1
WHERE id=@aid_sand_model AND (NOT (protocol <=> 'sand-native-video') OR NOT (api_suffix <=> '/v2/generations'));

INSERT INTO aid_ai_model_capability
  (model_id,capability_code,generate_mode,definition_json,sort_order,create_by,create_time)
SELECT @aid_sand_model,s.code,s.mode,s.definition,s.sort_order,'system',NOW()
FROM (
  SELECT 'text_to_video' AS code, 'text_to_video' AS mode, '{"code":"text_to_video","generateMode":"text_to_video","label":"文生视频","enabled":true,"defaultCapability":true,"evidenceStatus":"VERIFIED_OFFICIAL","sourceUrls":["https://platform.sand.ai/docs/api-reference/"],"parameters":[{"name":"prompt","label":"提示词","type":"string","widget":"textarea","required":true},{"name":"durationSeconds","label":"成片时长","type":"integer","unit":"秒","minimum":4,"maximum":30,"choices":[4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30],"defaultValue":4},{"name":"aspectRatio","label":"画幅比例","type":"string","choices":["21:9","16:9","4:3","1:1","3:4","9:16"],"defaultValue":"16:9"},{"name":"options","label":"生成参数","type":"object","properties":[{"name":"resolution","label":"分辨率","type":"string","choices":["1080P"],"defaultValue":"1080P"},{"name":"generate_audio","label":"音画同出","type":"boolean","defaultValue":true},{"name":"enhancePrompt","label":"提示词增强","type":"boolean"},{"name":"seed","label":"随机种子","type":"integer","minimum":-1,"maximum":4294967295}]}],"presentation":{"supportsTextInput":true,"supportsSystemPrompt":false,"supportsImageInput":false,"supportsMultiImageInput":false,"supportsFirstFrame":false,"supportsLastFrame":false,"supportsSizePreset":true,"supportsAspectRatio":true,"supportsDuration":true,"defaultSizeCode":"1080P","defaultAspectRatio":"16:9","defaultDurationSeconds":4,"maxOutputCount":1,"defaultOutputCount":1},"rules":[]}' AS definition, 0 AS sort_order
  UNION ALL
  SELECT 'reference_to_video' AS code, 'reference_to_video' AS mode, '{"code":"reference_to_video","generateMode":"reference_to_video","label":"多模态参考视频","enabled":true,"defaultCapability":false,"evidenceStatus":"VERIFIED_OFFICIAL","sourceUrls":["https://platform.sand.ai/docs/api-reference/"],"parameters":[{"name":"prompt","label":"提示词","type":"string","widget":"textarea","required":true},{"name":"durationSeconds","label":"成片时长","type":"integer","unit":"秒","minimum":4,"maximum":30,"choices":[4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30],"defaultValue":4},{"name":"aspectRatio","label":"画幅比例","type":"string","choices":["21:9","16:9","4:3","1:1","3:4","9:16"],"defaultValue":"16:9"},{"name":"options","label":"生成参数","type":"object","properties":[{"name":"resolution","label":"分辨率","type":"string","choices":["1080P"],"defaultValue":"1080P"},{"name":"generate_audio","label":"音画同出","type":"boolean","defaultValue":true},{"name":"enhancePrompt","label":"提示词增强","type":"boolean"},{"name":"seed","label":"随机种子","type":"integer","minimum":-1,"maximum":4294967295}]}],"presentation":{"supportsTextInput":true,"supportsSystemPrompt":false,"supportsImageInput":true,"supportsMultiImageInput":true,"supportsFirstFrame":false,"supportsLastFrame":false,"supportsSizePreset":true,"supportsAspectRatio":true,"supportsDuration":true,"defaultSizeCode":"1080P","defaultAspectRatio":"16:9","defaultDurationSeconds":4,"maxOutputCount":1,"defaultOutputCount":1},"rules":[]}' AS definition, 30 AS sort_order
  UNION ALL
  SELECT 'video_edit' AS code, 'video_to_video' AS mode, '{"code":"video_edit","generateMode":"video_to_video","label":"参考视频编辑","enabled":true,"defaultCapability":false,"evidenceStatus":"VERIFIED_OFFICIAL","sourceUrls":["https://platform.sand.ai/docs/api-reference/","https://sand.ai/blog/magi-2"],"parameters":[{"name":"prompt","label":"提示词","type":"string","widget":"textarea","required":true},{"name":"durationSeconds","label":"成片时长","type":"integer","unit":"秒","minimum":4,"maximum":30,"choices":[4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30],"defaultValue":4},{"name":"aspectRatio","label":"画幅比例","type":"string","choices":["21:9","16:9","4:3","1:1","3:4","9:16"],"defaultValue":"16:9"},{"name":"options","label":"生成参数","type":"object","properties":[{"name":"resolution","label":"分辨率","type":"string","choices":["1080P"],"defaultValue":"1080P"},{"name":"generate_audio","label":"音画同出","type":"boolean","defaultValue":true},{"name":"enhancePrompt","label":"提示词增强","type":"boolean"},{"name":"seed","label":"随机种子","type":"integer","minimum":-1,"maximum":4294967295}]}],"presentation":{"supportsTextInput":true,"supportsSystemPrompt":false,"supportsImageInput":true,"supportsMultiImageInput":true,"supportsFirstFrame":false,"supportsLastFrame":false,"supportsSizePreset":true,"supportsAspectRatio":true,"supportsDuration":true,"defaultSizeCode":"1080P","defaultAspectRatio":"16:9","defaultDurationSeconds":4,"maxOutputCount":1,"defaultOutputCount":1},"rules":[]}' AS definition, 40 AS sort_order
) s WHERE @aid_sand_model IS NOT NULL
ON DUPLICATE KEY UPDATE generate_mode=VALUES(generate_mode),definition_json=VALUES(definition_json);

INSERT INTO aid_ai_model_protocol_binding
  (model_id,capability_code,binding_code,protocol,definition_json,sort_order,create_by,create_time)
SELECT @aid_sand_model,s.code,'sand_native_v2','sand-native-video',s.definition,s.sort_order,'system',NOW()
FROM (
  SELECT 'text_to_video' AS code, '{"code":"sand_native_v2","protocol":"sand-native-video","upstreamModel":"magi-2","apiSuffix":"/v2/generations","taskQuerySuffix":"/v2/generations/%s","enabled":true,"defaultBinding":true,"parameterMapping":{},"fixedParameters":{},"capability":{"strictSceneRules":true,"requiresConfiguredBilling":true,"defaultOutputFormat":"mp4","supportsOutputFormatParameter":false,"supportsTextInput":true,"supportsDuration":true,"supportsSizePreset":true,"supportsAspectRatio":true,"supportsAudio":true,"defaultAudio":true,"supportsSeed":true,"supportsPromptEnhancement":true,"defaultSize":"1080P","defaultAspectRatio":"16:9","defaultDurationSeconds":4,"sizeOptions":["1080P"],"aspectRatioOptions":["21:9","16:9","4:3","1:1","3:4","9:16"],"durationOptions":[4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30],"maxPromptLength":15000,"maxOutputCount":1,"defaultOutputCount":1,"outputModalities":["VIDEO"],"videoScenario":"text","inputModalities":["TEXT"],"supportsSystemPrompt":false,"supportsImageInput":false,"supportsMultiImageInput":false,"supportsFirstFrame":false,"supportsLastFrame":false,"defaultSizeCode":"1080P","supportsReferenceAudio":false,"supportsVideoInput":false,"referenceAudioRequiresVisualInput":false,"maxReferenceImages":0,"maxReferenceVideos":0,"maxReferenceAudios":0,"maxReferenceMaterials":0,"allowedScenes":["textToVideo"],"sceneRules":{"textToVideo":{"allowedInputs":["text"],"requiredInputs":["text"]}}},"presentation":{"supportsTextInput":true,"supportsSystemPrompt":false,"supportsImageInput":false,"supportsMultiImageInput":false,"supportsFirstFrame":false,"supportsLastFrame":false,"supportsSizePreset":true,"supportsAspectRatio":true,"supportsDuration":true,"defaultSizeCode":"1080P","defaultAspectRatio":"16:9","defaultDurationSeconds":4,"maxOutputCount":1,"defaultOutputCount":1}}' AS definition, 0 AS sort_order
  UNION ALL
  SELECT 'reference_to_video' AS code, '{"code":"sand_native_v2","protocol":"sand-native-video","upstreamModel":"magi-2","apiSuffix":"/v2/generations","taskQuerySuffix":"/v2/generations/%s","enabled":true,"defaultBinding":true,"parameterMapping":{},"fixedParameters":{},"capability":{"strictSceneRules":true,"requiresConfiguredBilling":true,"defaultOutputFormat":"mp4","supportsOutputFormatParameter":false,"supportsTextInput":true,"supportsDuration":true,"supportsSizePreset":true,"supportsAspectRatio":true,"supportsAudio":true,"defaultAudio":true,"supportsSeed":true,"supportsPromptEnhancement":true,"defaultSize":"1080P","defaultAspectRatio":"16:9","defaultDurationSeconds":4,"sizeOptions":["1080P"],"aspectRatioOptions":["21:9","16:9","4:3","1:1","3:4","9:16"],"durationOptions":[4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30],"maxPromptLength":15000,"maxOutputCount":1,"defaultOutputCount":1,"outputModalities":["VIDEO"],"videoScenario":"reference","inputModalities":["TEXT","IMAGE","VIDEO","AUDIO"],"supportsSystemPrompt":false,"supportsImageInput":true,"supportsMultiImageInput":true,"supportsFirstFrame":false,"supportsLastFrame":false,"defaultSizeCode":"1080P","supportsReferenceAudio":true,"supportsVideoInput":true,"referenceAudioRequiresVisualInput":false,"maxReferenceImages":10,"maxReferenceVideos":5,"maxReferenceAudios":5,"maxReferenceMaterials":20,"allowedScenes":["referenceToVideo"],"sceneRules":{"referenceToVideo":{"allowedInputs":["text","image","video","audio"],"requiredAnyOf":["image","video","audio"],"requiredInputs":["text"]}},"referenceImageFormats":["jpg","jpeg","png","webp","bmp","tiff","gif","heic","heif"],"referenceImageMaxFileSizeMb":30,"referenceImageMinDimensionPixels":16,"referenceImageMaxDimensionPixels":10000,"referenceImageMaxPixels":16000000,"referenceImageMinAspectRatio":0.01,"referenceImageMaxAspectRatio":100,"referenceVideoFormats":["mp4","mov"],"referenceVideoMaxFileSizeMb":200,"referenceVideoMinDurationSeconds":2,"referenceVideoMaxDurationSeconds":30,"referenceVideoMaxTotalDurationSeconds":30,"referenceAudioFormats":["wav","mp3"],"referenceAudioMaxFileSizeMb":15,"referenceAudioMinDurationSeconds":2,"referenceAudioMaxDurationSeconds":30,"referenceAudioMaxTotalDurationSeconds":30},"presentation":{"supportsTextInput":true,"supportsSystemPrompt":false,"supportsImageInput":true,"supportsMultiImageInput":true,"supportsFirstFrame":false,"supportsLastFrame":false,"supportsSizePreset":true,"supportsAspectRatio":true,"supportsDuration":true,"defaultSizeCode":"1080P","defaultAspectRatio":"16:9","defaultDurationSeconds":4,"maxOutputCount":1,"defaultOutputCount":1}}' AS definition, 30 AS sort_order
  UNION ALL
  SELECT 'video_edit' AS code, '{"code":"sand_native_v2","protocol":"sand-native-video","upstreamModel":"magi-2","apiSuffix":"/v2/generations","taskQuerySuffix":"/v2/generations/%s","enabled":true,"defaultBinding":true,"parameterMapping":{},"fixedParameters":{},"capability":{"strictSceneRules":true,"requiresConfiguredBilling":true,"defaultOutputFormat":"mp4","supportsOutputFormatParameter":false,"supportsTextInput":true,"supportsDuration":true,"supportsSizePreset":true,"supportsAspectRatio":true,"supportsAudio":true,"defaultAudio":true,"supportsSeed":true,"supportsPromptEnhancement":true,"defaultSize":"1080P","defaultAspectRatio":"16:9","defaultDurationSeconds":4,"sizeOptions":["1080P"],"aspectRatioOptions":["21:9","16:9","4:3","1:1","3:4","9:16"],"durationOptions":[4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30],"maxPromptLength":15000,"maxOutputCount":1,"defaultOutputCount":1,"outputModalities":["VIDEO"],"videoScenario":"edit","inputModalities":["TEXT","IMAGE","VIDEO","AUDIO"],"supportsSystemPrompt":false,"supportsImageInput":true,"supportsMultiImageInput":true,"supportsFirstFrame":false,"supportsLastFrame":false,"defaultSizeCode":"1080P","supportsReferenceAudio":true,"supportsVideoInput":true,"referenceAudioRequiresVisualInput":false,"maxReferenceImages":10,"maxReferenceVideos":5,"maxReferenceAudios":5,"maxReferenceMaterials":20,"allowedScenes":["videoToVideo"],"sceneRules":{"videoToVideo":{"allowedInputs":["text","image","video","audio"],"requiredInputs":["video","text"]}},"referenceImageFormats":["jpg","jpeg","png","webp","bmp","tiff","gif","heic","heif"],"referenceImageMaxFileSizeMb":30,"referenceImageMinDimensionPixels":16,"referenceImageMaxDimensionPixels":10000,"referenceImageMaxPixels":16000000,"referenceImageMinAspectRatio":0.01,"referenceImageMaxAspectRatio":100,"referenceVideoFormats":["mp4","mov"],"referenceVideoMaxFileSizeMb":200,"referenceVideoMinDurationSeconds":2,"referenceVideoMaxDurationSeconds":30,"referenceVideoMaxTotalDurationSeconds":30,"referenceAudioFormats":["wav","mp3"],"referenceAudioMaxFileSizeMb":15,"referenceAudioMinDurationSeconds":2,"referenceAudioMaxDurationSeconds":30,"referenceAudioMaxTotalDurationSeconds":30},"presentation":{"supportsTextInput":true,"supportsSystemPrompt":false,"supportsImageInput":true,"supportsMultiImageInput":true,"supportsFirstFrame":false,"supportsLastFrame":false,"supportsSizePreset":true,"supportsAspectRatio":true,"supportsDuration":true,"defaultSizeCode":"1080P","defaultAspectRatio":"16:9","defaultDurationSeconds":4,"maxOutputCount":1,"defaultOutputCount":1}}' AS definition, 40 AS sort_order
) s WHERE @aid_sand_model IS NOT NULL
ON DUPLICATE KEY UPDATE protocol=VALUES(protocol),definition_json=VALUES(definition_json);

UPDATE aid_ai_model_alias SET binding_code='sand_native_v2'
WHERE model_id=@aid_sand_model AND binding_code='sand_ark'
  AND (capability_code IS NULL OR capability_code IN ('text_to_video','reference_to_video','video_edit'));

DELETE FROM aid_ai_model_protocol_binding WHERE model_id=@aid_sand_model
  AND binding_code='sand_ark' AND protocol='seedance-video';

DELETE FROM aid_ai_business_model_binding
WHERE model_id=@aid_sand_model AND capability_code IN ('image_to_video','start_end_to_video');
DELETE FROM aid_ai_model_capability
WHERE model_id=@aid_sand_model AND capability_code IN ('image_to_video','start_end_to_video');

-- 新装种子保留可用业务入口，已设置的能力和顺序继续沿用现有绑定。
INSERT INTO aid_ai_business_model_binding
  (func_code,model_id,capability_code,default_capability,sort_order,create_by,create_time)
SELECT f.func_code,@aid_sand_model,s.capability_code,
  s.is_default AND NOT EXISTS (SELECT 1 FROM aid_ai_business_model_binding b WHERE BINARY b.func_code=BINARY f.func_code
    AND b.model_id=@aid_sand_model AND b.default_capability=1),s.sort_order,'system',NOW()
FROM (
  SELECT 'main_storyboard_video' AS func_code,'text_to_video' AS capability_code,0 AS is_default,0 AS sort_order
  UNION ALL SELECT 'main_storyboard_video','reference_to_video',1,30
  UNION ALL SELECT 'main_storyboard_video','video_edit',0,40
  UNION ALL SELECT 'main_storyboard_video_multi_pro','reference_to_video',1,30
  UNION ALL SELECT 'main_storyboard_video_multi_pro','video_edit',0,40
  UNION ALL SELECT 'canvas.video.generate','text_to_video',1,0
  UNION ALL SELECT 'canvas.video.generate','reference_to_video',0,30
  UNION ALL SELECT 'canvas.video.subject_edit','video_edit',1,40
  UNION ALL SELECT 'canvas.video.reshoot','video_edit',1,40
) s JOIN aid_ai_model_func_config f ON BINARY f.func_code=BINARY s.func_code AND f.model_type='video' AND f.del_flag='0'
WHERE @aid_sand_new_model=1 AND @aid_sand_model IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM aid_ai_business_model_binding b WHERE b.model_id=@aid_sand_model
    AND BINARY b.func_code=BINARY f.func_code AND BINARY b.capability_code=BINARY s.capability_code);

-- 对仍使用 model_ids 的首帧业务池移除本模型，保留数组中其他模型的顺序和类型。
SET @aid_sand_group_limit := @@SESSION.group_concat_max_len;
SET SESSION group_concat_max_len=1048576;
CREATE TEMPORARY TABLE tmp_aid_sand_positions (pos INT PRIMARY KEY) ENGINE=InnoDB;
INSERT INTO tmp_aid_sand_positions
SELECT a.n+10*b.n+100*c.n+1000*d.n
FROM (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) a
CROSS JOIN (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) b
CROSS JOIN (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) c
CROSS JOIN (SELECT 0 n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) d;
CREATE TEMPORARY TABLE tmp_aid_sand_pool_refresh (
  func_code VARCHAR(100) PRIMARY KEY, model_ids JSON NOT NULL
) ENGINE=InnoDB;
INSERT INTO tmp_aid_sand_pool_refresh
SELECT f.func_code, CAST(CONCAT('[',COALESCE(GROUP_CONCAT(
    IF(JSON_UNQUOTE(JSON_EXTRACT(f.model_ids,CONCAT('$[',p.pos,']')))=CAST(@aid_sand_model AS CHAR),
       NULL, CAST(JSON_EXTRACT(f.model_ids, CONCAT('$[',p.pos,']')) AS CHAR CHARACTER SET utf8mb4))
    ORDER BY p.pos SEPARATOR ','),''),']') AS JSON)
FROM aid_ai_model_func_config f
JOIN tmp_aid_sand_positions p ON p.pos<JSON_LENGTH(f.model_ids)
WHERE @aid_sand_model IS NOT NULL AND f.del_flag='0' AND JSON_TYPE(f.model_ids)='ARRAY'
  AND JSON_LENGTH(f.model_ids)<=10000
  AND (JSON_CONTAINS(f.model_ids,CAST(@aid_sand_model AS JSON)) OR JSON_CONTAINS(f.model_ids,JSON_QUOTE(CAST(@aid_sand_model AS CHAR))))
  AND NOT EXISTS (SELECT 1 FROM aid_ai_business_model_binding b WHERE b.model_id=@aid_sand_model
    AND BINARY b.func_code=BINARY f.func_code AND b.capability_code IN ('text_to_video','reference_to_video','video_edit'))
GROUP BY f.func_code;
UPDATE aid_ai_model_func_config f JOIN tmp_aid_sand_pool_refresh p ON BINARY p.func_code=BINARY f.func_code
SET f.model_ids=p.model_ids WHERE f.del_flag='0';
DROP TEMPORARY TABLE tmp_aid_sand_pool_refresh;
DROP TEMPORARY TABLE tmp_aid_sand_positions;
SET SESSION group_concat_max_len=@aid_sand_group_limit;

UPDATE aid_ai_model_func_config f SET f.model_ids=JSON_ARRAY_APPEND(f.model_ids,'$',CAST(@aid_sand_model AS UNSIGNED))
WHERE @aid_sand_model IS NOT NULL AND f.del_flag='0' AND JSON_TYPE(f.model_ids)='ARRAY'
  AND NOT JSON_CONTAINS(f.model_ids,CAST(@aid_sand_model AS JSON))
  AND NOT JSON_CONTAINS(f.model_ids,JSON_QUOTE(CAST(@aid_sand_model AS CHAR)))
  AND EXISTS (SELECT 1 FROM aid_ai_business_model_binding b WHERE b.model_id=@aid_sand_model
    AND BINARY b.func_code=BINARY f.func_code AND b.capability_code IN ('text_to_video','reference_to_video','video_edit'));

INSERT INTO aid_provider_error_rule
  (provider_code,model_code,rule_name,match_type,match_pattern,match_field,error_code,priority,enabled,is_builtin,create_by,create_time)
SELECT 'sand_ai',NULL,CONCAT('Sand Native ',s.field,' ',s.value),'JSON_PATH',s.value,s.field,s.error_code,10,1,0,'system',NOW()
FROM (
  SELECT '$.code' AS field,'invalid_request' AS value,'USER_INPUT_INVALID' AS error_code
  UNION ALL SELECT '$.code','invalid_parameter','USER_INPUT_INVALID'
  UNION ALL SELECT '$.code','model_not_supported','UPSTREAM_MODEL_UNAVAILABLE'
  UNION ALL SELECT '$.code','content_policy_violation','UPSTREAM_CONTENT_FILTERED'
  UNION ALL SELECT '$.code','invalid_image','USER_INPUT_INVALID'
  UNION ALL SELECT '$.code','image_too_large','USER_FILE_TOO_LARGE'
  UNION ALL SELECT '$.code','invalid_image_url','USER_INPUT_INVALID'
  UNION ALL SELECT '$.code','invalid_media_url','USER_INPUT_INVALID'
  UNION ALL SELECT '$.code','image_unavailable','USER_FILE_DOWNLOAD_FAILED'
  UNION ALL SELECT '$.code','media_unavailable','USER_FILE_DOWNLOAD_FAILED'
  UNION ALL SELECT '$.code','asset_not_found','USER_FILE_DOWNLOAD_FAILED'
  UNION ALL SELECT '$.code','insufficient_credits','MODEL_ACCOUNT_UNAVAILABLE'
  UNION ALL SELECT '$.code','invalid_api_key','UPSTREAM_AUTH_INVALID'
  UNION ALL SELECT '$.code','organization_banned','MODEL_ACCOUNT_UNAVAILABLE'
  UNION ALL SELECT '$.code','permission_denied','UPSTREAM_MODEL_ACCESS_DENIED'
  UNION ALL SELECT '$.code','generation_not_found','UPSTREAM_QUERY_NOT_FOUND'
  UNION ALL SELECT '$.code','rate_limit_exceeded','UPSTREAM_RATE_LIMITED'
  UNION ALL SELECT '$.code','internal_error','UPSTREAM_SERVER_ERROR'
  UNION ALL SELECT '$.code','service_unavailable','UPSTREAM_SERVER_ERROR'
  UNION ALL SELECT '$.error.code','generation_failed','UPSTREAM_SERVER_ERROR'
  UNION ALL SELECT '$.error.code','generation_timeout','UPSTREAM_TIMEOUT'
  UNION ALL SELECT '$.error.code','content_policy_violation','UPSTREAM_CONTENT_FILTERED'
  UNION ALL SELECT '$.error.code','service_unavailable','UPSTREAM_SERVER_ERROR'
  UNION ALL SELECT '$.error.code','insufficient_credits','MODEL_ACCOUNT_UNAVAILABLE'
  UNION ALL SELECT '$.status','canceled','TASK_INTERRUPTED'
) s
WHERE @aid_sand_model IS NOT NULL AND NOT EXISTS (SELECT 1 FROM aid_provider_error_rule r
 WHERE r.provider_code='sand_ai' AND BINARY r.rule_name=BINARY CONCAT('Sand Native ',s.field,' ',s.value));

SET @aid_sand_model:=NULL, @aid_sand_provider:=NULL, @aid_sand_group_limit:=NULL, @aid_sand_new_model:=NULL;
COMMIT;

-- Canonical codes for verified official identities. Preserve model IDs, bindings and billing.
-- Existing duplicate identities and occupied codes are resolved in Model Migration.
SET NAMES utf8mb4 COLLATE utf8mb4_general_ci;
DROP TEMPORARY TABLE IF EXISTS aid_tmp_verified_official_codes;
CREATE TEMPORARY TABLE aid_tmp_verified_official_codes (
    provider_code VARCHAR(64) NOT NULL,
    old_code VARCHAR(100) NOT NULL,
    old_real_code VARCHAR(100) NOT NULL,
    official_code VARCHAR(100) NOT NULL,
    PRIMARY KEY (provider_code, old_code, old_real_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
INSERT INTO aid_tmp_verified_official_codes VALUES
    ('deepseek', 'deepseek-flash', 'deepseek-v4.1-flash', 'deepseek-flash'),
    ('kling', 'kling-3.0-turbo-i2v', 'kling-3.0-turbo', 'kling-3.0-turbo'),
    ('kling', 'kling-3.0-i2v', 'kling-3.0', 'kling-3.0'),
    ('kling', 'kling-3.0-omni-t2v', 'kling-3.0-omni', 'kling-3.0-omni'),
    ('minimax', 'minimax-h3-t2v', 'MiniMax-H3', 'MiniMax-H3'),
    ('minimax_h3', 'minimax-h3-t2v', 'MiniMax-H3', 'MiniMax-H3'),
    ('minimax_h3', 'minimax-h3-official', 'MiniMax-H3', 'MiniMax-H3'),
    ('sand_ai', 'sand-magi-2', 'magi-2', 'magi-2'),
    ('tencent_ci_media', 'tencent-ci-video-portrait-segmentation', 'SegmentVideoBody', 'SegmentVideoBody'),
    ('tencent_ci_media', 'tencent-ci-voice-separation', 'VoiceSeparate', 'VoiceSeparate'),
    ('tencent_mps', 'tencent-mps-subtitle-erase', 'SmartEraseSubtitle', 'SmartEraseSubtitle'),
    ('topaz', 'topaz-standard-2', 'Standard V2', 'Standard V2'),
    ('topaz', 'topaz-proteus-video-express', 'prob-4', 'prob-4'),
    ('vidu', 'vidu-q3-pro-img2video', 'viduq3-pro', 'viduq3-pro'),
    ('vidu', 'vidu-q3-reference2video', 'viduq3', 'viduq3'),
    ('vidu', 'vidu-q3-lipsync', 'viduq3', 'lip-sync'),
    ('vidu', 'vidu-q3-lipsync', 'lip-sync', 'lip-sync'),
    ('vidu', 'vidu-q3-mix-reference2video', 'viduq3-mix', 'viduq3-mix'),
    ('vidu', 'vidu-q2-pro-multiframe', 'viduq2-pro', 'viduq2-pro'),
    ('volcengine', 'doubao-seed-2.0-pro-260215', 'doubao-seed-2-0-pro-260215', 'doubao-seed-2-0-pro-260215'),
    ('volcengine', 'doubao-seedance-2.0', 'doubao-seedance-2-0-260128', 'doubao-seedance-2-0-260128'),
    ('volcengine', 'doubao-seedance-2.0-fast', 'doubao-seedance-2-0-fast-260128', 'doubao-seedance-2-0-fast-260128'),
    ('volcengine', 'doubao-seedance-2.0-mini', 'doubao-seedance-2-0-mini-260615', 'doubao-seedance-2-0-mini-260615'),
    ('volcengine', 'doubao-seedance-2.5', 'doubao-seedance-2-5-260628', 'doubao-seedance-2-5-260628'),
    ('wavespeed', 'wavespeed-depth-anything-video', 'wavespeed-ai/depth-anything/video', 'wavespeed-ai/depth-anything/video');

DROP TEMPORARY TABLE IF EXISTS aid_tmp_official_renames;
START TRANSACTION;
CREATE TEMPORARY TABLE aid_tmp_official_renames (
    model_id BIGINT NOT NULL PRIMARY KEY,
    provider_code VARCHAR(64) NOT NULL,
    old_code VARCHAR(100) NOT NULL,
    old_real_code VARCHAR(100) NOT NULL,
    official_code VARCHAR(100) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
INSERT INTO aid_tmp_official_renames
SELECT m.id, v.provider_code, v.old_code, v.old_real_code, v.official_code
FROM aid_tmp_verified_official_codes v
JOIN aid_ai_provider p ON p.provider_code=v.provider_code
    AND p.del_flag='0' AND p.provider_category='OFFICIAL'
JOIN aid_ai_model m ON m.model_code=v.old_code AND m.provider_id=p.id
    AND m.del_flag='0' AND BINARY m.model_code=BINARY v.old_code
    AND BINARY m.real_model_code=BINARY v.old_real_code
WHERE NOT EXISTS (
    SELECT 1 FROM aid_ai_model occupied
    WHERE occupied.model_code=v.official_code AND occupied.del_flag='0' AND occupied.id<>m.id
) AND NOT EXISTS (
    SELECT 1 FROM aid_ai_model duplicate_model
    WHERE duplicate_model.provider_id=m.provider_id AND duplicate_model.id<>m.id
      AND duplicate_model.del_flag='0' AND duplicate_model.real_model_code=v.official_code
      AND NOT (v.provider_code='vidu' AND duplicate_model.model_code='vidu-q3-lipsync')
) AND NOT EXISTS (
    SELECT 1 FROM aid_ai_model_alias a
    WHERE a.legacy_model_code IN (v.old_code,v.official_code) AND a.model_id<>m.id
);

-- Use an existing default capability and protocol when present. A code-only alias retains the
-- model's default invocation for legacy models without structured capability rows.
INSERT INTO aid_ai_model_alias (legacy_model_code,model_id,capability_code,binding_code,create_by,create_time)
SELECT r.old_code,r.model_id,b.capability_code,b.binding_code,'system',NOW()
FROM aid_tmp_official_renames r
LEFT JOIN aid_ai_model_protocol_binding b ON b.id=(
    SELECT binding.id FROM aid_ai_model_capability c
    JOIN aid_ai_model_protocol_binding binding
        ON binding.model_id=c.model_id AND binding.capability_code=c.capability_code
    WHERE c.model_id=r.model_id
      AND JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(c.definition_json),c.definition_json,'{}'),'$.defaultCapability')) IN ('true','1')
      AND JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(binding.definition_json),binding.definition_json,'{}'),'$.defaultBinding')) IN ('true','1')
    ORDER BY c.sort_order,binding.sort_order,binding.id LIMIT 1
)
WHERE r.old_code<>r.official_code
  AND NOT EXISTS (SELECT 1 FROM aid_ai_model_alias a WHERE a.legacy_model_code=r.old_code);

-- Only follow local references to the previous exact code.
UPDATE aid_agent a JOIN aid_tmp_official_renames r ON a.model_code=r.old_code
SET a.model_code=r.official_code,a.update_by='system',a.update_time=NOW()
WHERE r.old_code<>r.official_code AND BINARY a.model_code=BINARY r.old_code;
UPDATE aid_gen_agent_pool a JOIN aid_tmp_official_renames r ON a.model_code=r.old_code
SET a.model_code=r.official_code,a.update_by='system',a.update_time=NOW()
WHERE r.old_code<>r.official_code AND BINARY a.model_code=BINARY r.old_code;
UPDATE aid_skill a JOIN aid_tmp_official_renames r ON a.model_code COLLATE utf8mb4_general_ci=r.old_code
SET a.model_code=r.official_code,a.update_by='system',a.update_time=NOW()
WHERE r.old_code<>r.official_code AND BINARY a.model_code=BINARY r.old_code;
UPDATE aid_project_gen_config a JOIN aid_tmp_official_renames r ON a.model_code=r.old_code
SET a.model_code=r.official_code,a.update_by='system',a.update_time=NOW()
WHERE r.old_code<>r.official_code AND BINARY a.model_code=BINARY r.old_code;
UPDATE aid_previz_project a JOIN aid_tmp_official_renames r ON a.model_code COLLATE utf8mb4_general_ci=r.old_code
SET a.model_code=r.official_code,a.update_time=NOW()
WHERE r.old_code<>r.official_code AND BINARY a.model_code=BINARY r.old_code;
UPDATE aid_provider_error_rule a JOIN aid_tmp_official_renames r ON a.model_code=r.old_code
SET a.model_code=r.official_code,a.update_by='system',a.update_time=NOW()
WHERE r.old_code<>r.official_code AND BINARY a.model_code=BINARY r.old_code
  AND (a.provider_code IS NULL OR a.provider_code=r.provider_code);

-- Vidu lip-sync and DeepSeek Flash also correct the historical upstream identifier.
UPDATE aid_ai_model_protocol_binding b JOIN aid_tmp_official_renames r ON r.model_id=b.model_id
SET b.definition_json=JSON_SET(b.definition_json,'$.upstreamModel',r.official_code),
    b.update_by='system',b.update_time=NOW()
WHERE BINARY r.old_real_code<>BINARY r.official_code
  AND BINARY JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(b.definition_json),b.definition_json,'{}'),'$.upstreamModel'))=BINARY r.old_real_code;
UPDATE aid_ai_model m JOIN aid_tmp_official_renames r ON r.model_id=m.id
SET m.model_code=r.official_code,m.real_model_code=r.official_code,
    m.config_version=COALESCE(m.config_version,0)+1,m.update_by='system',m.update_time=NOW();
COMMIT;
DROP TEMPORARY TABLE aid_tmp_official_renames;
DROP TEMPORARY TABLE aid_tmp_verified_official_codes;

-- Repair legacy Sand icons while preserving uploaded branding.
START TRANSACTION;

UPDATE aid_ai_provider
SET logo_url='/brand-icons/sand-ai.png', update_by='system', update_time=NOW()
WHERE provider_code='sand_ai' AND del_flag='0' AND logo_url='/brand-icons/sand-ai.svg';

UPDATE aid_ai_model m
JOIN aid_ai_provider p ON p.id=m.provider_id
SET m.logo_url='/brand-icons/sand-ai.png', m.update_by='system', m.update_time=NOW(),
    m.config_version=COALESCE(m.config_version,0)+1
WHERE p.provider_code='sand_ai' AND p.del_flag='0' AND m.del_flag='0'
  AND m.model_code IN ('magi-2','sand-magi-2') AND m.real_model_code='magi-2'
  AND (m.logo_url IS NULL OR m.logo_url='' OR m.logo_url='/brand-icons/sand-ai.svg');

COMMIT;

-- Move the historical H3 Max seed and restore its original canvas capabilities once.
START TRANSACTION;
SET @relay_max_id := (
    SELECT m.id FROM aid_ai_model m JOIN aid_ai_provider p ON p.id=m.provider_id
    WHERE p.provider_code='minimax_h3' AND p.del_flag='0' AND m.del_flag='0'
      AND m.model_code='minimax-h3-max-official' AND BINARY m.real_model_code=BINARY 'MiniMax-H3-Max'
    FOR UPDATE
);
SET @relay_max_owner := (SELECT id FROM aid_ai_provider WHERE provider_code='visual_aid_official' AND del_flag='0');
UPDATE aid_ai_model SET provider_id=@relay_max_owner,config_version=COALESCE(config_version,0)+1,
    update_time=NOW(),update_by='system'
WHERE id=@relay_max_id AND @relay_max_owner IS NOT NULL;
SET @relay_max_moved := ROW_COUNT();
UPDATE aid_ai_model_func_config f
SET f.model_ids=JSON_ARRAY_APPEND(COALESCE(f.model_ids,JSON_ARRAY()),'$',@relay_max_id),
    f.update_time=NOW(),f.update_by='system'
WHERE @relay_max_moved=1 AND f.func_code='canvas.video.generate' AND f.model_type='video'
  AND f.del_flag='0' AND (f.model_ids IS NULL OR JSON_TYPE(f.model_ids)='ARRAY')
  AND NOT JSON_CONTAINS(COALESCE(f.model_ids,JSON_ARRAY()),CAST(@relay_max_id AS CHAR))
  AND NOT JSON_CONTAINS(COALESCE(f.model_ids,JSON_ARRAY()),JSON_QUOTE(CAST(@relay_max_id AS CHAR)))
  AND EXISTS (SELECT 1 FROM aid_ai_model_capability c WHERE c.model_id=@relay_max_id
              AND c.capability_code='text_to_video');
SET @relay_max_has_default := EXISTS (SELECT 1 FROM aid_ai_business_model_binding
    WHERE model_id=@relay_max_id AND func_code='canvas.video.generate' AND default_capability=1);
INSERT INTO aid_ai_business_model_binding(func_code,model_id,capability_code,default_capability,sort_order,create_by,create_time)
SELECT f.func_code,c.model_id,c.capability_code,c.capability_code='text_to_video' AND @relay_max_has_default=0,
    c.sort_order,'system',NOW()
FROM aid_ai_model_func_config f JOIN aid_ai_model_capability c ON c.model_id=@relay_max_id
WHERE @relay_max_moved=1 AND f.del_flag='0' AND f.model_type='video' AND f.func_code='canvas.video.generate'
  AND (JSON_CONTAINS(f.model_ids,CAST(@relay_max_id AS CHAR)) OR JSON_CONTAINS(f.model_ids,JSON_QUOTE(CAST(@relay_max_id AS CHAR))))
  AND c.capability_code IN ('text_to_video','image_to_video','start_end_to_video','reference_to_video')
  AND NOT EXISTS (SELECT 1 FROM aid_ai_business_model_binding b WHERE b.model_id=c.model_id
                  AND b.func_code=f.func_code AND b.capability_code=c.capability_code);
COMMIT;

-- Retire GPT-5.6 and GPT-5.6 Sol across all suppliers.
DROP PROCEDURE IF EXISTS aid_retire_gpt56;
DELIMITER $$
CREATE PROCEDURE aid_retire_gpt56()
BEGIN
    DECLARE pool_key BIGINT;
    DECLARE ids, kept JSON;
    DECLARE pos, finished INT DEFAULT 0;
    DECLARE item VARCHAR(100);
    DECLARE pools CURSOR FOR SELECT f.id,f.model_ids FROM aid_ai_model_func_config f
        WHERE JSON_VALID(f.model_ids) AND JSON_TYPE(f.model_ids)='ARRAY' AND (
            EXISTS (SELECT 1 FROM aid_tmp_retired_gpt_models r WHERE JSON_CONTAINS(f.model_ids,CAST(r.id AS CHAR))
                OR JSON_CONTAINS(f.model_ids,JSON_QUOTE(CAST(r.id AS CHAR))))
        ) FOR UPDATE;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET finished=1;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
    DROP TEMPORARY TABLE IF EXISTS aid_tmp_retired_gpt_models,aid_tmp_retired_gpt_codes;
    CREATE TEMPORARY TABLE aid_tmp_retired_gpt_models(id BIGINT PRIMARY KEY);
    CREATE TEMPORARY TABLE aid_tmp_retired_gpt_codes(code VARCHAR(100) PRIMARY KEY) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
    START TRANSACTION;
    INSERT INTO aid_tmp_retired_gpt_models SELECT id FROM aid_ai_model
    WHERE model_code IN ('gpt-5.6','gpt-5.6-sol') OR real_model_code IN ('gpt-5.6','gpt-5.6-sol');
    INSERT INTO aid_tmp_retired_gpt_codes VALUES ('gpt-5.6'),('gpt-5.6-sol');
    INSERT IGNORE INTO aid_tmp_retired_gpt_codes SELECT m.model_code FROM aid_ai_model m
        JOIN aid_tmp_retired_gpt_models retired ON retired.id=m.id;
    INSERT IGNORE INTO aid_tmp_retired_gpt_codes SELECT a.legacy_model_code FROM aid_ai_model_alias a
        JOIN aid_tmp_retired_gpt_models retired ON retired.id=a.model_id;
    -- A soft-deleted historical row can share its platform code with a current model.
    DELETE codes FROM aid_tmp_retired_gpt_codes codes JOIN aid_ai_model live
        ON live.model_code COLLATE utf8mb4_general_ci=codes.code AND live.del_flag='0'
        LEFT JOIN aid_tmp_retired_gpt_models retired ON retired.id=live.id
    WHERE retired.id IS NULL;
    IF EXISTS (SELECT 1 FROM aid_tmp_retired_gpt_models) THEN
        OPEN pools;
        pool_loop: LOOP
            FETCH pools INTO pool_key,ids;
            IF finished THEN LEAVE pool_loop; END IF;
            SET pos=0,kept=JSON_ARRAY();
            WHILE pos<JSON_LENGTH(ids) DO
                SET item=JSON_UNQUOTE(JSON_EXTRACT(ids,CONCAT('$[',pos,']')));
                IF NOT EXISTS (SELECT 1 FROM aid_tmp_retired_gpt_models WHERE BINARY CAST(id AS CHAR)=BINARY item) THEN
                    SET kept=JSON_ARRAY_APPEND(kept,'$',JSON_EXTRACT(ids,CONCAT('$[',pos,']')));
                END IF;
                SET pos=pos+1;
            END WHILE;
            IF JSON_LENGTH(kept)<>JSON_LENGTH(ids) THEN
                UPDATE aid_ai_model_func_config SET model_ids=kept,update_by='system',update_time=NOW() WHERE id=pool_key;
            END IF;
        END LOOP;
        CLOSE pools;
    END IF;
    UPDATE aid_agent a JOIN aid_tmp_retired_gpt_codes r ON a.model_code COLLATE utf8mb4_general_ci=r.code SET a.model_code=NULL;
    UPDATE aid_gen_agent_pool a JOIN aid_tmp_retired_gpt_codes r ON a.model_code COLLATE utf8mb4_general_ci=r.code SET a.model_code=NULL;
    UPDATE aid_previz_project a JOIN aid_tmp_retired_gpt_codes r ON a.model_code COLLATE utf8mb4_general_ci=r.code SET a.model_code=NULL;
    UPDATE aid_skill a JOIN aid_tmp_retired_gpt_codes r ON a.model_code COLLATE utf8mb4_general_ci=r.code SET a.model_code='';
    UPDATE aid_project_gen_config a JOIN aid_tmp_retired_gpt_codes r ON a.model_code COLLATE utf8mb4_general_ci=r.code SET a.model_code='';
    DELETE a FROM aid_provider_error_rule a JOIN aid_tmp_retired_gpt_codes r ON a.model_code COLLATE utf8mb4_general_ci=r.code;
    DELETE FROM aid_ai_model_alias WHERE legacy_model_code IN ('gpt-5.6','gpt-5.6-sol');
    DELETE a FROM aid_ai_model_alias a JOIN aid_tmp_retired_gpt_models r ON a.model_id=r.id OR a.legacy_model_id=r.id;
    DELETE b FROM aid_ai_business_model_binding b JOIN aid_tmp_retired_gpt_models r ON r.id=b.model_id;
    DELETE b FROM aid_ai_model_protocol_binding b JOIN aid_tmp_retired_gpt_models r ON r.id=b.model_id;
    DELETE c FROM aid_ai_model_capability c JOIN aid_tmp_retired_gpt_models r ON r.id=c.model_id;
    DELETE c FROM aid_ai_model_connection c JOIN aid_tmp_retired_gpt_models r ON r.id=c.model_id;
    DELETE c FROM aid_ai_relay_selection c JOIN aid_tmp_retired_gpt_models r ON r.id=c.model_id;
    DELETE m FROM aid_ai_model m JOIN aid_tmp_retired_gpt_models r ON r.id=m.id;
    COMMIT;
    DROP TEMPORARY TABLE aid_tmp_retired_gpt_models,aid_tmp_retired_gpt_codes;
END$$
DELIMITER ;
CALL aid_retire_gpt56();
DROP PROCEDURE aid_retire_gpt56;

-- 每个模型有一个启用的默认能力，每个启用能力有一个启用的默认协议。
-- 只修默认标记。保留协议、价格、显式业务绑定、历史别名和已下线模型。
DROP TEMPORARY TABLE IF EXISTS tmp_aid_default_cap, tmp_aid_default_route, tmp_aid_default_model;
CREATE TEMPORARY TABLE tmp_aid_default_cap (
  model_id BIGINT PRIMARY KEY, winner BIGINT NOT NULL, revision BIGINT
) ENGINE=InnoDB;
CREATE TEMPORARY TABLE tmp_aid_default_route (
  model_id BIGINT NOT NULL, capability_code VARCHAR(128) NOT NULL, winner BIGINT NOT NULL,
  revision BIGINT, PRIMARY KEY(model_id,capability_code)
) ENGINE=InnoDB;
CREATE TEMPORARY TABLE tmp_aid_default_model (model_id BIGINT PRIMARY KEY, revision BIGINT) ENGINE=InnoDB;

-- 兼容历史 JSON 中的 true/false、1/0 和未显式设置的 enabled（默认启用）。
-- 优先保留已经选中的默认项，再依次核对同名历史别名、原模型配置和既有排序。
INSERT INTO tmp_aid_default_cap
SELECT m.id,CAST(SUBSTRING_INDEX(GROUP_CONCAT(c.id ORDER BY
  (COALESCE(JSON_UNQUOTE(JSON_EXTRACT(c.definition_json,'$.defaultCapability')),'false') IN ('1','true')) DESC,
  (a.capability_code=c.capability_code) DESC,(m.generate_mode=c.generate_mode) DESC,
  c.sort_order,c.id),',',1) AS UNSIGNED),m.config_version
FROM aid_ai_model m JOIN aid_ai_model_capability c ON c.model_id=m.id
LEFT JOIN aid_ai_model_alias a ON a.legacy_model_code=m.model_code AND a.model_id=m.id
WHERE m.del_flag='0' AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(c.definition_json,'$.enabled')),'true') IN ('1','true')
GROUP BY m.id,m.config_version
HAVING SUM(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(c.definition_json,'$.defaultCapability')),'false') IN ('1','true'))<>1;

INSERT INTO tmp_aid_default_route
SELECT m.id,r.capability_code,CAST(SUBSTRING_INDEX(GROUP_CONCAT(r.id ORDER BY
  (COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.definition_json,'$.defaultBinding')),'false') IN ('1','true')) DESC,
  (a.capability_code=r.capability_code AND a.binding_code=r.binding_code) DESC,
  (r.protocol=m.protocol) DESC,(JSON_UNQUOTE(JSON_EXTRACT(r.definition_json,'$.upstreamModel'))=m.real_model_code) DESC,
  r.sort_order,r.id),',',1) AS UNSIGNED),m.config_version
FROM aid_ai_model m JOIN aid_ai_model_capability c ON c.model_id=m.id
JOIN aid_ai_model_protocol_binding r ON r.model_id=c.model_id AND r.capability_code=c.capability_code
LEFT JOIN aid_ai_model_alias a ON a.legacy_model_code=m.model_code AND a.model_id=m.id
WHERE m.del_flag='0' AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(c.definition_json,'$.enabled')),'true') IN ('1','true')
  AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.definition_json,'$.enabled')),'true') IN ('1','true')
GROUP BY m.id,m.config_version,r.capability_code
HAVING SUM(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.definition_json,'$.defaultBinding')),'false') IN ('1','true'))<>1;

INSERT INTO tmp_aid_default_model SELECT model_id,revision FROM tmp_aid_default_cap;
INSERT IGNORE INTO tmp_aid_default_model SELECT DISTINCT model_id,revision FROM tmp_aid_default_route;
START TRANSACTION;
SELECT m.id FROM tmp_aid_default_model t JOIN aid_ai_model m ON m.id=t.model_id ORDER BY m.id FOR UPDATE;
UPDATE tmp_aid_default_cap t JOIN aid_ai_model m ON m.id=t.model_id AND m.config_version <=> t.revision
JOIN aid_ai_model_capability c ON c.model_id=m.id
SET c.definition_json=JSON_SET(c.definition_json,'$.defaultCapability',JSON_EXTRACT(IF(c.id=t.winner,'true','false'),'$'))
WHERE m.del_flag='0' AND (COALESCE(JSON_UNQUOTE(JSON_EXTRACT(c.definition_json,'$.defaultCapability')),'false') IN ('1','true'))<>(c.id=t.winner);
UPDATE tmp_aid_default_route t JOIN aid_ai_model m ON m.id=t.model_id AND m.config_version <=> t.revision
JOIN aid_ai_model_protocol_binding r ON r.model_id=m.id AND BINARY r.capability_code=BINARY t.capability_code
SET r.definition_json=JSON_SET(r.definition_json,'$.defaultBinding',JSON_EXTRACT(IF(r.id=t.winner,'true','false'),'$'))
WHERE m.del_flag='0' AND (COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.definition_json,'$.defaultBinding')),'false') IN ('1','true'))<>(r.id=t.winner);
UPDATE tmp_aid_default_model t JOIN aid_ai_model m ON m.id=t.model_id AND m.config_version <=> t.revision
SET m.config_version=COALESCE(m.config_version,0)+1 WHERE m.del_flag='0';
COMMIT;
DROP TEMPORARY TABLE tmp_aid_default_cap,tmp_aid_default_route,tmp_aid_default_model;

-- GPT Image 2.6：扩充 OpenAI 官方文生图、图生图与普通编辑的输出尺寸。
-- 原有像素白名单按型号扩充。Flare 的 2K 方图经通道实测存在画幅偏差。
START TRANSACTION;
SET @aid_gpt26_original_sizes := JSON_ARRAY('1024x1024','1536x1024','1024x1536');
SET @aid_gpt26_output_sizes := JSON_ARRAY(
  '1024x1024','1536x1024','1024x1536','1536x864','864x1536',
  '2048x2048','2048x1152','1152x2048','3840x2160','2160x3840'
);
SET @aid_gpt26_flare_sizes := JSON_REMOVE(CAST(@aid_gpt26_output_sizes AS JSON),'$[5]');

UPDATE aid_ai_model m
JOIN aid_ai_provider p ON p.id=m.provider_id AND p.del_flag='0' AND p.provider_code='openai' AND p.provider_category='OFFICIAL'
SET m.capability_json=JSON_SET(m.capability_json,'$.sizeOptions',CAST(IF(m.model_code='gpt-image-2.6-flare',@aid_gpt26_flare_sizes,@aid_gpt26_output_sizes) AS JSON))
WHERE m.del_flag='0' AND m.model_type='image' AND m.model_code=m.real_model_code
  AND m.model_code IN ('gpt-image-2.6-flare','gpt-image-2.6-sunburst')
  AND JSON_VALID(m.capability_json)=1
  AND JSON_EXTRACT(m.capability_json,'$.sizeOptions')=CAST(@aid_gpt26_original_sizes AS JSON);

UPDATE aid_ai_model_capability c
JOIN aid_ai_model m ON m.id=c.model_id AND m.del_flag='0' AND m.model_type='image' AND m.model_code=m.real_model_code
JOIN aid_ai_provider p ON p.id=m.provider_id AND p.del_flag='0' AND p.provider_code='openai' AND p.provider_category='OFFICIAL'
SET c.definition_json=JSON_SET(
  c.definition_json,
  REPLACE(JSON_UNQUOTE(JSON_SEARCH(c.definition_json,'one','size',NULL,'$.parameters[*].name')),'.name','.choices'),
  CAST(IF(m.model_code='gpt-image-2.6-flare',@aid_gpt26_flare_sizes,@aid_gpt26_output_sizes) AS JSON),
  '$.presentation.sizeOptions',CAST(IF(m.model_code='gpt-image-2.6-flare',@aid_gpt26_flare_sizes,@aid_gpt26_output_sizes) AS JSON)
)
WHERE m.model_code IN ('gpt-image-2.6-flare','gpt-image-2.6-sunburst')
  AND c.capability_code IN ('text_to_image','image_to_image','image_edit')
  AND JSON_VALID(c.definition_json)=1
  AND JSON_LENGTH(JSON_SEARCH(c.definition_json,'all','size',NULL,'$.parameters[*].name'))=1
  AND JSON_EXTRACT(c.definition_json,'$.presentation.sizeOptions')=CAST(@aid_gpt26_original_sizes AS JSON)
  AND JSON_EXTRACT(c.definition_json,REPLACE(
    JSON_UNQUOTE(JSON_SEARCH(c.definition_json,'one','size',NULL,'$.parameters[*].name')),'.name','.choices'
  ))=CAST(@aid_gpt26_original_sizes AS JSON);

UPDATE aid_ai_model_protocol_binding b
JOIN aid_ai_model m ON m.id=b.model_id AND m.del_flag='0' AND m.model_type='image' AND m.model_code=m.real_model_code
JOIN aid_ai_provider p ON p.id=m.provider_id AND p.del_flag='0' AND p.provider_code='openai' AND p.provider_category='OFFICIAL'
SET b.definition_json=JSON_SET(
  b.definition_json,'$.capability.sizeOptions',CAST(IF(m.model_code='gpt-image-2.6-flare',@aid_gpt26_flare_sizes,@aid_gpt26_output_sizes) AS JSON),
  '$.presentation.sizeOptions',CAST(IF(m.model_code='gpt-image-2.6-flare',@aid_gpt26_flare_sizes,@aid_gpt26_output_sizes) AS JSON)
)
WHERE m.model_code IN ('gpt-image-2.6-flare','gpt-image-2.6-sunburst')
  AND b.capability_code IN ('text_to_image','image_to_image','image_edit')
  AND b.protocol='openai-image' AND b.binding_code='official'
  AND JSON_VALID(b.definition_json)=1
  AND JSON_UNQUOTE(JSON_EXTRACT(b.definition_json,'$.upstreamModel'))=m.real_model_code
  AND JSON_EXTRACT(b.definition_json,'$.capability.sizeOptions')=CAST(@aid_gpt26_original_sizes AS JSON)
  AND JSON_EXTRACT(b.definition_json,'$.presentation.sizeOptions')=CAST(@aid_gpt26_original_sizes AS JSON);

SET @aid_gpt26_original_sizes := NULL, @aid_gpt26_output_sizes := NULL, @aid_gpt26_flare_sizes := NULL;
COMMIT;
