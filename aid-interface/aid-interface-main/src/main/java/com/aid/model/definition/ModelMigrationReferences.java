package com.aid.model.definition;

import com.aid.aid.domain.AidAiModel;
import com.aid.aid.mapper.AidAgentMapper;
import com.aid.aid.mapper.AidAudioAssetMapper;
import com.aid.aid.mapper.AidGenAgentPoolMapper;
import com.aid.aid.mapper.AidProviderErrorRuleMapper;
import com.aid.aid.mapper.AidRoleVoiceBindingMapper;
import com.aid.skill.mapper.AidSkillMapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/** 仅迁移当前业务配置的模型引用列，不读取提示词、历史记录或已发布快照。 */
@Service
@RequiredArgsConstructor
public class ModelMigrationReferences {
    private final AidAgentMapper agents;
    private final AidGenAgentPoolMapper pools;
    private final AidRoleVoiceBindingMapper roles;
    private final AidAudioAssetMapper assets;
    private final AidSkillMapper skills;
    private final AidProviderErrorRuleMapper errorRules;
    private final com.aid.aid.mapper.AidProjectGenConfigMapper projects;
    private final org.springframework.jdbc.core.JdbcTemplate jdbc;

    private record Reference(BaseMapper<?> mapper, String field, boolean numeric) { }
    private Map<String, Reference> stores() {
        Map<String, Reference> result = new LinkedHashMap<>();
        result.put("agents", new Reference(agents, "model_code", false));
        result.put("agentPools", new Reference(pools, "model_code", false));
        result.put("roleVoices", new Reference(roles, "model_id", true));
        result.put("audioAssets", new Reference(assets, "voice_model_id", true));
        result.put("skills", new Reference(skills, "model_code", false));
        result.put("errorRules", new Reference(errorRules, "model_code", false));
        result.put("projectGeneration", new Reference(projects, "model_code", false));
        return result;
    }

    public Map<String, List<Map<String, Object>>> capture(List<AidAiModel> models) {
        Map<String, List<Map<String, Object>>> result = new LinkedHashMap<>();
        stores().forEach((name, store) -> result.put(name, read(store, store.numeric()
                ? models.stream().map(AidAiModel::getId).toList() : models.stream().map(AidAiModel::getModelCode).toList())));
        result.put("previz", jdbc.queryForList("""
                SELECT id,model_code FROM aid_previz_project WHERE model_code IN ("""
                + String.join(",", models.stream().map(model -> "?").toList()) + ") ORDER BY id FOR UPDATE",
                models.stream().map(AidAiModel::getModelCode).toArray()));
        result.put("relay", jdbc.queryForList("""
                SELECT provider_id,model_id,selected,displayed,version,updated_at,updated_by
                FROM aid_ai_relay_selection WHERE model_id IN (""" + String.join(",", models.stream().map(model -> "?").toList())
                + ") ORDER BY provider_id, model_id FOR UPDATE", models.stream().map(AidAiModel::getId).toArray()));
        return result;
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private List<Map<String, Object>> read(Reference store, List<?> identifiers) {
        return ((BaseMapper) store.mapper()).selectMaps(new QueryWrapper<>().select("id", store.field())
                .in(store.field(), identifiers).orderByAsc("id").last("FOR UPDATE"));
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    public void migrate(AidAiModel original, AidAiModel target) {
        for (Reference store : stores().values()) {
            Object previous = store.numeric() ? original.getId() : original.getModelCode();
            Object next = store.numeric() ? target.getId() : target.getModelCode();
            if (!java.util.Objects.equals(previous, next)) {
                ((BaseMapper) store.mapper()).update(null, new UpdateWrapper<>()
                        .eq(store.field(), previous).set(store.field(), next));
            }
        }
        if (!java.util.Objects.equals(original.getModelCode(), target.getModelCode())) {
            jdbc.update("UPDATE aid_previz_project SET model_code=? WHERE model_code=?",
                    target.getModelCode(), original.getModelCode());
        }
        if (!original.getId().equals(target.getId())) {
            Integer conflict = jdbc.queryForObject("""
                    SELECT COUNT(*) FROM aid_ai_relay_selection a JOIN aid_ai_relay_selection b
                      ON a.provider_id=b.provider_id AND a.selected<>b.selected WHERE a.model_id=? AND b.model_id=?
                    """, Integer.class, original.getId(), target.getId());
            if (conflict != null && conflict > 0)
                throw new com.aid.common.exception.ServiceException("合并记录的中转选择冲突，请先核对");
            jdbc.update("""
                    UPDATE aid_ai_relay_selection target JOIN aid_ai_relay_selection source
                      ON source.provider_id=target.provider_id
                    SET target.displayed=1, target.version=target.version+1
                    WHERE source.model_id=? AND target.model_id=? AND source.displayed=1 AND target.displayed=0
                    """, original.getId(), target.getId());
            jdbc.update("""
                    DELETE a FROM aid_ai_relay_selection a JOIN aid_ai_relay_selection b
                      ON a.provider_id=b.provider_id WHERE a.model_id=? AND b.model_id=?
                    """, original.getId(), target.getId());
            jdbc.update("UPDATE aid_ai_relay_selection SET model_id=?, version=version+1 WHERE model_id=?",
                    target.getId(), original.getId());
        }
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    public void restore(Map<String, List<Map<String, Object>>> snapshot, List<Long> affectedIds) {
        if (snapshot == null) return;
        for (var row : snapshot.getOrDefault("previz", List.of())) {
            jdbc.update("UPDATE aid_previz_project SET model_code=? WHERE id=?", row.get("model_code"), row.get("id"));
        }
        if (snapshot.containsKey("relay")) {
            for (Long id : affectedIds) jdbc.update("DELETE FROM aid_ai_relay_selection WHERE model_id=?", id);
            for (var row : snapshot.get("relay")) {
                jdbc.update("""
                        INSERT INTO aid_ai_relay_selection(provider_id,model_id,selected,displayed,version,updated_at,updated_by)
                        VALUES (?,?,?,?,?,?,?)
                        """, row.get("provider_id"), row.get("model_id"), row.get("selected"),
                        row.getOrDefault("displayed", true), row.get("version"),
                        row.get("updated_at"), row.get("updated_by"));
            }
        }
        stores().forEach((name, store) -> {
            for (var row : snapshot.getOrDefault(name, List.of())) ((BaseMapper) store.mapper()).update(null,
                    new UpdateWrapper<>().eq("id", row.get("id")).set(store.field(), row.get(store.field())));
        });
    }
}
