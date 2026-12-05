package com.aid.config;

import com.aid.common.annotation.Log;
import com.aid.common.core.domain.AjaxResult;
import com.aid.common.enums.BusinessType;
import com.aid.pay.waffo.WaffoSettings;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/waffo/config")
@RequiredArgsConstructor
public class WaffoConfigController {
    private final WaffoSettings settings;

    @PreAuthorize("@ss.hasPermi('aidconfig:aidconfig:list')")
    @GetMapping("/saved")
    public AjaxResult saved() {
        return AjaxResult.success(settings.savedValues());
    }

    @PreAuthorize("@ss.hasPermi('aidconfig:aidconfig:list')")
    @GetMapping("/current")
    public AjaxResult current() {
        return AjaxResult.success(settings.currentValues());
    }

    @PreAuthorize("@ss.hasPermi('aidconfig:aidconfig:edit')")
    @Log(title = "Waffo 支付配置", businessType = BusinessType.UPDATE, isSaveRequestData = false)
    @PutMapping
    public AjaxResult save(@RequestBody Map<String, String> updates) {
        settings.save(updates);
        return AjaxResult.success(settings.savedValues());
    }

    @PreAuthorize("@ss.hasPermi('aidconfig:aidconfig:edit')")
    @PostMapping("/refresh")
    public AjaxResult refresh() {
        settings.refresh();
        return AjaxResult.success("配置刷新成功");
    }
}
