package com.aid.aid.controller;

import com.aid.aid.service.IAidConfigService;
import com.aid.auth.service.AuthService;
import com.aid.common.annotation.Log;
import com.aid.common.core.domain.AjaxResult;
import com.aid.common.enums.BusinessType;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 模型管理页的全站用户端展示设置。 */
@RestController
@RequestMapping("/aid/aidmodel/display-settings")
@RequiredArgsConstructor
public class ModelDisplaySettingsController {
    private static final String CATEGORY = "basic";
    private static final String SHOW_PROVIDER_NAME = "model_picker_show_provider_name";

    private final IAidConfigService aidConfigService;
    private final AuthService authService;

    @PreAuthorize("@ss.hasPermi('aidconfig:aidconfig:edit')")
    @GetMapping
    public AjaxResult getSettings() {
        String value = aidConfigService.getConfigValue(CATEGORY, SHOW_PROVIDER_NAME);
        return AjaxResult.success(new Settings(value == null || !"false".equalsIgnoreCase(value.trim())));
    }

    @PreAuthorize("@ss.hasPermi('aidconfig:aidconfig:edit')")
    @Log(title = "模型用户端展示设置", businessType = BusinessType.UPDATE)
    @PutMapping
    public AjaxResult saveSettings(@Valid @RequestBody Settings settings) {
        aidConfigService.upsertConfigValue(CATEGORY, SHOW_PROVIDER_NAME, settings.showProviderName().toString());
        authService.invalidatePublicConfigCache();
        return AjaxResult.success();
    }

    public record Settings(@NotNull(message = "请选择是否显示供应商名称") Boolean showProviderName) {}
}
