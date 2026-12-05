package com.aid.project.service;

import com.aid.aid.service.IAidConfigService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** Keeps the site's public curator label separate from imported source attribution. */
@Component
@RequiredArgsConstructor
public class PublicCaseBranding
{
    private static final String IMPORT_REMARK_PREFIX = "aidstudio-public-20261204:";
    private static final String IMPORT_ATTRIBUTION_PREFIX = "来源：AID Studio 案例广场 · 原作者：";
    private final IAidConfigService configService;

    public String curatorName()
    {
        String siteName = configService.getConfigValue("basic", "site_name");
        return siteName == null || siteName.isBlank() ? "精选" : siteName.strip() + " 精选";
    }

    public static boolean isImportedCase(String remark)
    {
        return remark != null && remark.startsWith(IMPORT_REMARK_PREFIX);
    }

    public static String publicDescription(String remark, String description, String curatorName)
    {
        if (curatorName != null && isImportedCase(remark) && description != null
                && description.startsWith(IMPORT_ATTRIBUTION_PREFIX))
        {
            return "收录于 " + curatorName + "。";
        }
        return description;
    }
}
