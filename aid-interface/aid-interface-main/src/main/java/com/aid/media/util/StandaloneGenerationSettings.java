package com.aid.media.util;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Set;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** 从任务快照提取可公开展示的参数，避免将原始请求返回给客户端。 */
public final class StandaloneGenerationSettings {
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private StandaloneGenerationSettings() { }

    public static Map<String, Object> read(String requestJson, boolean image) {
        JsonNode request = parse(requestJson);

        JsonNode options = request.path("options");
        JsonNode labels = request.path("generationLabels");
        Map<String, Object> settings = new LinkedHashMap<>();
        putText(settings, "modelLabel", labels.path("modelLabel"));
        putText(settings, "aspectRatio", image ? options.path("aspectRatio") : request.path("aspectRatio"));
        putText(settings, "quality", labels.path("quality"), image ? request.path("size") : options.path("resolution"));
        putText(settings, "camera", labels.path("camera"));
        if (image) {
            putText(settings, "style", labels.path("style"));
            JsonNode count = request.path("expectedImageCount");
            if (count.isInt() && count.intValue() > 0) settings.put("imageCount", count.intValue());
        } else {
            JsonNode duration = request.path("durationSeconds");
            if (duration.isInt() && (duration.intValue() > 0 || duration.intValue() == -1)) {
                settings.put("durationSeconds", duration.intValue());
            }
            JsonNode audio = request.path("audio");
            if (audio.isBoolean()) settings.put("audio", audio.booleanValue());

            if (!settings.containsKey("camera")) {
                String camera = Stream.of(options.path("motion"), options.path("shootingTechnique"))
                        .filter(JsonNode::isTextual).map(node -> node.textValue().strip())
                        .filter(value -> !value.isEmpty()).distinct().collect(Collectors.joining("、"));
                if (!camera.isEmpty()) settings.put("camera", camera);
            }
        }
        return settings;
    }

    public static Map<String, Object> readInput(String requestJson, boolean image, String completePrompt) {
        JsonNode request = parse(requestJson);
        JsonNode input = request.path("generationInput");
        if (input.isObject()) return asMap(input);
        return readLegacyTextInput(request, image, completePrompt);
    }

    private static Map<String, Object> readLegacyTextInput(JsonNode request, boolean image, String completePrompt) {
        String capability = image ? "text_to_image" : "text_to_video";
        if (!capability.equals(request.path("capabilityCode").asText())
                || request.path("modelName").asText("").isBlank()
                || request.hasNonNull("workspaceId") || request.hasNonNull("imageUrl")
                || request.hasNonNull("savedWorkVideoId") || !request.path("referenceAudios").isEmpty()
                || !request.path("referenceVideoResourceIds").isEmpty()) return Map.of();

        JsonNode options = request.path("options");
        Set<String> supported = image ? Set.of("aspectRatio") : Set.of("resolution", "motion", "shootingTechnique");
        if (!options.isMissingNode() && !options.isNull() && !options.isObject()) return Map.of();
        var fields = options.fields();
        while (fields.hasNext()) {
            var field = fields.next();
            if (!supported.contains(field.getKey()) || !field.getValue().isTextual()) return Map.of();
        }

        String prompt = request.path("prompt").asText(completePrompt);
        if (prompt == null || prompt.isBlank()) return Map.of();
        Map<String, Object> input = new LinkedHashMap<>();
        input.put("prompt", prompt);
        input.put("capabilityCode", capability);
        input.put("modelName", request.path("modelName").textValue());
        if (!options.isEmpty()) input.put("parameters", asMap(options));
        List<String> savedFields = image ? List.of("size", "negativePrompt", "expectedImageCount")
                : List.of("durationSeconds", "aspectRatio", "audio", "bgm", "audioType", "voiceId");
        for (String key : savedFields) {
            JsonNode value = request.path(key);
            if (value.isTextual() || value.isInt() || value.isBoolean()) {
                input.put(key, MAPPER.convertValue(value, Object.class));
            }
        }
        JsonNode labels = request.path("generationLabels");
        if (labels.isObject()) input.put("generationLabels", asMap(labels));
        return input;
    }

    private static Map<String, Object> asMap(JsonNode node) {
        return MAPPER.convertValue(node, new TypeReference<Map<String, Object>>() { });
    }

    private static JsonNode parse(String requestJson) {
        if (requestJson == null || requestJson.isBlank()) return MAPPER.missingNode();
        try {
            JsonNode request = MAPPER.readTree(requestJson);
            return request == null ? MAPPER.missingNode() : request;
        } catch (JsonProcessingException ignored) {
            return MAPPER.missingNode();
        }
    }

    private static void putText(Map<String, Object> settings, String key, JsonNode... candidates) {
        for (JsonNode value : candidates) {
            if (value.isTextual() && !value.textValue().isBlank()) {
                settings.put(key, value.textValue().strip());
                return;
            }
        }
    }
}
