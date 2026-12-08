package com.aid.common.aid.oss.core;

import com.aid.common.aid.oss.config.OssConfigManager;
import com.aid.common.aid.oss.properties.OssProperties;
import com.aliyun.oss.OSSClientBuilder;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.net.URI;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class OssAttachmentUrlTest {
    @Test
    void signsTheExistingObjectAsAnAttachmentOnThePublicHttpsEndpoint() {
        OssProperties properties = new OssProperties();
        properties.setUploadMode("oss");
        properties.setEndpoint("oss-cn-shenzhen-internal.aliyuncs.com");
        properties.setBucketName("generated-media");
        properties.setAccessKeyId("test-access-key");
        properties.setAccessKeySecret("test-secret");
        OssConfigManager config = mock(OssConfigManager.class);
        when(config.getOssProperties()).thenReturn(properties);
        OssTemplate storage = new OssTemplate(config);
        var client = new OSSClientBuilder().build(properties.getEndpoint(), "test-access-key", "test-secret");
        ReflectionTestUtils.setField(storage, "ossClient", client);
        try {
            URI signed = URI.create(storage.getOssAttachmentUrl("/2026/12/08/generated.mp4"));
            assertThat(signed.getScheme()).isEqualTo("https");
            assertThat(signed.getHost()).isEqualTo("generated-media.oss-cn-shenzhen.aliyuncs.com");
            assertThat(signed.getPath()).isEqualTo("/2026/12/08/generated.mp4");
            assertThat(signed.getQuery()).contains("response-content-disposition=attachment", "Signature=", "Expires=");
            assertThat(storage.getOssAttachmentUrl("https://external.example/2026/12/08/generated.mp4")).isNull();
        } finally {
            client.shutdown();
        }
    }
}
