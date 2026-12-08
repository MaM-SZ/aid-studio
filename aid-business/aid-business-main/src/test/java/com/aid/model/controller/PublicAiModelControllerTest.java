package com.aid.model.controller;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.aid.common.annotation.Anonymous;
import com.aid.common.utils.MessageUtils;
import com.aid.model.dto.AiModelListRequest;
import com.aid.model.service.IAiModelBusinessService;
import com.aid.model.vo.AiModelVO;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class PublicAiModelControllerTest
{
    private final IAiModelBusinessService models = mock(IAiModelBusinessService.class);
    private final PublicAiModelController controller = new PublicAiModelController(models);
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).build();

    @ParameterizedTest
    @ValueSource(strings = {"image", "video"})
    void exposesOnlyPreviewFieldsForTheRequestedTextToMediaCapability(String type) throws Exception
    {
        var model = new AiModelVO();
        model.setModelName("Example");
        model.setProviderName("Example provider");
        model.setModelCode("internal-model-code");
        when(models.listAvailableModels(any(AiModelListRequest.class))).thenAnswer(call -> {
            AiModelListRequest request = call.getArgument(0);
            assertEquals(type, request.getModelType());
            assertEquals("text_to_" + type, request.getGenerateMode());
            return List.of(model);
        });
        try (var messages = mockStatic(MessageUtils.class))
        {
            messages.when(() -> MessageUtils.messageInDefaultLocale("operation.success")).thenReturn("Success");
            mvc.perform(post("/api/public/model/list").contentType(MediaType.APPLICATION_JSON)
                            .content("{\"modelType\":\"" + type + "\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(200))
                    .andExpect(jsonPath("$.data[0].modelName").value("Example"))
                    .andExpect(jsonPath("$.data[0].providerName").value("Example provider"))
                    .andExpect(jsonPath("$.data[0].modelCode").doesNotExist())
                    .andExpect(jsonPath("$.data[0].parameterSchema").doesNotExist());
        }
        assertNotNull(PublicAiModelController.class.getMethod("list", PublicAiModelController.ModelListRequest.class)
                .getAnnotation(Anonymous.class));
    }

    @Test
    void rejectsModelTypesOutsideThePublicCatalog() throws Exception
    {
        mvc.perform(post("/api/public/model/list").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"modelType\":\"text\"}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(models);
    }
}
