package com.aid.runtime.assistant;

import com.aid.common.exception.ServiceException;
import cn.hutool.crypto.SecureUtil;
import com.alibaba.fastjson2.JSONArray;
import com.alibaba.fastjson2.JSONObject;
import java.util.*;
import java.util.regex.Pattern;

/** Expands explicitly requested authoring sources into the existing approved READ steps. */
final class NativeHostSkillPrerequisites {
    private static final String VERSION = "hostAuthoringVersion";
    static final String REQUIRE_SOURCE_MODE = "hostRequireAuthoringSourceMode";
    private static final String PREFIX = "host_authoring_";
    private static final Pattern FIXED_STEP =
            Pattern.compile("host_authoring_(MASTER|SCRATCH|CONVERSATION|CANVAS)_v([1-9][0-9]{0,18})_[0-9]+");
    static final String REQUIRED_READ = "requiredSkillAuthoringRead";
    static final String REQUIRED_WRITE = "requiredSkillAuthoringWrite";
    static final String EXISTING_DRAFT_REPLY = "allowExistingSkillDraftReply";
    private static final String READ_DECISION_PREFIX = "host-skill-read-";
    private NativeHostSkillPrerequisites() { }

    static boolean bound(JSONObject bindings) {
        return bindings.containsKey(VERSION)
                && bindings.containsKey("TOOL:" + NativeSkillAuthoringContract.READ_RESOURCE);
    }

    static void bind(JSONObject request, JSONObject bindings) {
        Set<String> versions = new LinkedHashSet<>();
        JSONArray skills = request.getJSONArray("skillCatalog");
        if (skills != null) for (Object raw : skills) {
            if (raw instanceof JSONObject skill && NativeSkillAuthoringContract.SKILL_CODE.equals(skill.getString("skillCode")))
                addVersion(versions, skill.getString("skillVersionId"));
        }
        // Authoring methods can be discovered on demand and need not be executable agent
        // bindings. Pin the version from successful server-owned discovery/read receipts.
        collectVersions(request.getJSONArray("observations"), true, versions);
        collectVersions(request.getJSONArray("priorResults"), false, versions);
        if (versions.size() > 1) throw invalid();
        if (!versions.isEmpty()) bindings.put(VERSION, versions.iterator().next());
    }

    private static void collectVersions(JSONArray receipts, boolean observations, Set<String> versions) {
        if (receipts == null) return;
        for (Object raw : receipts) {
            if (!(raw instanceof JSONObject receipt)
                    || (observations ? !"SERVER_VERIFIED_RUN_CONTEXT_RECEIPT".equals(receipt.getString("authority"))
                        : !"SUCCEEDED".equals(receipt.getString("status")))
                    || receipt.containsKey("status") && !"SUCCEEDED".equals(receipt.getString("status"))) continue;
            JSONObject data = receipt.getJSONObject("observation");
            if (data == null) continue;
            if (NativeSkillAuthoringContract.READ_RESOURCE.equals(receipt.getString("toolCode"))
                    && NativeSkillAuthoringContract.SKILL_CODE.equals(data.getString("skillCode"))) {
                if (!digest(data.getString("packageDigest")) || !digest(data.getString("resourceDigest"))) throw invalid();
                addVersion(versions, data.getString("skillVersionId"));
            } else if ("aid.skill.directory".equals(receipt.getString("toolCode"))) {
                JSONArray items = data.getJSONArray("items");
                if (items != null) for (Object item : items) {
                    if (item instanceof JSONObject skill && NativeSkillAuthoringContract.SKILL_CODE.equals(skill.getString("code"))) {
                        if (!digest(skill.getString("packageDigest"))) throw invalid();
                        addVersion(versions, skill.getString("versionId"));
                    }
                }
            }
        }
    }

    private static boolean digest(String value) { return value != null && value.matches("[0-9a-f]{64}"); }
    private static void addVersion(Set<String> versions, String version) {
        if (version == null || !version.matches("[1-9][0-9]{0,18}")) throw invalid();
        versions.add(version);
    }

