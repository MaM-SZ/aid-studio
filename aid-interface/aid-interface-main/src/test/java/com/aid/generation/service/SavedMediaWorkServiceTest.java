package com.aid.generation.service;

import cn.hutool.json.JSONUtil;
import com.aid.aid.domain.dto.OssUploadResponse;
import com.aid.aid.service.IOssBusinessService;
import com.aid.canvas.service.CanvasResourceService;
import com.aid.common.aid.oss.util.MediaUrlResolver;
import com.aid.common.exception.ServiceException;
import com.aid.media.dto.MediaTaskResponse;
import com.aid.media.dto.MediaVideoGenerateRequest;
import com.aid.media.service.VerifiedMediaMetadataService;
import com.aid.media.util.MediaTaskPayloadSanitizer;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class SavedMediaWorkServiceTest {
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final VerifiedMediaMetadataService metadata = mock(VerifiedMediaMetadataService.class);
    private final MediaUrlResolver urls = mock(MediaUrlResolver.class);
    private final IOssBusinessService storage = mock(IOssBusinessService.class);
    private final CanvasResourceService canvasResources = mock(CanvasResourceService.class);
    private final SavedMediaWorkService works = new SavedMediaWorkService(jdbc, metadata, urls, storage, canvasResources);

    @Test
    void uploadsAndRegistersWorkForTheCurrentOwnerWithoutAGenerationTask() {
        var file = new MockMultipartFile("files", "clip.mp4", "video/mp4", new byte[]{1, 2});
        var verified = new VerifiedMediaMetadataService.Metadata(2L, null, 640, 360, null, "mp4", "h264", 1);
        when(canvasResources.inspectUploads(List.of("VIDEO"), List.of(file)))
                .thenReturn(List.of(new CanvasResourceService.UploadMetadata("VIDEO", "video/mp4", 0, verified)));
        when(storage.uploadList(List.of(file), "generation/works/27"))
                .thenReturn(List.of(new OssUploadResponse("/profile/media.mp4", "media.mp4", "clip.mp4", 2L)));

        when(urls.toRelativePath("/profile/media.mp4")).thenReturn("/profile/media.mp4");

        var result = works.upload(27L, "VIDEO", file);

        assertEquals("clip.mp4", result.work().title());
        assertEquals("VIDEO", result.work().mediaType());
        assertEquals(result.file().getUrl(), result.work().url());
        assertNull(result.work().taskId());
        verify(jdbc).update(contains("INSERT INTO aid_saved_media_work"), eq(Long.valueOf(result.work().id())),
                eq(27L), eq("VIDEO"), eq("clip.mp4"), eq("/profile/media.mp4"), eq(2L), contains("mp4"));
    }

    @Test
    void doesNotStoreFilesThatFailMetadataValidation() {
        var file = new MockMultipartFile("files", "clip.mp4", "video/mp4", new byte[]{1, 2});
        when(canvasResources.inspectUploads(List.of("VIDEO"), List.of(file)))
                .thenThrow(new ServiceException("媒体类型不匹配"));

        assertThrows(ServiceException.class, () -> works.upload(27L, "VIDEO", file));
        verifyNoInteractions(storage, jdbc);
    }

    @Test
    void checksTheCurrentOwnerAndExpectedMediaTypeOnReuse() {
        assertThrows(ServiceException.class, () -> works.requireResource(27L, 10L, "REFERENCE", "IMAGE"));
        verify(jdbc).query(contains("WHERE id=? AND user_id=? AND media_type=?"), any(org.springframework.jdbc.core.RowMapper.class),
                eq(10L), eq(27L), eq("IMAGE"));
        verifyNoInteractions(metadata, urls);
    }

    @Test
    void onlyTheSelectedResultCanBeSaved() {
        var task = MediaTaskResponse.builder().taskId(15L).mediaType("IMAGE").status("SUCCEEDED").prompt("prompt")
                .imageResults(List.of(new MediaTaskResponse.ImageResult("/first.png"),
                        new MediaTaskResponse.ImageResult("/second.png"))).build();
        assertThrows(ServiceException.class, () -> works.save(27L, task, 2));
        verifyNoInteractions(jdbc, metadata, urls);
    }

    @Test
    void queuedVideoRetainsTheSavedWorkIdForAuthorizationAtDispatch() {
        MediaVideoGenerateRequest request = new MediaVideoGenerateRequest();
        request.setSavedWorkVideoId(987654321012345678L);
        var restored = JSONUtil.toBean(MediaTaskPayloadSanitizer.serializeRequest(request), MediaVideoGenerateRequest.class);
        assertEquals(List.of(987654321012345678L), restored.sourceVideoIds());
    }
}
