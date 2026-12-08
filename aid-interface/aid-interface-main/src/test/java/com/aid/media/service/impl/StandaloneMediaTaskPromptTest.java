package com.aid.media.service.impl;

import com.aid.aid.domain.media.AidMediaTask;
import com.aid.aid.mapper.AidMediaTaskMapper;
import com.aid.generation.vo.GenerationTaskView;
import com.aid.common.exception.ServiceException;
import com.aid.media.dto.MediaImageGenerateRequest;
import com.aid.media.dto.MediaVideoGenerateRequest;
import com.aid.media.dto.StandaloneGenerationLabels;
import com.aid.media.reconciliation.MediaSubmissionReconciliationService;
import com.aid.media.service.TaskDispatchService;
import com.aid.media.model.UpstreamVideoTaskStatus;
import com.aid.media.model.VideoTaskRefreshResult;
import com.aid.media.util.MediaTaskPayloadSanitizer;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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
    void completedStandaloneTaskReturnsReplayInputToItsOwner() throws Exception {
        try (var mocks = MockitoAnnotations.openMocks(this)) {
            var task = new AidMediaTask();
            task.setId(42L);
            task.setUserId(7L);
            task.setBizTaskType("GENERIC_GENERATION");
            task.setStatus("FAILED");
            task.setMediaType("VIDEO");
            var request = new MediaVideoGenerateRequest();
            request.setPrompt("resolved prompt");
            request.setImageUrl("https://private.example/source");
            request.setGenerationInput(Map.of("modelName", "original-model", "capabilityCode", "image_to_video",
                    "prompt", "original prompt", "savedWorkId", "9007199254740993", "durationSeconds", 5,
                    "audio", false, "parameters", Map.of("resolution", "720p")));
            String payload = MediaTaskPayloadSanitizer.serializeRequest(request);
            task.setRequestJson(MediaTaskPayloadSanitizer.compactTerminalRequest("VIDEO", "FAILED", payload));
            when(taskMapper.selectOne(any())).thenReturn(task);
            var result = new ObjectMapper().valueToTree(GenerationTaskView.from(service.queryTaskByOwner(42L, 7L)));
            assertEquals("original prompt", result.path("generationInput").path("prompt").asText());
            assertEquals("9007199254740993", result.path("generationInput").path("savedWorkId").textValue());
            assertFalse(result.path("generationInput").path("audio").asBoolean(true));
            assertFalse(result.path("generationInput").has("imageUrl"));
        }
    }

    @Test
    void legacyTasksOnlyReplayWhenTheOriginalInputCanBeRecovered() throws Exception {
        try (var mocks = MockitoAnnotations.openMocks(this)) {
            var task = new AidMediaTask();
            task.setId(42L);
            task.setUserId(7L);
            task.setBizTaskType("GENERIC_GENERATION");
            task.setStatus("FAILED");
            task.setMediaType("IMAGE");
            task.setPrompt("旧提示词");
            task.setRequestJson("""
                    {"modelName":"old-model","capabilityCode":"text_to_image","options":{"aspectRatio":"1:1"}}
                    """);
            when(taskMapper.selectOne(any())).thenReturn(task);
            var mapper = new ObjectMapper();
            assertEquals("旧提示词", mapper.valueToTree(service.queryTaskByOwner(42L, 7L))
                    .path("generationInput").path("prompt").textValue());
            task.setPrompt("图".repeat(4000));
            assertFalse(mapper.valueToTree(service.queryTaskByOwner(42L, 7L)).has("generationInput"));
            task.setPrompt("历史参考图");
            task.setRequestJson("""
                    {"modelName":"old-model","capabilityCode":"image_to_image","options":{"referenceImages":["private-url"]}}
                    """);
            assertFalse(mapper.valueToTree(service.queryTaskByOwner(42L, 7L)).has("generationInput"));
        }
    }

    @Test
    void ownerDetailReturnsOnlyDisplaySettingsFromCompletedStandaloneTasks() throws Exception {
        try (var mocks = MockitoAnnotations.openMocks(this)) {
            var task = new AidMediaTask();
            task.setId(42L);
            task.setUserId(7L);
            task.setBizTaskType("GENERIC_GENERATION");
            task.setStatus("SUCCEEDED");
            when(taskMapper.selectOne(any())).thenReturn(task);
            var mapper = new ObjectMapper();

            task.setMediaType("IMAGE");
            var request = new MediaImageGenerateRequest();
            request.setPrompt("abc");
            request.setSize("2048x2048");
            request.setExpectedImageCount(2);
            request.setOptions(Map.of("aspectRatio", "1:1", "referenceImages", List.of("https://example.test/private")));
            var labels = new StandaloneGenerationLabels();
            labels.setModelLabel("模型名称");
            labels.setQuality("2K");
            labels.setStyle("写实");
            labels.setCamera("特写");
            request.setGenerationLabels(labels);
            task.setRequestJson(MediaTaskPayloadSanitizer.compactTerminalRequest("IMAGE", "SUCCEEDED",
                    MediaTaskPayloadSanitizer.serializeRequest(request)));
            var image = mapper.valueToTree(GenerationTaskView.from(service.queryTaskByOwner(42L, 7L)));
            assertEquals(mapper.readTree("""
                    {"aspectRatio":"1:1","quality":"2K","imageCount":2,"modelLabel":"模型名称","style":"写实","camera":"特写"}
                    """), image.path("generationSettings"));

            task.setMediaType("VIDEO");
            task.setRequestJson("""
                    {"aspectRatio":"9:16","durationSeconds":-1,"audio":false,"options":{"resolution":"720p","motion":"推镜"}}
                    """);
            var video = mapper.valueToTree(GenerationTaskView.from(service.queryTaskByOwner(42L, 7L)));
            assertEquals(mapper.readTree("""
                    {"aspectRatio":"9:16","quality":"720p","durationSeconds":-1,"audio":false,"camera":"推镜"}
                    """), video.path("generationSettings"));

            task.setRequestJson("not JSON");
            assertFalse(mapper.valueToTree(GenerationTaskView.from(service.queryTaskByOwner(42L, 7L))).has("generationSettings"));
        }
    }

    @Test
    void ownerDetailReturnsSavedPromptAndCreationTimeForImageAndVideo() throws Exception {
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
                task.setCreateTime(java.sql.Timestamp.valueOf("2026-12-05 23:15:01"));
                task.setUpdateTime(java.sql.Timestamp.valueOf("2026-12-05 23:18:02"));
                when(taskMapper.selectOne(any())).thenReturn(task);

                var view = GenerationTaskView.from(service.queryTaskByOwner(42L, 7L));
                var result = new ObjectMapper().valueToTree(view);
                assertEquals(prompt, result.path("prompt").asText());
                assertEquals("2026-12-05 23:15:01", result.path("createTime").asText());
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