    static void expand(JSONObject plan, JSONObject bindings) {
        JSONArray steps = plan.getJSONArray("steps");
        Set<String> modes = new LinkedHashSet<>(), used = new HashSet<>();
        for (Object raw : steps) {
            JSONObject step = (JSONObject) raw;
            for (String field : List.of("stableStepId", "stepRef")) if (step.getString(field) != null) used.add(step.getString(field));
            boolean proposal = !"SKILL".equals(step.getString("bindingKind"))
                    && NativeSkillAuthoringContract.isProposalTool(step.getString("bindingCode"));
            if (!step.containsKey("authoringSourceMode")) {
                if (proposal && bindings.getBooleanValue(REQUIRE_SOURCE_MODE)) throw new SourceModeRequiredException();
                continue;
            }
            if (!proposal) throw invalid();
            String mode = step.getString("authoringSourceMode");
            if (!NativeSkillAuthoringContract.SOURCE_BRANCHES.containsKey(mode)) throw invalid();
            modes.add(mode);
            step.remove("authoringSourceMode");
        }
        if (modes.isEmpty()) return;
        String version = bindings.getString(VERSION);
        if (version == null || !version.matches("[1-9][0-9]{0,18}")
                || !bindings.containsKey("TOOL:" + NativeSkillAuthoringContract.READ_RESOURCE)) throw invalid();
        JSONArray expanded = new JSONArray();
        String master = unique("MASTER", version, used);
        expanded.add(read(master, new JSONArray()));
        JSONArray branches = new JSONArray();
        for (String mode : modes) {
            String branch = unique(mode, version, used);
            branches.add(branch);
            expanded.add(read(branch, JSONArray.of(master)));
        }
        for (Object raw : steps) {
            JSONObject step = (JSONObject) raw;
            String bindingCode = step.getString("bindingCode");
            boolean independentRead = !"SKILL".equals(step.getString("bindingKind"))
                    && bindings.containsKey("TOOL:" + bindingCode)
                    && NativeAssistantDiscoveryPlanService.isSafeRead(bindingCode, plan);
            if (!independentRead) {
                JSONArray dependencies = step.getJSONArray("dependsOn");
                for (Object branch : branches) if (!dependencies.contains(branch)) dependencies.add(branch);
            }
            expanded.add(step);
        }
        if (expanded.size() > 100) throw invalid();
        plan.put("steps", expanded);
    }

    static JSONObject projectRead(JSONObject request, String code, String stepId, JSONObject schema) {
        if (!NativeSkillAuthoringContract.READ_RESOURCE.equals(code) || stepId == null || !stepId.startsWith(PREFIX)) return schema;
        var match = FIXED_STEP.matcher(stepId);
        if (!match.matches()) return schema; // Existing explicit step identifiers remain ordinary reads.
        JSONObject binding = new JSONObject(); bind(request, binding);
        if (!Objects.equals(match.group(2), binding.getString(VERSION))) throw invalid();
        String path = pathForMode(match.group(1));
        JSONObject result = JSONObject.parseObject(schema.toJSONString());
        Map<String, Object> fixed = Map.of("skillCode", NativeSkillAuthoringContract.SKILL_CODE,
                "versionId", Long.valueOf(match.group(2)), "path", path);
        for (var entry : fixed.entrySet()) {
            JSONObject property = result.getJSONObject("properties").getJSONObject(entry.getKey());
            if (property == null || !com.alibaba.fastjson2.schema.JSONSchema.of(property).validate(entry.getValue()).isSuccess()) throw invalid();
            property.put("enum", JSONArray.of(entry.getValue()));
            property.put("x-host-owned-default", true);
        }
        return result;
    }

    static JSONObject projectProposal(JSONObject request, String code, JSONObject step, JSONObject plan, JSONObject schema) {
        if (!NativeSkillAuthoringContract.isProposalTool(code)) return schema;
        Set<String> modes = new HashSet<>();
        JSONArray dependencies = step.getJSONArray("dependsOn");
        JSONArray steps = plan.getJSONArray("steps");
        if (dependencies == null || steps == null) return schema;
        JSONObject binding = new JSONObject(); bind(request, binding);
        for (Object raw : steps) {
            JSONObject candidate = (JSONObject) raw;
            String id = candidate.getString("stableStepId");
            if (!dependencies.contains(id) || !NativeSkillAuthoringContract.READ_RESOURCE.equals(candidate.getString("bindingCode"))) continue;
            var match = java.util.regex.Pattern.compile("host_authoring_(SCRATCH|CONVERSATION|CANVAS)_v([1-9][0-9]{0,18})_[0-9]+").matcher(Objects.toString(id, ""));
            if (!match.matches()) continue;
            if (!Objects.equals(match.group(2), binding.getString(VERSION))) throw invalid();
            modes.add(match.group(1));
        }
        if (modes.size() != 1) return schema;
        JSONObject result = JSONObject.parseObject(schema.toJSONString());
        JSONObject property = result.getJSONObject("properties").getJSONObject("sourceMode");
        String mode = modes.iterator().next();
        if (property == null || !com.alibaba.fastjson2.schema.JSONSchema.of(property).validate(mode).isSuccess()) throw invalid();
        property.put("enum", JSONArray.of(mode));
        property.put("x-host-owned-default", true);
        return result;
    }

    /** Use the first ready fixed read that an unfinished draft proposal actually depends on. */
    static String requiredRead(JSONObject plan, Map<String, JSONObject> prior, JSONArray bindings) {
        if (plan == null) return null;
        Set<String> dependencies = new HashSet<>();
        for (Object raw : plan.getJSONArray("steps")) {
            JSONObject step = (JSONObject) raw;
            String id = step.getString("stableStepId");
            if (NativeSkillAuthoringContract.isProposalTool(step.getString("bindingCode")) && !succeeded(prior, id))
                dependencies.addAll(NativeAssistantPlanReadPolicy.ancestorStepIds(plan, id));
        }
        for (Object raw : bindings) {
            JSONObject binding = (JSONObject) raw;
            JSONObject tool = binding.getJSONObject("payloadTemplate");
            if (tool == null || !NativeSkillAuthoringContract.READ_RESOURCE.equals(tool.getString("toolCode"))) continue;
            String id = tool.getString("stableStepId");
            if (dependencies.contains(id) && !succeeded(prior, id) && fixedReadArguments(id) != null)
                return binding.getString("name");
        }
        return null;
    }

