package com.aid.generation.controller;

import com.aid.common.core.domain.AjaxResult;
import com.aid.common.utils.SecurityUtils;
import com.aid.generation.service.SavedMediaWorkService;
import com.aid.media.service.IMediaGenerationService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/user/generation/works")
@RequiredArgsConstructor
public class UserSavedMediaWorkController {
    private final SavedMediaWorkService works;
    private final IMediaGenerationService generation;

    @PostMapping("/save")
    public AjaxResult save(@Valid @RequestBody SaveRequest request) {
        Long userId = SecurityUtils.getUserId();
        return AjaxResult.success(works.save(userId, generation.queryTaskByOwner(request.taskId(), userId), request.resultIndex()));
    }

    @PostMapping("/list")
    public AjaxResult list(@Valid @RequestBody ListRequest request) {
        return AjaxResult.success(works.list(SecurityUtils.getUserId(), request.mediaType(), request.query(), request.beforeId()));
    }

    public record SaveRequest(@NotNull @Min(1) Long taskId, @Min(0) @Max(99) int resultIndex) { }

    public record ListRequest(@NotNull @Pattern(regexp = "IMAGE|VIDEO") String mediaType,
                              @Size(max = 120) String query, @Min(1) Long beforeId) { }
}
