package com.aid.media.service.impl;

import com.aid.aid.domain.media.AidMediaTask;
import com.aid.aid.mapper.AidMediaTaskMapper;
import com.aid.generation.vo.GenerationTaskView;
import com.aid.common.exception.ServiceException;
import com.aid.media.reconciliation.MediaSubmissionReconciliationService;
import com.aid.media.service.TaskDispatchService;
import com.aid.media.model.UpstreamVideoTaskStatus;
import com.aid.media.model.VideoTaskRefreshResult;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

class StandaloneMediaTaskPromptTest {
    @Mock
    private AidMediaTaskMapper taskMapper;
    @Mock
    private com.aid.aid.mapper.AidMediaResultMapper resultMapper;
    @Mock
    private MediaSubmissionReconciliationService reconciliation;
    @Mock
    private TaskDispatchService dispatch;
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

    @Test
    void refreshesAnAcceptedStandaloneVideoOnlyWhenLocalQueryFailureIsProven() throws Exception {
        try (var mocks = MockitoAnnotations.openMocks(this)) {
            var task = new AidMediaTask();
            task.setId(42L);
            task.setUserId(7L);
            task.setBizTaskType("GENERIC_GENERATION");
            task.setMediaType("VIDEO");
            task.setStatus("FAILED");
            task.setProviderTaskId("256373165");
            when(taskMapper.selectOne(any())).thenReturn(null);
            assertThrows(ServiceException.class, () -> service.refreshStandaloneVideoStatus(42L, 8L));
            when(taskMapper.selectOne(any())).thenReturn(task);
            assertThrows(ServiceException.class, () -> service.refreshStandaloneVideoStatus(42L, 7L));
            verifyNoInteractions(dispatch);

            when(reconciliation.hasLocalUpstreamQueryFailure(task)).thenReturn(true);
            var result = new VideoTaskRefreshResult(UpstreamVideoTaskStatus.SUCCEEDED, "https://media.example.test/video.mp4");
            when(dispatch.readVideoProviderStatus(task)).thenReturn(result);
            assertEquals(result, service.refreshStandaloneVideoStatus(42L, 7L));
            assertEquals("FAILED", task.getStatus());
        }
    }
}
