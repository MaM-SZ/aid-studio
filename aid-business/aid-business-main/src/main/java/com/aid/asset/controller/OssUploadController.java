package com.aid.asset.controller;

import java.util.List;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.aid.aid.domain.dto.OssUploadResponse;
import com.aid.aid.service.IOssBusinessService;
import com.aid.common.core.domain.AjaxResult;
import com.aid.common.utils.SecurityUtils;
import com.aid.generation.service.SavedMediaWorkService;
import com.aid.generation.service.StandaloneGenerationReferenceService;

import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;

/**
 * 文件上传接口（C端） —— 统一入口。
 *
 * @author 视觉AID
 */
@Slf4j
@RestController
@RequestMapping("/api/user/oss")
public class OssUploadController
{
    /**
     * 文件上传业务服务
     */
    @Resource
    private IOssBusinessService ossBusinessService;

    @Resource
    private StandaloneGenerationReferenceService standaloneReferences;

    @Resource
    private SavedMediaWorkService savedMediaWorks;

    /**
     * 统一批量上传：支持 1..N 个文件，按 aid_config `oss.uploadMode` 自动分发到当前存储服务。
     *
     * @param files 上传的文件列表（1..N，上限由 oss.maxBatchCount 控制）
     * @param customDir 自定义子目录（可选，仅 OSS 模式生效）
     * @param generationReference 是否作为独立生成参考图上传（单张图片，额外返回当前用户的引用回执）
     * @param savedMediaType 上传并保存至我的作品，支持单张 IMAGE 或单个 VIDEO
     * @return 上传结果列表（顺序与入参一致）
     */
    @PostMapping("/upload")
    public AjaxResult upload(@RequestParam("files") List<MultipartFile> files,
            @RequestParam(value = "customDir", required = false) String customDir,
            @RequestParam(value = "generationReference", defaultValue = "false") boolean generationReference,
            @RequestParam(value = "savedMediaType", required = false) String savedMediaType)
    {
        try
        {
            AjaxResult ajax = AjaxResult.success("上传成功");
            List<OssUploadResponse> responses;
            if (savedMediaType != null)
            {
                if (generationReference || files.size() != 1)
                {
                    return AjaxResult.error("每次仅支持上传一个作品文件");
                }
                var uploaded = savedMediaWorks.upload(SecurityUtils.getUserId(), savedMediaType, files.get(0));
                responses = List.of(uploaded.file());
                ajax.put("savedMediaWork", uploaded.work());
            }
            else if (generationReference)
            {
                if (files.size() != 1)
                {
                    return AjaxResult.error("生成参考图每次仅支持上传一张图片");
                }
                var reference = standaloneReferences.uploadImage(files.get(0), SecurityUtils.getUserId());
                responses = List.of(reference.file());
                ajax.put("referenceUploadId", reference.referenceUploadId());
            }
            else
            {
                responses = ossBusinessService.uploadList(files, customDir);
            }
            ajax.put("data", responses);
            ajax.put("count", responses.size());
            return ajax;
        }
        catch (RuntimeException e)
        {
            // 业务级错误（数量超限、文件过大、类型错误等）保留原始文案返回给前端
            log.error("统一上传失败：{}", e.getMessage(), e);
            return AjaxResult.error(e.getMessage());
        }
        catch (Exception e)
        {
            log.error("统一上传失败：{}", e.getMessage(), e);
            return AjaxResult.error("上传失败，请重试");
        }
    }
}
