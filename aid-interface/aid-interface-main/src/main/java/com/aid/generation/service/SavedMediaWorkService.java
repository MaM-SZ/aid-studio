package com.aid.generation.service;

import cn.hutool.crypto.digest.DigestUtil;
import com.aid.aid.domain.dto.OssUploadResponse;
import com.aid.aid.service.IOssBusinessService;
import com.aid.canvas.service.CanvasResourceService;
import com.aid.common.aid.oss.annotation.MediaUrl;
import com.aid.common.aid.oss.util.MediaUrlResolver;
import com.aid.common.exception.ServiceException;
import com.aid.generation.service.GenerationResourceResolver.ResolvedResource;
import com.aid.media.dto.MediaTaskResponse;
import com.aid.media.service.VerifiedMediaMetadataService;
import com.alibaba.fastjson2.JSON;
import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class SavedMediaWorkService {
    private static final int PAGE_SIZE = 30;
    private static final String FIELDS = "id,task_id,result_index,media_type,title,storage_url,file_size,metadata_json";
    private static final RowMapper<StoredWork> ROW = (rs, rowNum) -> new StoredWork(rs.getLong("id"),
            rs.getObject("task_id", Long.class), rs.getObject("result_index", Integer.class), rs.getString("media_type"), rs.getString("title"),
            rs.getString("storage_url"), rs.getLong("file_size"), rs.getString("metadata_json"));
    private final JdbcTemplate jdbc;
    private final VerifiedMediaMetadataService metadataService;
    private final MediaUrlResolver mediaUrls;
    private final IOssBusinessService storage;
    private final CanvasResourceService canvasResources;

    public UploadedWork upload(Long userId, String mediaType, MultipartFile file) {
        if (!("IMAGE".equals(mediaType) || "VIDEO".equals(mediaType))) {
            throw new ServiceException("仅支持上传图片或视频作品");
        }
        List<MultipartFile> files = List.of(file);
        var metadata = canvasResources.inspectUploads(List.of(mediaType), files).get(0).verifiedMetadata();
        String fileName = file.getOriginalFilename();
        String title = fileName == null ? "" : StringUtils.getFilename(fileName.replace('\\', '/')).strip();
        if (title.isBlank()) title = "IMAGE".equals(mediaType) ? "上传的图片" : "上传的视频";
        title = title.substring(0, title.offsetByCodePoints(0, Math.min(120, title.codePointCount(0, title.length()))));
        long id = IdWorker.getId();
        OssUploadResponse uploaded = storage.uploadList(files, "generation/works/" + userId).get(0);
        try {
            String path = mediaUrls.toRelativePath(uploaded.getUrl());
            jdbc.update("INSERT INTO aid_saved_media_work (id,user_id,media_type,title,storage_url,file_size,metadata_json) VALUES (?,?,?,?,?,?,?)",
                    id, userId, mediaType, title, path, metadata.sizeBytes(), JSON.toJSONString(metadata));
            return new UploadedWork(uploaded, new Work(Long.toString(id), null, null, mediaType, title, path));
        } catch (RuntimeException error) {
            storage.deleteListByUrl(List.of(uploaded.getUrl()));
            throw error;
        }
    }

    public Work save(Long userId, MediaTaskResponse task, int resultIndex) {
        if (task == null || resultIndex < 0 || task.getPrompt() == null || !"SUCCEEDED".equals(task.getStatus())
                || !("IMAGE".equals(task.getMediaType()) || "VIDEO".equals(task.getMediaType()))) {
            throw new ServiceException("只能保存已生成完成的图片或视频");
        }
        boolean image = "IMAGE".equals(task.getMediaType());
        var imageResults = task.getImageResults();
        String source;
        if (image && imageResults != null && !imageResults.isEmpty()) {
            if (resultIndex >= imageResults.size()) throw new ServiceException("生成结果不存在");
            source = imageResults.get(resultIndex).url();
        } else {
            if (resultIndex != 0) throw new ServiceException("生成结果不存在");
            source = task.getOssUrl();
        }
        var found = byResult(userId, task.getTaskId(), resultIndex);
        if (!found.isEmpty()) return view(found.get(0));
        if (!mediaUrls.isSiteMediaUrl(source)) throw new ServiceException("成品尚未存入站内存储，请稍后再试");
        String path = mediaUrls.toRelativePath(source).split("[?#]", 2)[0];
        var metadata = metadataService.inspect(path, task.getMediaType().toLowerCase(Locale.ROOT));
        String prompt = task.getPrompt().strip().replaceAll("\\s+", " ");
        String title = prompt.isBlank() ? (image ? "生成的图片" : "生成的视频") :
                prompt.substring(0, prompt.offsetByCodePoints(0, Math.min(80, prompt.codePointCount(0, prompt.length()))));
        if (image && imageResults != null && imageResults.size() > 1) title += " · " + (resultIndex + 1);
        jdbc.update("INSERT INTO aid_saved_media_work (id,user_id,task_id,result_index,media_type,title,storage_url,file_size,metadata_json) "
                        + "VALUES (?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id",
                IdWorker.getId(), userId, task.getTaskId(), resultIndex, task.getMediaType(), title, path,
                metadata.sizeBytes(), JSON.toJSONString(metadata));
        return view(byResult(userId, task.getTaskId(), resultIndex).get(0));
    }

    public WorkPage list(Long userId, String mediaType, String query, Long beforeId) {
        StringBuilder sql = new StringBuilder("SELECT " + FIELDS + " FROM aid_saved_media_work WHERE user_id=? AND media_type=?");
        List<Object> args = new ArrayList<>(List.of(userId, mediaType));
        if (beforeId != null) {
            sql.append(" AND id<?");
            args.add(beforeId);
        }
        if (query != null && !query.isBlank()) {
            sql.append(" AND LOCATE(?,title)>0");
            args.add(query.strip());
        }
        sql.append(" ORDER BY id DESC LIMIT ").append(PAGE_SIZE + 1);
        var rows = jdbc.query(sql.toString(), ROW, args.toArray());
        var items = rows.stream().limit(PAGE_SIZE).map(this::view).toList();
        return new WorkPage(items, rows.size() > PAGE_SIZE ? items.get(PAGE_SIZE - 1).id() : null);
    }

    public ResolvedResource requireResource(Long userId, Long id, String role, String mediaType) {
        var rows = jdbc.query("SELECT " + FIELDS + " FROM aid_saved_media_work WHERE id=? AND user_id=? AND media_type=?",
                ROW, id, userId, mediaType);
        if (rows.isEmpty()) throw new ServiceException("作品不存在或类型与当前生成方式不匹配");
        var row = rows.get(0);
        String format = JSON.parseObject(row.metadataJson()).getString("format");
        String mimeType = row.mediaType().toLowerCase(Locale.ROOT) + "/" + format;
        String identity = DigestUtil.sha256Hex(row.id() + ":" + row.storageUrl() + ":" + row.metadataJson());
        return new ResolvedResource(row.id(), row.title(), role, row.mediaType(),
                mediaUrls.toFullUrl(row.storageUrl()), row.fileSize(), mimeType, row.metadataJson(), identity);
    }

    private List<StoredWork> byResult(Long userId, Long taskId, int resultIndex) {
        return jdbc.query("SELECT " + FIELDS + " FROM aid_saved_media_work WHERE user_id=? AND task_id=? AND result_index=?",
                ROW, userId, taskId, resultIndex);
    }

    private Work view(StoredWork row) {
        return new Work(Long.toString(row.id()), row.taskId() == null ? null : row.taskId().toString(), row.resultIndex(), row.mediaType(),
                row.title(), row.storageUrl());
    }

    private record StoredWork(long id, Long taskId, Integer resultIndex, String mediaType, String title, String storageUrl,
                              long fileSize, String metadataJson) { }

    public record Work(String id, String taskId, Integer resultIndex, String mediaType, String title, @MediaUrl String url) { }

    public record UploadedWork(OssUploadResponse file, Work work) { }

    public record WorkPage(List<Work> items, String nextCursor) { }
}
