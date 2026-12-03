package com.aid.generation.service;

import cn.hutool.crypto.digest.DigestUtil;
import com.aid.aid.domain.dto.OssUploadResponse;
import com.aid.aid.service.IOssBusinessService;
import com.aid.canvas.service.CanvasResourceService;
import com.aid.common.core.redis.RedisCache;
import com.aid.common.exception.ServiceException;
import com.aid.generation.service.GenerationResourceResolver.ResolvedResource;
import com.alibaba.fastjson2.JSON;
import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/** 首页素材通过当前用户的上传回执访问，无需创建画布。 */
@Service
@RequiredArgsConstructor
public class StandaloneGenerationReferenceService {
    private final CanvasResourceService canvasResources;
    private final IOssBusinessService storage;
    private final RedisCache cache;

    public record ReferenceUpload(OssUploadResponse file, String referenceUploadId) { }

    public ReferenceUpload uploadImage(MultipartFile file, Long userId) {
        List<MultipartFile> files = List.of(file);
        var inspected = canvasResources.inspectUploads(List.of("IMAGE"), files).get(0);
        var metadata = inspected.verifiedMetadata();
        OssUploadResponse upload = storage.uploadList(files, "generation/" + userId).get(0);
        String receipt = UUID.randomUUID().toString();
        try {
            ResolvedResource resource = new ResolvedResource(IdWorker.getId(), "参考图", "REFERENCE", "IMAGE",
                    upload.getUrl(), upload.getFileSize(), inspected.mimeType(),
                    JSON.toJSONString(Map.of("width", metadata.width(), "height", metadata.height())),
                    DigestUtil.sha256Hex(receipt + ":" + upload.getUrl()));
            cache.setCacheObject(cacheKey(userId, receipt), JSON.toJSONString(resource), 24, TimeUnit.HOURS);
            return new ReferenceUpload(upload, receipt);
        } catch (RuntimeException error) {
            storage.deleteListByUrl(List.of(upload.getUrl()));
            throw error;
        }
    }

    public ResolvedResource requireImage(String receipt, Long userId, String role) {
        String stored = cache.getCacheObject(cacheKey(userId, receipt));
        if (stored == null) throw new ServiceException("参考图已过期或不可用，请重新上传");
        ResolvedResource resource = JSON.parseObject(stored, ResolvedResource.class);
        return new ResolvedResource(resource.resourceId(), resource.mention(), role, resource.mediaType(),
                resource.url(), resource.fileSize(), resource.mimeType(), resource.metadataJson(), resource.contentHash());
    }

    private static String cacheKey(Long userId, String receipt) {
        return "generation:reference:" + userId + ":" + receipt;
    }
}
