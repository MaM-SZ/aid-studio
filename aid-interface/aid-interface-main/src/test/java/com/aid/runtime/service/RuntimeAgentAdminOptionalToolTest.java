package com.aid.runtime.service;

import com.aid.runtime.assistant.AssistantModuleExtension;
import com.aid.runtime.assistant.AssistantModuleExtensionRegistry;
import com.aid.runtime.domain.AidRuntimeAgent;
import com.aid.runtime.dto.RuntimeAgentRequests;
import com.aid.runtime.dto.RuntimeAgentViews;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class RuntimeAgentAdminOptionalToolTest
{
    private static final String SCENE_AGENT = "previz_3dbox_agent";
    private static final String OPTIONAL_TOOL = "aid.previz.resource-read";
    private static final String REQUIRED_TOOL = "aid.previz.build-scoped";
    private static final String SCHEMA_DIGEST = "a".repeat(64);

    @Mock
    private RuntimeToolRegistry tools;

    @InjectMocks
    private RuntimeAgentAdminService service;

    @BeforeEach
    void registerSceneModule()
    {
        AssistantModuleExtension module = new AssistantModuleExtension()
        {
            @Override public String moduleCode() { return "PREVIZ_3DBOX"; }
            @Override public String agentCode() { return SCENE_AGENT; }
            @Override public Set<String> optionalDiscoveryToolCodes() { return Set.of(OPTIONAL_TOOL); }
        };
        ReflectionTestUtils.setField(service, "moduleRegistry", new AssistantModuleExtensionRegistry(List.of(module)));
    }

    @Test
    void storedSceneVersionRemainsAvailableWhenOptionalProviderIsDisabled()
    {
        assertTrue(errors(agent(SCENE_AGENT), binding(OPTIONAL_TOOL)).isEmpty());
    }

    @Test
    void missingRequiredToolStillBlocksStoredVersion()
    {
        assertEquals(List.of("Tool未在服务端注册"), errors(agent(SCENE_AGENT), binding(REQUIRED_TOOL)));
    }

    @Test
    void optionalToolExceptionIsScopedToItsModuleAgent()
    {
        assertEquals(List.of("Tool未在服务端注册"), errors(agent("universal_canvas_agent"), binding(OPTIONAL_TOOL)));
    }

    @Test
    void draftCannotPinAnUnregisteredTool()
    {
        assertEquals(List.of("Tool未在服务端注册"), errors(null, binding(OPTIONAL_TOOL)));
    }

    @Test
    void registeredOptionalToolStillRequiresItsExactContractDigest()
    {
        RuntimeToolRegistry.Descriptor registered = new RuntimeToolRegistry.Descriptor(
                OPTIONAL_TOOL, "1.0.0", "b".repeat(64), "Reference material", "",
                "{}", "{}", "READ", false, "READ_ONLY", false, "NONE", List.of());
        when(tools.supports(OPTIONAL_TOOL)).thenReturn(true);
        when(tools.require(OPTIONAL_TOOL)).thenReturn(registered);
        assertEquals(List.of("Tool契约版本或Schema摘要已变化"), errors(agent(SCENE_AGENT), binding(OPTIONAL_TOOL)));

        RuntimeAgentRequests.ToolBinding matching = binding(OPTIONAL_TOOL);
        matching.setSchemaDigest(registered.schemaDigest());
        assertTrue(errors(agent(SCENE_AGENT), matching).isEmpty());
    }

    @Test
    void optionalBindingsMustStillBeWellFormedAndUnique()
    {
        RuntimeAgentRequests.ToolBinding invalid = binding(OPTIONAL_TOOL);
        invalid.setSchemaDigest("invalid");
        assertEquals(List.of("Tool Schema摘要无效"), errors(agent(SCENE_AGENT), invalid));
        assertEquals(List.of("同一Tool不能重复绑定"), errors(agent(SCENE_AGENT), binding(OPTIONAL_TOOL), binding(OPTIONAL_TOOL)));
    }

    private List<String> errors(AidRuntimeAgent storedAgent, RuntimeAgentRequests.ToolBinding... bindings)
    {
        RuntimeAgentRequests.DraftPayload request = new RuntimeAgentRequests.DraftPayload();
        request.setToolBindings(List.of(bindings));
        List<RuntimeAgentViews.Issue> errors = new ArrayList<>();
        ReflectionTestUtils.invokeMethod(service, "validateTools", request, errors, storedAgent);
        return errors.stream().map(RuntimeAgentViews.Issue::message).toList();
    }

    private static AidRuntimeAgent agent(String code)
    {
        AidRuntimeAgent agent = new AidRuntimeAgent();
        agent.setAgentCode(code);
        return agent;
    }

    private static RuntimeAgentRequests.ToolBinding binding(String code)
    {
        RuntimeAgentRequests.ToolBinding binding = new RuntimeAgentRequests.ToolBinding();
        binding.setToolCode(code);
        binding.setContractVersion("1.0.0");
        binding.setSchemaDigest(SCHEMA_DIGEST);
        return binding;
    }
}
