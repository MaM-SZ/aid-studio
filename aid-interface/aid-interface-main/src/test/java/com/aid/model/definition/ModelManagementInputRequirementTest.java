package com.aid.model.definition;

import com.aid.aid.domain.AidAiModel;
import com.aid.aid.domain.model.ModelCapabilityDefinition;
import com.aid.aid.domain.model.ModelProtocolBinding;
import java.util.List;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ModelManagementInputRequirementTest {
    @Test
    void mixedImageCapabilitiesOverrideLegacyMinimumOnlyForModelSummary() {
        var row = new AidAiModel();
        row.setModelType("image");
        row.setGenerateMode("image_to_image");
        row.setSupportsImageInput(true);
        row.setCapabilityJson("{\"minReferenceImages\":1}");
        var generation = capability("text_to_image");
        var edit = capability("image_edit");

        assertEquals("image_optional", ModelManagementQueryService.inputRequirement(row, List.of(generation, edit)));
        assertEquals("text_only", ModelManagementQueryService.inputRequirement(row, List.of(generation)));
        assertEquals("image_required", ModelManagementQueryService.inputRequirement(row, List.of(edit)));
        assertEquals("image_required", ModelManagementQueryService.inputRequirement(row, List.of()));

        generation.getBindings().get(0).setEnabled(false);
        assertEquals("image_required", ModelManagementQueryService.inputRequirement(row, List.of(generation, edit)));
    }

    private static ModelCapabilityDefinition capability(String mode) {
        var definition = new ModelCapabilityDefinition();
        definition.setGenerateMode(mode);
        var binding = new ModelProtocolBinding();
        binding.setEnabled(true);
        definition.setBindings(List.of(binding));
        return definition;
    }
}
