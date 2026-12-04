package com.aid.media.service.impl;

import com.aid.aid.domain.media.AidMediaTask;
import com.aid.aid.mapper.AidMediaTaskMapper;
import com.aid.generation.vo.GenerationTaskView;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

class StandaloneMediaTaskPromptTest {
    @Mock
    private AidMediaTaskMapper taskMapper;
    @Mock
    private com.aid.aid.mapper.AidMediaResultMapper resultMapper;
    @InjectMocks
    private MediaGenerationServiceImpl service;

    @Test
    void ownerDetailReturnsSavedPromptBeyondTheListPreviewForImageAndVideo() throws Exception {
        try (var mocks = MockitoAnnotations.openMocks(this)) {
            String prompt = "保留换行和长提示词\n".repeat(30);
            for (String mediaType : new String[]{"IMAGE", "VIDEO"}) {
                var task = new AidMediaTask();
                task.setId(42L);
                task.setUserId(7L);
                task.setBizTaskType("GENERIC_GENERATION");
                task.setMediaType(mediaType);
                task.setStatus("SUCCEEDED");
                task.setOssUrl("/generated/result");
                task.setPrompt(prompt);
                when(taskMapper.selectOne(any())).thenReturn(task);

                var view = GenerationTaskView.from(service.queryTaskByOwner(42L, 7L));
                assertEquals(prompt, new ObjectMapper().valueToTree(view).path("prompt").asText());
            }
        }
    }
}
