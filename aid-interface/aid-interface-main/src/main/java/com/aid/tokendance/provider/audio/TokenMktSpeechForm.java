package com.aid.tokendance.provider.audio;

import com.aid.domain.vo.AiModelConfigVo;
import com.aid.media.dto.MediaAudioGenerateRequest;
import com.aid.media.service.MediaPreparationErrorCode;

import java.util.List;
import java.util.Map;

/** 将画布的文本输入交给现有的豆包语音合成与字符计费。 */
public final class TokenMktSpeechForm {
    private static final int MAX_TEXT_LENGTH = 2000;
    private static final String SPEAKER = "zh_female_vv_uranus_bigtts";

    private TokenMktSpeechForm() { }

    public static boolean supports(String model, String protocol, String submitPath) {
        return "seed-tts-2.0".equals(model) && "tokendance:ark:tts".equals(protocol)
                && "/volcengine-voice/api/v3/tts/unidirectional/sse".equals(submitPath);
    }

    public static boolean supportsDedicatedRoute(AiModelConfigVo config, String submitPath) {
        return config != null && "tokenmkt".equals(config.getProviderCode())
                && ("https://ai.tokenmkt.cc".equals(config.getBaseUrl()) || "https://ai.tokenmkt.cc/".equals(config.getBaseUrl()))
                && config.getDedicatedConnectionRevision() != null && config.getDedicatedConnectionRevision() > 0
                && supports(config.getRealModelCode(), config.getProtocol(), submitPath)
                && submitPath.equals(config.getApiSuffix());
    }

    public static Map<String, Object> describe() {
        var text = Map.of("type", "string", "title", "配音文本", "minLength", 1, "maxLength", MAX_TEXT_LENGTH);
        return Map.of("schema", Map.of("type", "object", "properties", Map.of("text", text),
                        "required", List.of("text"), "additionalProperties", false),
                "promptPath", "text", "resultKind", "audio", "managedFields", List.of(), "files", Map.of(),
                "sharedChoices", Map.of(), "rules", List.of(), "choiceLabels", Map.of(), "minimumBillableSeconds", 0);
    }

    static void apply(MediaAudioGenerateRequest request) {
        var options = request.getOptions();
        if (options == null || !options.containsKey("text")) return;
        if (options.size() != 1 || !(options.get("text") instanceof String raw)) {
            throw MediaPreparationErrorCode.MODEL_PARAMETERS_INVALID.reject("配音参数无效");
        }
        String text = raw.strip();
        if (text.isEmpty() || text.length() > MAX_TEXT_LENGTH) {
            throw MediaPreparationErrorCode.MODEL_PARAMETERS_INVALID.reject("配音文本须为 1 至 2000 字符");
        }
        request.setTtsText(text);
        request.setVoiceCode(SPEAKER);
        request.setAudioFormat("mp3");
        request.setOptions(Map.of());
    }
}
