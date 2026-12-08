package com.aid.model.controller;

import com.aid.common.annotation.Anonymous;
import com.aid.common.core.domain.AjaxResult;
import com.aid.model.dto.AiModelListRequest;
import com.aid.model.service.IAiModelBusinessService;
import com.aid.model.util.AiModelClientDisplaySorter;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/public/model")
@RequiredArgsConstructor
public class PublicAiModelController
{
    private final IAiModelBusinessService aiModelBusinessService;

    @Anonymous
    @PostMapping("/list")
    public AjaxResult list(@Valid @RequestBody ModelListRequest request)
    {
        var filter = new AiModelListRequest();
        filter.setModelType(request.modelType());
        filter.setGenerateMode("text_to_" + request.modelType());
        var models = AiModelClientDisplaySorter.sortedModels(aiModelBusinessService.listAvailableModels(filter));
        return AjaxResult.success(models.stream()
                .map(model -> new ModelPreview(model.getModelName(), model.getModelLogo(),
                        model.getProviderName(), model.getProviderLogo()))
                .toList());
    }

    public record ModelListRequest(@NotBlank @Pattern(regexp = "image|video") String modelType) {}

    public record ModelPreview(String modelName, String modelLogo, String providerName, String providerLogo) {}
}
