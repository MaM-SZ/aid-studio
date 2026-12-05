package com.aid.media.service.impl;

import com.aid.aid.domain.media.AidMediaTask;
import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.provider.ProviderTaskResult;
import com.aid.media.provider.VideoProviderClient;
import com.aid.media.service.TaskCompletionService;
import com.aid.model.definition.ModelTaskConfigurationResolver;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class StandaloneVideoRefreshResultTest {
    private final AidMediaTask task = new AidMediaTask();
    private final AiModelConfigVo config = new AiModelConfigVo();
    private final TaskCompletionService completion = mock(TaskCompletionService.class);
    private final VideoProviderClient client = mock(VideoProviderClient.class);
    private final RLock lock = mock(RLock.class);
    private final TaskDispatchServiceImpl dispatch = new TaskDispatchServiceImpl(
            null, null, completion, List.of(), List.of(client), List.of(), List.of(), null, null);
    private final ObjectMapper json = new ObjectMapper();

    @BeforeEach
    void prepareInterruptedTask() {
        task.setId(42L);
        task.setStatus("FAILED");
        task.setMediaType("VIDEO");
        task.setProtocol("seedance-video");
        task.setProviderTaskId("video-original");
        var configurations = mock(ModelTaskConfigurationResolver.class);
        var locks = mock(RedissonClient.class);
        when(configurations.resolveForQuery(task)).thenReturn(config);
        when(client.supportsProtocol(task.getProtocol())).thenReturn(true);
        when(locks.getLock("aid:media:upstream-query:42")).thenReturn(lock);
        when(lock.tryLock()).thenReturn(true);
        ReflectionTestUtils.setField(dispatch, "taskConfigurationResolver", configurations);
        ReflectionTestUtils.setField(dispatch, "queryLocks", locks);
    }

    @Test
    void returnsOnlyTheConfirmedPlayableResultWithoutCompletingOrResubmittingTheTask() {
        String videoUrl = "https://media.example.test/recovered.mp4?signature=test";
        givenProviderResult(videoUrl, true);

        JsonNode response = json.valueToTree(dispatch.readVideoProviderStatus(task));

        assertEquals("SUCCEEDED", response.path("status").asText());
        assertEquals(videoUrl, response.path("videoUrl").asText());
        assertEquals(2, response.size());
        assertEquals("FAILED", task.getStatus());
        verify(client).query(config, "video-original");
        verify(client, never()).submit(any(), any());
        verifyNoInteractions(completion);
        verify(lock).unlock();
    }

    @Test
    void returnsNoVideoWhenUrlIsMissingUnsafeOrNotTerminal() {
        givenProviderResult(null, true);
        assertUnavailable("UNKNOWN");
        givenProviderResult("javascript:invalid", true);
        assertUnavailable("UNKNOWN");
        givenProviderResult("https://media.example.test/unconfirmed.mp4", false);
        assertUnavailable("PROCESSING");
    }

    private void givenProviderResult(String url, boolean terminal) {
        when(client.query(config, task.getProviderTaskId())).thenReturn(ProviderTaskResult.builder()
                .querySuccessful(true).terminalConfirmed(terminal).status("SUCCEEDED").resultUrl(url)
                .rawResponse("provider payload").build());
    }

    private void assertUnavailable(String status) {
        JsonNode response = json.valueToTree(dispatch.readVideoProviderStatus(task));
        assertEquals(status, response.path("status").asText());
        assertTrue(response.path("videoUrl").isNull() || response.path("videoUrl").isMissingNode());
    }
}