    /** Leave unrelated operations and genuine missing-information questions available. */
    static String remainingDraftWrite(JSONObject plan, Map<String, JSONObject> prior, JSONArray bindings) {
        if (plan == null) return null;
        String pendingId = null;
        for (Object raw : plan.getJSONArray("steps")) {
            JSONObject step = (JSONObject) raw;
            String id = step.getString("stableStepId");
            if (succeeded(prior, id)) continue;
            if (pendingId != null || !NativeSkillAuthoringContract.isProposalTool(step.getString("bindingCode"))) return null;
            pendingId = id;
        }
        if (pendingId == null) return null;
        for (Object raw : bindings) {
            JSONObject binding = (JSONObject) raw;
            JSONObject tool = binding.getJSONObject("payloadTemplate");
            if ("TOOL".equals(binding.getString("action")) && tool != null
                    && NativeSkillAuthoringContract.isProposalTool(tool.getString("toolCode"))
                    && pendingId.equals(tool.getString("stableStepId"))) return binding.getString("name");
        }
        return null;
    }

    /** An already saved draft can satisfy a standalone creation request with no other effects. */
    static boolean isDraftOnlyPlan(JSONObject plan) {
        int proposals = 0;
        for (Object raw : plan.getJSONArray("steps")) {
            JSONObject step = (JSONObject) raw;
            if (!"TOOL".equals(step.getString("executorKind"))) return false;
            String code = step.getString("bindingCode");
            if (NativeSkillAuthoringContract.isProposalTool(code)) proposals++;
            else if (!NativeSkillAuthoringContract.READ_RESOURCE.equals(code)) return false;
        }
        return proposals == 1;
    }

    private static boolean succeeded(Map<String, JSONObject> prior, String id) {
        JSONObject result = prior.get(id);
        return result != null && "SUCCEEDED".equals(result.getString("status"));
    }

    private static JSONObject fixedReadArguments(String stableStepId) {
        var match = FIXED_STEP.matcher(Objects.toString(stableStepId, ""));
        if (!match.matches()) return null;
        return JSONObject.of("skillCode", NativeSkillAuthoringContract.SKILL_CODE,
                "versionId", Long.valueOf(match.group(2)), "path", pathForMode(match.group(1)));
    }

    static boolean matchesFixedRead(String stableStepId, JSONObject arguments) {
        JSONObject expected = fixedReadArguments(stableStepId);
        return expected != null && arguments != null && arguments.keySet().equals(expected.keySet())
                && arguments.get("versionId") instanceof Number
                && Objects.equals(expected.getLong("versionId"), arguments.getLong("versionId"))
                && Objects.equals(expected.getString("path"), arguments.getString("path"))
                && Objects.equals(expected.getString("skillCode"), arguments.getString("skillCode"));
    }

    private static String pathForMode(String mode) {
        return "MASTER".equals(mode) ? NativeSkillAuthoringContract.MASTER_PATH
                : NativeSkillAuthoringContract.SOURCE_BRANCHES.get(mode);
    }

    static String readDecisionId(Long taskId, String bindingsDigest) {
        return READ_DECISION_PREFIX + SecureUtil.sha256(taskId + "\n" + bindingsDigest).substring(0, 40);
    }

    /** Verify the distinct server decision before projecting its persisted read receipt. */
    static boolean isReadDecision(JSONObject decision) {
        String id = decision.getString("decisionId");
        if (id == null || !id.matches(READ_DECISION_PREFIX + "[0-9a-f]{40}")) return false;
        JSONObject tool = decision.getJSONObject("tool");
        if (!"TOOL".equals(decision.getString("action")) || tool == null
                || !NativeSkillAuthoringContract.READ_RESOURCE.equals(tool.getString("toolCode"))
                || !matchesFixedRead(tool.getString("stableStepId"), tool.getJSONObject("arguments"))) throw invalid();
        return true;
    }

    private static String unique(String mode, String version, Set<String> used) {
        for (int i = 0; i < 102; i++) {
            String id = PREFIX + mode + "_v" + version + "_" + i;
            if (used.add(id)) return id;
        }
        throw invalid();
    }
    private static JSONObject read(String id, JSONArray depends) {
        return JSONObject.of("stableStepId", id, "bindingCode", NativeSkillAuthoringContract.READ_RESOURCE,
                "bindingKind", "TOOL", "dependsOn", depends, "inputArtifactRefs", new JSONArray(),
                "inputArtifactBindings", new JSONArray(), "outputLogicalArtifactIds", new JSONArray());
    }
    private static ServiceException invalid() { return new ServiceException("Skill编制来源或固定版本前置读取绑定无效"); }

    static final class SourceModeRequiredException extends RuntimeException { }
}
