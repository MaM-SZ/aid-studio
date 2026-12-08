package com.aid.media.dto;

import jakarta.validation.constraints.Size;
import lombok.Data;

/** 随独立任务保存的界面选项名称，不参与模型参数映射。 */
@Data
public class StandaloneGenerationLabels {
    @Size(max = 256)
    private String modelLabel;
    @Size(max = 30)
    private String quality;
    @Size(max = 256)
    private String style;
    @Size(max = 512)
    private String camera;
    @Size(max = 100000)
    private String editorPrompt;
    @Size(max = 256)
    private String styleId;
    @Size(max = 100000)
    private String stylePrompt;
}
