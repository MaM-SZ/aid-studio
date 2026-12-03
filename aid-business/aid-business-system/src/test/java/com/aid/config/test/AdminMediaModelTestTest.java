package com.aid.config.test;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.aid.billing.dto.BillingCalcResult;
import com.aid.billing.service.BillingPreHoldCalculationService;
import com.aid.common.aid.oss.util.MediaUrlResolver;
import com.aid.common.utils.SecurityUtils;
import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.dto.MediaImageGenerateRequest;
import com.aid.media.dto.PreparedMediaBillingInput;
import com.aid.media.provider.ImageProviderClient;
import com.aid.media.provider.ProviderSubmitResult;
import com.aid.media.service.MediaBillingQuotePreparer;
import com.aid.service.IAiModelConfigService;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class AdminMediaModelTestTest {
    @Test
    void previewDoesNotGenerateAndConfirmationIsSingleUse() {
        var configs = mock(IAiModelConfigService.class);
        var quote = mock(MediaBillingQuotePreparer.class);
        var billing = mock(BillingPreHoldCalculationService.class);
        var urls = mock(MediaUrlResolver.class);
        var image = mock(ImageProviderClient.class);
        var config = new AiModelConfigVo();
        config.setId(2L);
        config.setModelCode("sample");
        config.setProtocol("test");
        config.setBaseUrl("https://provider.example");
        config.setApiKey("fixture");
        config.setCapabilityJson("{\"sizeOptions\":[\"2048x2048\",\"512x512\",\"1024x1024\"]}");
        when(configs.selectForAdminTest(2L, null)).thenReturn(config);
        when(quote.prepareImageBilling(any(), eq(config))).thenReturn(new PreparedMediaBillingInput(config, null));
        when(image.supportsProtocol("test")).thenReturn(true);
        var price = new BillingCalcResult();
        price.setMatched(true);
        price.setAmount(new BigDecimal("1.25"));
        when(billing.calculate(config, null)).thenReturn(price);
        String resultUrl = "https://provider.example/result.png";
        when(image.submit(eq(config), any())).thenReturn(ProviderSubmitResult.builder().directUrl(resultUrl).build());
        when(urls.toFullUrl(resultUrl)).thenReturn(resultUrl);

        var tests = new AdminMediaModelTest(configs, quote, billing, urls, List.of(image), List.of());
        try (var security = mockStatic(SecurityUtils.class)) {
            security.when(SecurityUtils::getUserId).thenReturn(11L);
            var initial = tests.execute(2L, "image", Map.of());
            assertEquals("confirmation", initial.getMediaStatus());
            assertEquals(new BigDecimal("1.25"), initial.getEstimatedCredits());
            assertEquals("512x512 · 1 张", initial.getTestSpec());
            verify(image, never()).submit(any(), any());
            var confirmation = Map.<String, Object>of("confirmationToken", initial.getConfirmationToken());
            security.when(SecurityUtils::getUserId).thenReturn(12L);
            assertFalse(tests.execute(2L, "image", confirmation).isSuccess());
            security.when(SecurityUtils::getUserId).thenReturn(11L);
            var started = tests.execute(2L, "image", confirmation);
            assertEquals("running", started.getMediaStatus());
            assertFalse(tests.execute(2L, "image", confirmation).isSuccess());
            var request = ArgumentCaptor.forClass(MediaImageGenerateRequest.class);
            verify(image, timeout(2000).times(1)).submit(eq(config), request.capture());
            assertEquals("512x512", request.getValue().getSize());
            assertEquals(1, request.getValue().getExpectedImageCount());
        } finally {
            tests.shutdown();
        }
    }

    @Test
    void picksSmallestConfiguredVideoResolutionAndDuration() {
        var config = new AiModelConfigVo();
        config.setCapabilityJson("{\"durationOptions\":[10,5,8]}");
        config.setDefaultDurationSeconds(10);
        assertEquals("480P", AdminMediaModelTest.smallestSize(List.of("1080P", "480P", "720P"), "1080P"));
        assertEquals(5, AdminMediaModelTest.shortestDuration(config));
    }
}
