package com.aid.common.error;

import com.aid.aid.domain.AidProviderErrorRule;
import com.aid.billing.error.BillingBalanceErrors;
import com.aid.common.error.rule.AidErrorLogService;
import com.aid.common.error.rule.ErrorRuleCache;
import com.aid.common.error.rule.ErrorRuleEngine;
import com.aid.media.provider.ProviderSubmissionFailures;
import com.aid.media.provider.ProviderTaskResult;
import com.aid.media.service.impl.TaskCompletionServiceImpl;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ProviderBalancePresentationTest {
    private static final String MODEL = "yux8-seedance-2-0-fast";
    private static final String SAFE_MESSAGE = "当前模型暂不可用，请稍后重试或更换模型";
    private ErrorNormalizer previousNormalizer;

    @BeforeEach
    void installLegacyKeywordRule() {
        previousNormalizer = (ErrorNormalizer) ReflectionTestUtils.getField(ErrorNormalizer.class, "INSTANCE");
        AidProviderErrorRule rule = new AidProviderErrorRule();
        rule.setId(11L);
        rule.setEnabled(1);
        rule.setMatchType("KEYWORD");
        rule.setMatchPattern("余额不足");
        rule.setErrorCode(TaskErrorCode.USER_BALANCE_NOT_ENOUGH.name());
        ErrorRuleCache cache = mock(ErrorRuleCache.class);
        when(cache.findEffective(null, MODEL)).thenReturn(List.of(rule));
        new ErrorNormalizer(cache, new ErrorRuleEngine(), mock(AidErrorLogService.class),
                mock(ErrorProviderResolver.class), null).init();
    }

    @AfterEach
    void restoreNormalizer() {
        ReflectionTestUtils.setField(ErrorNormalizer.class, "INSTANCE", previousNormalizer);
    }

    @Test
    void overdueProviderSubmissionKeepsDiagnosticsAndReturnsSafeSnapshot() {
        var receipt = ProviderSubmissionFailures.httpResponse(403,
                "{\"error\":{\"code\":\"AccountOverdueError\",\"message\":\"余额不足\"}}", MODEL);

        assertEquals("PROVIDER_REQUEST_REJECTED", receipt.getConfirmedFailureCode());
        assertEquals("HTTP 403: AccountOverdueError: 余额不足", receipt.getSubmissionErrorMessage());
        TaskErrorResult error = TaskErrorSnapshot.read(receipt.getErrorDetailJson());
        assertNotNull(error);
        assertEquals(TaskErrorCode.MERCHANT_QUOTA_EXHAUSTED.name(), error.getErrorCode());
        assertEquals(SAFE_MESSAGE, error.getUserMessage());
        assertEquals("MERCHANT", error.getRechargeOwner());
    }

    @Test
    void historicalQueryErrorUsesCurrentPublicWording() {
        TaskErrorResult error = TaskErrorSnapshot.read("""
                {"errorCode":"UPSTREAM_QUERY_NOT_FOUND","userMessage":"上游查询接口不存在或任务已失效，请联系管理员"}
                """);
        assertNotNull(error);
        assertEquals(TaskErrorCode.UPSTREAM_QUERY_NOT_FOUND.name(), error.getErrorCode());
        assertEquals("暂时无法查询任务状态，任务可能已失效", error.getUserMessage());
    }

    @Test
    void plainProviderBalanceMessageCannotBecomeAUserRechargeRequest() {
        var receipt = ProviderSubmissionFailures.httpResponse(403, "{\"message\":\"余额不足\"}", MODEL);

        TaskErrorResult error = TaskErrorSnapshot.read(receipt.getErrorDetailJson());
        assertNotNull(error);
        assertEquals(SAFE_MESSAGE, error.getUserMessage());
        assertEquals("MERCHANT", error.getRechargeOwner());
    }

    @Test
    void oldConfirmedReceiptAlsoUsesSafeMessageWhenReplayed() {
        var receipt = ProviderSubmissionFailures.httpResponse(403,
                "{\"error\":{\"code\":\"AccountOverdueError\",\"message\":\"余额不足\"}}", MODEL);
        receipt.setErrorDetailJson(TaskErrorSnapshot.write(TaskErrorResult.of(TaskErrorCode.USER_BALANCE_NOT_ENOUGH)));

        ProviderTaskResult result = ReflectionTestUtils.invokeMethod(
                TaskCompletionServiceImpl.class, "submissionFailureResult", receipt);
        assertNotNull(result);
        assertEquals(TaskErrorCode.MERCHANT_QUOTA_EXHAUSTED.name(), result.getTaskError().getErrorCode());
        assertEquals(SAFE_MESSAGE, result.getTaskError().getUserMessage());
    }

    @Test
    void genuineWalletFailuresStillTellTheUserAboutTheirBalance() {
        var prehold = ErrorNormalizer.normalize(new IllegalStateException(BillingBalanceErrors.preholdNotEnough()));
        var debit = ErrorNormalizer.normalize(BillingBalanceErrors.balanceNotEnough());

        assertEquals(TaskErrorCode.USER_PREHOLD_BALANCE_NOT_ENOUGH.name(), prehold.getErrorCode());
        assertEquals(TaskErrorCode.USER_BALANCE_NOT_ENOUGH.name(), debit.getErrorCode());
        for (var error : List.of(prehold, debit)) {
            assertTrue(error.isNeedRecharge());
            assertEquals("USER", error.getRechargeOwner());
            assertEquals("账户余额不足", error.getUserMessage());
        }
    }
}
