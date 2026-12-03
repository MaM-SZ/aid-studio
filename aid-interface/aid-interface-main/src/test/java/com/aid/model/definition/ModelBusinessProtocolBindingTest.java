package com.aid.model.definition;

import com.aid.aid.domain.AidAiBusinessModelBinding;
import com.aid.aid.domain.AidAiModelCapability;
import com.aid.aid.domain.AidAiModelFuncConfig;
import com.aid.aid.domain.model.ModelCapabilityDefinition;
import com.aid.aid.domain.model.ModelProtocolBinding;
import com.aid.aid.mapper.AidAiBusinessModelBindingMapper;
import com.aid.aid.mapper.AidAiModelCapabilityMapper;
import com.aid.aid.service.IAidAiModelFuncConfigService;
import com.aid.aid.service.IAidAiModelService;
import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.dto.MediaImageGenerateRequest;
import com.aid.media.util.ModelInputCapabilityValidator;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ModelBusinessProtocolBindingTest {
    @Test
    void sideBySideBusinessEntriesKeepTheirOriginalProtocolAndSku() {
        var defaults = mock(ModelBusinessBindingService.class);
        var resolver = new ModelInvocationResolver(mock(ModelDefinitionService.class), defaults);
        var definition = new ModelCapabilityDefinition();
        definition.setCode("video_edit");
        definition.setEnabled(true);
        definition.setDefaultCapability(true);
        definition.setBindings(List.of(route("main", true), route("subject", false)));

        var config = new AiModelConfigVo();
        config.setId(14L);
        config.setResolvedCapabilities(List.of(definition));
        when(defaults.forFunction("canvas.video.subject_edit"))
                .thenReturn(List.of(binding("subject")));
        when(defaults.forFunction("canvas.video.reshoot"))
                .thenReturn(List.of(binding("main")));

        resolver.selectBusinessBinding(config, "canvas.video.subject_edit", "video_edit");
        assertEquals("/v1/subject", config.getApiSuffix());
        assertEquals("subject", config.getBindingCode());
        assertEquals("subject", config.getProtocol());
        assertNull(config.getBusinessDefaultsJson());

        resolver.selectBusinessBinding(config, "canvas.video.reshoot", "video_edit");
        assertEquals("/v1/main", config.getApiSuffix());
        assertEquals("main", config.getProtocol());
    }

    @Test
    void imageUpscaleUsesExplicitPixelResolutionAsTheRequiredSize() {
        var definition = new ModelCapabilityDefinition();
        definition.setGenerateMode("image_upscale");
        var size = new com.aid.aid.domain.model.ModelParameter();
        size.setName("size");
        definition.setParameters(List.of(size));
        var values = new java.util.LinkedHashMap<String, Object>();
        values.put("options", java.util.Map.of("resolution", "1280x720"));
        ModelRequestParameters.normalizeAliases("image", definition, values);
        assertEquals("1280x720", values.get("size"));
    }

    @Test
    void imageUpscaleAcceptsMatchingCustomDimensionsWithoutEnablingPresets() {
        var config = new AiModelConfigVo();
        config.setGenerateMode("image_upscale");
        config.setSupportsSizePreset(false);
        config.setCapabilityJson("{\"allowCustomWH\":true}");
        var request = new MediaImageGenerateRequest();
        request.setReferenceImageUrl("https://example.com/source.png");
        request.setSize("1280x720");
        request.setOptions(Map.of("resolution", "1280x720"));
        assertDoesNotThrow(() -> ModelInputCapabilityValidator.normalizeAndValidateImage(config, request));

        request.setOptions(Map.of("resolution", "720p"));
        assertThrows(RuntimeException.class,
                () -> ModelInputCapabilityValidator.normalizeAndValidateImage(config, request));
    }

    @Test
    void editingThePoolRetainsTheSavedProtocolWithoutTreatingItAsAModelParameter() {
        var stored = mock(AidAiBusinessModelBindingMapper.class);
        var capabilities = mock(AidAiModelCapabilityMapper.class);
        var functions = mock(IAidAiModelFuncConfigService.class);
        var reconciler = new ModelFunctionBindingReconciler(stored, capabilities, functions, mock(IAidAiModelService.class));
        var existing = binding("legacy");
        existing.setDefaultCapability(true);
        when(stored.selectList(any())).thenReturn(List.of(existing));
        var definition = new AidAiModelCapability();
        definition.setDefinitionJson("{\"code\":\"video_edit\",\"enabled\":true}");
        when(capabilities.selectList(any())).thenReturn(List.of(definition));
        var pool = new AidAiModelFuncConfig();
        pool.setId(6L);
        pool.setFuncCode("canvas.video.subject_edit");
        pool.setModelIds("[14]");
        when(functions.getById(6L)).thenReturn(pool);

        reconciler.reconcile(pool, "operator");

        var saved = ArgumentCaptor.forClass(AidAiBusinessModelBinding.class);
        verify(stored).insert(saved.capture());
        assertEquals("legacy", ModelBusinessBindingService.protocolBinding(saved.getValue().getDefaultsJson()));
        assertNull(ModelBusinessBindingService.parameterDefaults(saved.getValue().getDefaultsJson()));
    }

    private static ModelProtocolBinding route(String code, boolean defaultRoute) {
        var route = new ModelProtocolBinding();
        route.setCode(code);
        route.setProtocol(code);
        route.setEnabled(true);
        route.setDefaultBinding(defaultRoute);
        route.setApiSuffix("/v1/" + code);
        return route;
    }

    private static AidAiBusinessModelBinding binding(String route) {
        var binding = new AidAiBusinessModelBinding();
        binding.setModelId(14L);
        binding.setCapabilityCode("video_edit");
        binding.setDefaultsJson(ModelBusinessBindingService.withProtocolBinding(null, route));
        return binding;
    }
}
