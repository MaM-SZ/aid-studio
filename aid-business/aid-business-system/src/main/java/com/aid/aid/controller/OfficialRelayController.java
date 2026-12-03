package com.aid.aid.controller;

import com.aid.common.annotation.Log;
import com.aid.common.core.controller.BaseController;
import com.aid.common.core.domain.AjaxResult;
import com.aid.common.enums.BusinessType;
import com.aid.relay.OfficialRelayService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/aid/official-relay/{id}")
@RequiredArgsConstructor
public class OfficialRelayController extends BaseController {
    private final OfficialRelayService relay;

    public record CredentialInput(@NotBlank String apiKey) {
        @Override public String toString() { return "CredentialInput[protected]"; }
    }

    public record SelectionInput(@NotNull @Positive Long modelId, @NotNull @PositiveOrZero Long expectedVersion,
                                 @NotNull Boolean selected, boolean activate) { }

    public record DisplayItem(@NotNull @Positive Long modelId, @NotNull @PositiveOrZero Long expectedVersion,
                              @NotNull Boolean displayed) { }

    public record DisplayInput(@NotNull @Size(min = 1, max = 2000) List<@NotNull @Valid DisplayItem> changes) { }
    public record ConnectionInput(@NotBlank @Size(max = 255) String expectedBaseUrl,
                                  @NotBlank @Size(max = 255) String baseUrl) { }

    @GetMapping("/catalog")
    @PreAuthorize("@ss.hasPermi('aid:aidprovider:list') and @ss.hasPermi('aid:aidmodel:list')")
    public AjaxResult catalog(@PathVariable long id) {
        return success(relay.catalog(id));
    }

    @PutMapping("/connection")
    @PreAuthorize("@ss.hasPermi('aid:aidprovider:edit')")
    @Log(title = "编辑 Relay 供应商", businessType = BusinessType.UPDATE)
    public AjaxResult connection(@PathVariable long id, @Valid @RequestBody ConnectionInput input) {
        relay.updateConnection(id, input.expectedBaseUrl(), input.baseUrl(), getUsername());
        return success();
    }

    @PutMapping("/credential")
    @PreAuthorize("@ss.hasPermi('aid:aidprovider:edit')")
    @Log(title = "连接视觉AID官方中转", businessType = BusinessType.UPDATE, isSaveRequestData = false)
    public AjaxResult credential(@PathVariable long id, @Valid @RequestBody CredentialInput input) {
        relay.connect(id, input.apiKey(), getUsername());
        return success();
    }

    @PostMapping("/sync")
    @PreAuthorize("@ss.hasPermi('aid:aidprovider:edit')")
    @Log(title = "同步视觉AID中转目录", businessType = BusinessType.UPDATE)
    public AjaxResult sync(@PathVariable long id) {
        relay.sync(id, getUsername());
        return success();
    }

    @PutMapping("/selection")
    @PreAuthorize("@ss.hasPermi('aid:aidprovider:edit') and (!#input.activate() or @ss.hasPermi('aid:aidmodel:edit'))")
    @Log(title = "设置视觉AID型号中转", businessType = BusinessType.UPDATE)
    public AjaxResult selection(@PathVariable long id, @Valid @RequestBody SelectionInput input) {
        relay.changeSelection(id, input.modelId(), input.expectedVersion(), input.selected(), input.activate(), getUsername());
        return success();
    }

    @PutMapping("/display")
    @PreAuthorize("@ss.hasPermi('aid:aidprovider:edit')")
    @Log(title = "设置Relay目录展示", businessType = BusinessType.UPDATE)
    public AjaxResult display(@PathVariable long id, @Valid @RequestBody DisplayInput input) {
        relay.changeDisplay(id, input.changes().stream().map(item ->
                new OfficialRelayService.DisplayChange(item.modelId(), item.expectedVersion(), item.displayed())).toList(),
                getUsername());
        return success();
    }

    @GetMapping("/usage")
    @PreAuthorize("@ss.hasPermi('aid:aidprovider:query')")
    public AjaxResult usage(@PathVariable long id) {
        return success(relay.usage(id));
    }
}
