package com.aid.config.test.tester;

import java.io.ByteArrayInputStream;
import java.io.UncheckedIOException;
import java.net.SocketTimeoutException;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;

import com.aid.common.config.test.ConfigTestResult;
import com.qcloud.cos.exception.CosServiceException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

class OssConnectivityTesterTest {

    private final OssConnectivityTester tester = new OssConnectivityTester();

    @Test
    void downloadsAndChecksTheContentBeforeDeleting() {
        List<String> actions = new ArrayList<>();
        ConfigTestResult result = tester.probeCloudObject("COS", "qa/__aid_probe__/sample.bin",
                () -> actions.add("put"),
                () -> {
                    actions.add("get");
                    return new ByteArrayInputStream(new byte[1024]);
                },
                () -> actions.add("delete"));
        assertTrue(result.isSuccess());
        assertEquals("cos", result.getProvider());
        assertEquals(List.of("put", "get", "delete"), actions);
    }

    @Test
    void rejectedUploadReturnsSafeDiagnosticsWithoutReadingOrDeleting() {
        CosServiceException denied = denied();
        ConfigTestResult result = tester.probeCloudObject("COS", "qa/__aid_probe__/sample.bin",
                () -> { throw denied; },
                () -> fail("读取不应执行"),
                () -> fail("明确拒绝上传后不应执行清理"));
        assertFalse(result.isSuccess());
        assertTrue(result.getMessage().contains("上传失败"));
        assertTrue(result.getDetails().contains("code=AccessDenied; requestId=request-123; status=403"));
        assertFalse(result.getDetails().contains("internal-message"));
    }

    @Test
    void readMismatchIsReportedEvenIfCleanupAlsoFails() {
        ConfigTestResult result = tester.probeCloudObject("OSS", "qa/__aid_probe__/sample.bin",
                () -> {},
                () -> new ByteArrayInputStream(new byte[1025]),
                () -> { throw denied(); });
        assertFalse(result.isSuccess());
        assertTrue(result.getMessage().contains("内容校验不一致"));
        assertTrue(result.getMessage().contains("清理也失败"));
        assertTrue(result.getDetails().contains("stage=download"));
        assertTrue(result.getDetails().contains("stage=cleanup"));
    }

    @Test
    void aTimedOutReadStillDeletesTheProbe() {
        List<String> actions = new ArrayList<>();
        ConfigTestResult result = tester.probeCloudObject("COS", "qa/__aid_probe__/sample.bin", () -> {},
                () -> { throw new UncheckedIOException(new SocketTimeoutException()); },
                () -> actions.add("delete"));
        assertFalse(result.isSuccess());
        assertTrue(result.getMessage().contains("读取失败"));
        assertEquals(List.of("delete"), actions);
    }

    @Test
    void cleanupFailureAfterSuccessfulReadIsExplicit() {
        ConfigTestResult result = tester.probeCloudObject("COS", "qa/__aid_probe__/sample.bin", () -> {},
                () -> new ByteArrayInputStream(new byte[1024]),
                () -> { throw denied(); });
        assertFalse(result.isSuccess());
        assertTrue(result.getMessage().contains("上传与读取通过，探测文件清理失败"));
    }

    private CosServiceException denied() {
        CosServiceException exception = new CosServiceException("internal-message");
        exception.setErrorCode("AccessDenied");
        exception.setRequestId("request-123");
        exception.setStatusCode(403);
        return exception;
    }
}
