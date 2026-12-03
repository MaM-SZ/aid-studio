package com.aid.model.requestlog;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.aid.common.config.AidAppConfig;
import com.aid.diagnostics.DiagnosticSanitizer;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;

class ModelRequestLogStoreTest {
    @TempDir Path temp;

    @Test
    void defaultOffAndIndexOnlyAfterWholeRedactedFileExists() throws Exception {
        String oldProfile = AidAppConfig.getProfile();
        new AidAppConfig().setProfile(temp.resolve("public").toString());
        Path logs = temp.resolve("private/aid-model-request-logs");
        var jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(String.class))).thenReturn(List.of());
        var store = new ModelRequestLogStore(jdbc, new ObjectMapper(), new DiagnosticSanitizer(null) {
            @Override public Object clean(Object value) { return value; }
        }, logs.toString());
        CountDownLatch indexed = new CountDownLatch(1);
        when(jdbc.update(contains("INSERT INTO aid_model_request_log\n"), any(Object[].class)))
                .thenAnswer(call -> {
                    try (var files = Files.list(logs)) {
                        var current = files.toList();
                        assertEquals(1, current.size());
                        assertTrue(current.get(0).getFileName().toString().endsWith(".json"));
                        String body = Files.readString(current.get(0));
                        assertFalse(body.contains("test-credential"));
                        assertEquals("[已过滤]", new ObjectMapper().readTree(body).path("responseBody").asText());
                    }
                    indexed.countDown();
                    return 1;
                });
        store.start();
        try {
            assertTrue(ModelRequestLogStore.TYPES.stream().noneMatch(store::enabled));
            var log = new ModelRequestLogStore.Record("sample", "test", "image", "submit", null, null,
                    null, Instant.now(), 8, "RESPONDED", Map.of("responseBody", "test-credential"),
                    List.of("test-credential"));
            store.offer(log, 1024);
            assertFalse(Files.exists(logs));
            store.save(new ModelRequestLogStore.Settings(Set.of("image"), 7, 32, false, ""));
            assertFalse(store.enabled("video"));
            store.offer(log, 1024);
            assertTrue(indexed.await(3, TimeUnit.SECONDS), "File and index did not complete");
        } finally {
            store.stop();
            new AidAppConfig().setProfile(oldProfile);
        }
    }

    @Test
    void queueCountsInFlightBytesAndDropsOverflowWithoutWaiting() {
        var queue = new RequestLogQueue<String>(2, 10);
        assertTrue(queue.offer(6, () -> "first"));
        assertTrue(queue.offer(4, () -> "second"));
        var first = queue.poll();
        assertEquals("first", first.value());
        assertFalse(queue.offer(1, () -> "dropped"));
        assertEquals(1, queue.droppedCount());
        queue.complete(first);
        assertTrue(queue.offer(5, () -> "third"));
        assertEquals("second", queue.poll().value());
        assertEquals("third", queue.poll().value());
    }
}
