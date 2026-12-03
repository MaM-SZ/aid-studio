package com.aid.media.provider.impl;

import com.aid.common.exception.ServiceException;
import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.dto.MediaImageGenerateRequest;
import com.aid.media.service.VerifiedMediaMetadataService;
import java.util.Map;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class TopazImageProviderClientTest {
    private final VerifiedMediaMetadataService metadata = mock(VerifiedMediaMetadataService.class);
    private final TopazImageProviderClient client = new TopazImageProviderClient(metadata);

    @Test
    void managedHttpsSourceUsesTheStoragePathAndAcceptsTheExplicitFlowSize() {
        String source = "https://configured-storage.example/aid/source.png";
        when(metadata.isConfiguredStorageUrl(source)).thenReturn(true);
        var request = request(source, "1280x720");
        assertDoesNotThrow(() -> client.validateRequest(config(), request));
        request.setOptions(Map.of("resolution", "720p"));
        assertEquals("Topaz 图片增强不支持所传参数",
                assertThrows(ServiceException.class, () -> client.validateRequest(config(), request)).getMessage());
    }

    @Test
    void unrelatedLocalAddressStillFailsSourceValidation() {
        var request = request("http://127.0.0.1/source.png", "1280x720");
        assertEquals("原图地址无效",
                assertThrows(ServiceException.class, () -> client.validateRequest(config(), request)).getMessage());
    }

    private static MediaImageGenerateRequest request(String source, String size) {
        var request = new MediaImageGenerateRequest();
        request.setModelName("Standard V2");
        request.setReferenceImageUrl(source);
        request.setSize(size);
        request.setOptions(Map.of("resolution", size));
        request.setExpectedImageCount(1);
        return request;
    }

    private static AiModelConfigVo config() {
        var config = new AiModelConfigVo();
        config.setApiKey("test-credential");
        config.setSupportsImageInput(true);
        config.setRealModelCode("Standard V2");
        config.setCapabilityJson("{\"maxOutputPixels\":256000000}");
        return config;
    }
}
