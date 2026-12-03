package com.aid.common.aid.oss.core;

import com.aid.common.aid.oss.config.OssConfigManager;
import com.aid.common.aid.oss.properties.OssProperties;
import com.aid.common.aid.oss.util.MediaUrlResolver;
import com.aid.common.config.AidAppConfig;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ManagedStorageResourceReaderTest {
    @TempDir
    Path profile;

    @Test
    void readsManagedLocalUrlsUnderTheConfiguredPublicPrefix() throws Exception {
        OssProperties properties = new OssProperties();
        properties.setUploadMode("local");
        properties.setResourceAccessDomain("http://aid.example.test/resources");
        properties.setLocalDomain("http://aid.example.test/resources");
        OssConfigManager config = mock(OssConfigManager.class);
        when(config.getOssProperties()).thenReturn(properties);
        OssTemplate storage = mock(OssTemplate.class);
        when(storage.isManagedResourceUrl(anyString())).thenReturn(true);
        var reader = new ManagedStorageResourceReader(config, storage, new MediaUrlResolver(config));

        byte[] sample = {12, 34, 56};
        Files.createDirectories(profile.resolve("upload"));
        Files.write(profile.resolve("upload/example.png"), sample);
        var appConfig = new AidAppConfig();
        String previous = AidAppConfig.getProfile();
        appConfig.setProfile(profile.toString());
        try {
            assertThat(reader.read("/profile/upload/example.png", 16, 1000).bytes()).isEqualTo(sample);
            assertThat(reader.read("http://aid.example.test/resources/profile/upload/example.png?v=1", 16, 1000)
                    .bytes()).isEqualTo(sample);
            assertThat(reader.read("http://aid.example.test/resources/profile-other/upload/example.png", 16, 1000)
                    .failureKind()).isEqualTo("LOCAL_PATH_INVALID");
            assertThat(reader.read("http://other.example.test/resources/profile/upload/example.png", 16, 1000)
                    .failureKind()).isEqualTo("UNMANAGED_RESOURCE");
        } finally {
            appConfig.setProfile(previous);
        }
    }
}
