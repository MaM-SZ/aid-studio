package com.aid.runtime.assistant;

import com.aid.assistant.scope.AssistantContextLimits;
import com.aid.common.exception.ServiceException;
import com.aid.media.dto.MediaTextGenerateRequest.TextMessageItem;
import com.aid.media.dto.MediaTextGenerateRequest.TextToolCall;
import com.aid.runtime.domain.AidRuntimeRunStep;
import com.aid.runtime.service.RuntimeToolRegistry;
import com.aid.runtime.tool.SkillRuntimeToolProvider;
import com.aid.skill.service.SkillAuthoringStorageService;
import com.alibaba.fastjson2.JSON;
import com.alibaba.fastjson2.JSONArray;
import com.alibaba.fastjson2.JSONObject;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class NativeSkillAuthoringProgressTest {
    private static final String READ = NativeSkillAuthoringContract.READ_RESOURCE;
    private static final String SAVE = NativeSkillAuthoringContract.PROPOSE_DRAFT_V2;
    private static final String MASTER = "host_authoring_MASTER_v34_0";

    @Test
    void handWrittenReadsCannotReplaceTheSourceModeOnANewDraftPlan() {
        JSONObject plan = JSONObject.of("steps", JSONArray.of(
                step("read-master", READ), step("read-branch", READ, "read-master"),
                step("save", SAVE, "read-branch")));
        JSONObject frozen = JSONObject.of("hostAuthoringVersion", "34", "TOOL:" + READ, new JSONObject());
        NativeHostSkillPrerequisites.expand(plan, frozen);
        assertEquals(3, plan.getJSONArray("steps").size());

        frozen.put(NativeHostSkillPrerequisites.REQUIRE_SOURCE_MODE, true);
        assertThrows(NativeHostSkillPrerequisites.SourceModeRequiredException.class,
                () -> NativeHostSkillPrerequisites.expand(plan, frozen));
        JSONObject save = plan.getJSONArray("steps").getJSONObject(2);
        save.put("authoringSourceMode", "SCRATCH");
        NativeHostSkillPrerequisites.expand(plan, frozen);
        assertEquals(MASTER, plan.getJSONArray("steps").getJSONObject(0).getString("stableStepId"));
        assertTrue(save.getJSONArray("dependsOn").contains("host_authoring_SCRATCH_v34_0"));
    }

    @Test
    void sameConversationDraftReceiptReturnsAsChatWithThePersistedId() {
        RuntimeToolRegistry registry = mock(RuntimeToolRegistry.class);
        SkillAuthoringStorageService drafts = mock(SkillAuthoringStorageService.class);
        when(drafts.findSavedConversationDraft(55L, "qa_private_draft")).thenReturn(16L);
        AssistantLoopBinding binding = agent();
        binding.setModuleCode("UNIVERSAL");
        var executor = executor(registry);
        ReflectionTestUtils.setField(executor, "authoringStorage", drafts);
        var first = executor.parseDecision(resolveResponse(registry, "native-discovery/aid-skill-resolve-version",
                "{\"skillCode\":\"qa_private_draft\"}"), binding);
        var repeat = executor.parseDecision(resolveResponse(registry, "native-discovery/aid-skill-resolve-version",
                "{\"skillCode\":\"qa_private_draft\"}"), binding);
        assertEquals("CHAT", first.getAction());
        assertTrue(first.getVisibleText().contains("草稿（编号 16）"));
        assertEquals(first.getDecisionJson(), repeat.getDecisionJson());
    }

    @Test
    void explicitVersionAndApprovedPlanResolveKeepTheOriginalToolPath() {
        RuntimeToolRegistry registry = mock(RuntimeToolRegistry.class);
        SkillAuthoringStorageService drafts = mock(SkillAuthoringStorageService.class);
        AssistantLoopBinding binding = agent();
        binding.setModuleCode("UNIVERSAL");
        var executor = executor(registry);
        ReflectionTestUtils.setField(executor, "authoringStorage", drafts);
        assertEquals("TOOL", executor.parseDecision(resolveResponse(registry, "native-discovery/aid-skill-resolve-version",
                "{\"skillCode\":\"qa_private_draft\",\"versionId\":18}"), binding).getAction());
        assertEquals("TOOL", executor.parseDecision(resolveResponse(registry, "approved-version-lookup",
                "{\"skillCode\":\"qa_private_draft\"}"), binding).getAction());
        verifyNoInteractions(drafts);
    }

    @Test
    void onlyStandaloneDuplicateCreationReturnsTheExistingDraftAsTerminalChat() {
        JSONObject standalone = JSONObject.of("steps", JSONArray.of(step(MASTER, READ), step("save", SAVE, MASTER)));
        assertTrue(NativeHostSkillPrerequisites.isDraftOnlyPlan(standalone));
        standalone.getJSONArray("steps").add(step("other", "aid.canvas.write"));
        assertFalse(NativeHostSkillPrerequisites.isDraftOnlyPlan(standalone));

        RuntimeToolRegistry registry = mock(RuntimeToolRegistry.class);
        SkillAuthoringStorageService drafts = mock(SkillAuthoringStorageService.class);
        when(drafts.findSavedConversationDraft(55L, "qa_private_draft")).thenReturn(16L);
        AssistantLoopBinding binding = agent();
        binding.setModuleCode("UNIVERSAL");
        var executor = executor(registry);
        ReflectionTestUtils.setField(executor, "authoringStorage", drafts);
        var result = toolResponse(registry, SAVE, "save", "{\"skillCode\":\"qa_private_draft\"}");
        assertEquals("TOOL", executor.parseDecision(result, binding).getAction());

        JSONObject archive = JSON.parseObject(result.getNativeToolBindingsJson());
        String alias = archive.getJSONArray("tools").getJSONObject(0).getString("name");
        archive.put(NativeHostSkillPrerequisites.REQUIRED_WRITE, alias);
        archive.put(NativeHostSkillPrerequisites.EXISTING_DRAFT_REPLY, alias);
        result.setNativeToolBindingsJson(archive.toJSONString());
        var reused = executor.parseDecision(result, binding);
        assertTrue(NativeAssistantLoopExecutor.isExistingDraftDecision(reused));
        assertTrue(reused.getVisibleText().contains("草稿（编号 16）"));
        String persistenceKey = AssistantLoopCoordinatorImpl.decisionPersistenceKey(reused);
        assertEquals(64, persistenceKey.length());
        assertEquals(persistenceKey, AssistantLoopCoordinatorImpl.decisionPersistenceKey(
                executor.parseDecision(result, binding)));
    }

    @Test
    void resumesMissingSourceReadDespiteSuccessfulEquivalentModelRead() {
        JSONObject success = JSONObject.of("status", "SUCCEEDED");
        for (String mode : NativeSkillAuthoringContract.SOURCE_BRANCHES.keySet()) {
            String branch = "host_authoring_" + mode + "_v34_0";
            JSONObject plan = JSONObject.of("steps", JSONArray.of(
                    step(MASTER, READ), step(branch, READ, MASTER), step("read-branch", READ),
                    step("save", SAVE, branch, "read-branch")));
            Map<String, JSONObject> prior = Map.of(MASTER, success, "read-branch", success);
            JSONArray bindings = JSONArray.of(tool("master", MASTER, READ), tool("branch", branch, READ),
                    tool("model_read", "read-branch", READ));
            assertEquals("branch", NativeHostSkillPrerequisites.requiredRead(plan, prior, bindings));

            Map<String, JSONObject> done = Map.of(MASTER, success, "read-branch", success, branch, success);
            assertNull(NativeHostSkillPrerequisites.requiredRead(plan, done, bindings));
            assertEquals("draft", NativeHostSkillPrerequisites.remainingDraftWrite(plan, done,
                    JSONArray.of(tool("draft", "save", SAVE))));
        }
    }

    @Test
    void doesNotForceReadForUnrelatedPlanOrSuppressIndependentWork() {
        JSONObject readOnly = JSONObject.of("steps", JSONArray.of(step(MASTER, READ)));
        JSONArray reads = JSONArray.of(tool("master", MASTER, READ));
        assertNull(NativeHostSkillPrerequisites.requiredRead(readOnly, Map.of(), reads));
        JSONObject mixed = JSONObject.of("steps", JSONArray.of(step("save", SAVE), step(MASTER, READ)));
        assertNull(NativeHostSkillPrerequisites.requiredRead(mixed, Map.of(), reads));
        assertNull(NativeHostSkillPrerequisites.remainingDraftWrite(mixed, Map.of(),
                JSONArray.of(tool("draft", "save", SAVE))));
    }

    @Test
    void compilesFixedReadWhenProviderReturnsOnlyTextOrCheckpoint() {
        NativeAssistantLoopExecutor executor = executor();
        JSONObject fixed = tool("read_master", MASTER, READ);
        fixed.getJSONObject("payloadTemplate").put("capabilityInputSchema", readSchema("SKILL.md"));
        AssistantLoopModelResult response = response(fixed, NativeHostSkillPrerequisites.REQUIRED_READ);
        response.setResultJson("本轮无法保存");
        AssistantLoopDecision first = executor.parseDecision(response, agent());
        assertEquals("TOOL", first.getAction());
        assertNull(first.getVisibleText());
        JSONObject arguments = JSON.parseObject(first.getDecisionJson()).getJSONObject("tool").getJSONObject("arguments");
        assertEquals(34L, arguments.getLong("versionId"));
        assertEquals("SKILL.md", arguments.getString("path"));
        assertEquals(NativeSkillAuthoringContract.SKILL_CODE, arguments.getString("skillCode"));

        TextToolCall checkpoint = new TextToolCall();
        checkpoint.setId("provider_checkpoint");
        checkpoint.setName("assistant_checkpoint");
        checkpoint.setArguments("{}");
        TextMessageItem message = new TextMessageItem();
        message.setRole("assistant");
        message.setToolCalls(List.of(checkpoint));
        response.setToolMessage(message);
        assertEquals(first.getDecisionJson(), executor.parseDecision(response, agent()).getDecisionJson());
    }

    @Test
    void rejectsMismatchedFixedPathAndMissingWriteCall() {
        var fixed = tool("read_master", MASTER, READ);
        fixed.getJSONObject("payloadTemplate").put("capabilityInputSchema", readSchema("references/other.md"));
        assertThrows(ServiceException.class, () -> executor().parseDecision(
                response(fixed, NativeHostSkillPrerequisites.REQUIRED_READ), agent()));
        assertThrows(NativeDecisionValidationRejectedException.class, () -> executor().parseDecision(
                response(tool("draft", "save", SAVE), NativeHostSkillPrerequisites.REQUIRED_WRITE), agent()));
    }

    @Test
    void leavesHostReadInCurrentPlanWithoutAddingProviderOrUserMessages() {
        JSONObject fixed = tool("read_master", MASTER, READ);
        fixed.getJSONObject("payloadTemplate").put("capabilityInputSchema", readSchema("SKILL.md"));
        var decision = executor().parseDecision(response(fixed, NativeHostSkillPrerequisites.REQUIRED_READ), agent());
        AidRuntimeRunStep main = execution(100L, "main", "MAIN_AGENT");
        main.setOutputJson(decision.getDecisionJson());
        AidRuntimeRunStep read = execution(101L, MASTER, "TOOL");
        read.setToolCode(READ);
        read.setOutputJson(JSONObject.of("path", "SKILL.md", "content", "verified creative guide").toJSONString());
        TextMessageItem archived = new TextMessageItem();
        archived.setRole("assistant");
        archived.setContent("Provider did not call a tool.");
        List<TextMessageItem> messages = NativeAssistantConversation.exchange(archived, main, List.of(main, read));
        assertTrue(messages.isEmpty());
        assertThrows(ServiceException.class, () -> NativeAssistantConversation.exchange(archived, main, List.of(main)));
        assertNull(archived.getToolCalls());
    }

    private static AidRuntimeRunStep execution(Long id, String step, String kind) {
        AidRuntimeRunStep value = new AidRuntimeRunStep();
        value.setId(id);
        value.setRunId(55L);
        value.setPlanRevision(2L);
        value.setStableStepId(step);
        value.setStepKind(kind);
        value.setStatus("SUCCEEDED");
        value.setAttemptNo(1);
        return value;
    }

    private static NativeAssistantLoopExecutor executor() {
        RuntimeToolRegistry registry = mock(RuntimeToolRegistry.class);
        when(registry.isUnbilledRead(READ)).thenReturn(true);
        return executor(registry);
    }

    private static NativeAssistantLoopExecutor executor(RuntimeToolRegistry registry) {
        AssistantContextLimits limits = mock(AssistantContextLimits.class);
        when(limits.maxReferences()).thenReturn(100);
        DefaultAssistantLoopExecutor validator = new DefaultAssistantLoopExecutor();
        ReflectionTestUtils.setField(validator, "toolRegistry", registry);
        ReflectionTestUtils.setField(validator, "contextLimits", limits);
        return new NativeAssistantLoopExecutor(validator, registry);
    }

    private static AssistantLoopModelResult resolveResponse(RuntimeToolRegistry registry, String step, String args) {
        return toolResponse(registry, SkillRuntimeToolProvider.RESOLVE_VERSION, step, args);
    }

    private static AssistantLoopModelResult toolResponse(RuntimeToolRegistry registry, String resolve,
                                                         String step, String args) {
        String digest = "a".repeat(64);
        when(registry.require(resolve)).thenReturn(new RuntimeToolRegistry.Descriptor(resolve,
                "1.0.0", digest, null, null, null, null, "READ", false, "REQUEST_DIGEST", false,
                "SAFE_READ", List.of()));
        String alias = "tool_" + cn.hutool.crypto.SecureUtil.sha256(
                resolve + "\n1.0.0\n" + digest + "\n" + step).substring(0, 32);
        var result = response(tool(alias, step, resolve), null);
        TextToolCall call = new TextToolCall();
        call.setId("provider_resolve");
        call.setName(alias);
        call.setArguments(args);
        TextMessageItem message = new TextMessageItem();
        message.setRole("assistant");
        message.setToolCalls(List.of(call));
        result.setToolMessage(message);
        return result;
    }

    private static AssistantLoopBinding agent() {
        AssistantLoopBinding value = new AssistantLoopBinding();
        value.setAgentId(1L);
        value.setAgentVersionId(2L);
        value.setVersionCode("test");
        value.setInstruction("Test skill authoring");
        value.setPackageDigest("a".repeat(64));
        value.setProtocolVersion(NativeAssistantLoopExecutor.PROTOCOL_VERSION);
        value.setDefinitionJson(JSONObject.of("responsePolicy", JSONObject.of(
                "nativeToolBindingsSchemaVersion", NativeAssistantBindingPolicy.V11,
                "mode", NativeAssistantLoopExecutor.RESPONSE_MODE, "maxRepairAttempts", 0)).toJSONString());
        return value;
    }

    private static AssistantLoopModelResult response(JSONObject binding, String requiredAction) {
        var result = new AssistantLoopModelResult();
        result.setRunId(55L);
        result.setMediaTaskId(56L);
        result.setObservedRunRevision(16L);
        result.setObservedPlanRevision(2L);
        result.setStatus("SUCCEEDED");
        result.setResultJson("已回复");
        JSONObject archive = JSONObject.of("schemaVersion", NativeAssistantBindingPolicy.V11,
                "protocolVersion", NativeAssistantLoopExecutor.PROTOCOL_VERSION, "runId", "55",
                "observedRunRevision", 16, "observedPlanRevision", 2,
                "tools", JSONArray.of(binding));
        if (requiredAction != null) archive.put(requiredAction, binding.getString("name"));
        result.setNativeToolBindingsJson(archive.toJSONString());
        return result;
    }

    private static JSONObject tool(String name, String id, String code) {
        return JSONObject.of("name", name, "action", "TOOL", "payloadTemplate",
                JSONObject.of("toolCode", code, "stableStepId", id, "contractVersion", "1.0.0",
                        "invocationId", "native:55:2:" + id + ":1", "attemptNo", 1,
                        "operationKind", "READ_ASSISTANT_CONTEXT", "inputArtifactRefs", new JSONArray(),
                        "expectedContextRevisions", new JSONArray()));
    }

    private static JSONObject step(String id, String tool, String... dependencies) {
        return JSONObject.of("stableStepId", id, "executorKind", "TOOL", "bindingCode", tool,
                "dependsOn", new JSONArray(List.of(dependencies)));
    }

    private static JSONObject readSchema(String path) {
        return JSONObject.of("type", "object", "required", JSONArray.of("skillCode", "versionId", "path"),
                "properties", JSONObject.of(
                        "skillCode", owned("string", NativeSkillAuthoringContract.SKILL_CODE),
                        "versionId", owned("integer", 34), "path", owned("string", path)),
                "additionalProperties", false);
    }

    private static JSONObject owned(String type, Object value) {
        return JSONObject.of("type", type, "enum", JSONArray.of(value), "x-host-owned-default", true);
    }
}
