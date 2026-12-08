package com.aid.generation.service.impl;

import com.aid.generation.dto.GenerationRequests;
import com.aid.media.dto.StandaloneGenerationLabels;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** Snapshots the inputs supported by the standalone composer before references are resolved. */
final class StandaloneGenerationInput {
    private StandaloneGenerationInput() { }

    static Map<String, Object> image(GenerationRequests.Image request, Map<String, Object> options) {
        if (!supports(options, Set.of("aspectRatio"))) return null;
        Map<String, Object> input = base(request, request.getPrompt(), request.getGenerationLabels(),
                request.getReferenceUploadId(), request.getSavedWorkId(), options);
        put(input, "negativePrompt", request.getNegativePrompt());
        put(input, "size", request.getSize());
        put(input, "expectedImageCount", request.getExpectedImageCount());
        return input;
    }

    static Map<String, Object> video(GenerationRequests.Video request, Map<String, Object> options) {
        if (!supports(options, Set.of("resolution", "motion", "shootingTechnique"))) return null;
        Map<String, Object> input = base(request, request.getPrompt(), request.getGenerationLabels(),
                request.getReferenceUploadId(), request.getSavedWorkId(), options);
        put(input, "durationSeconds", request.getDurationSeconds());
        put(input, "aspectRatio", request.getAspectRatio());
        put(input, "audio", request.getAudio());
        put(input, "bgm", request.getBgm());
        put(input, "audioType", request.getAudioType());
        put(input, "voiceId", request.getVoiceId());
        return input;
    }

    private static Map<String, Object> base(GenerationRequests.Base request, String prompt,
            StandaloneGenerationLabels labels, String uploadId, Long savedWorkId, Map<String, Object> options) {
        Map<String, Object> input = new LinkedHashMap<>();
        put(input, "modelName", request.getModelName());
        put(input, "capabilityCode", request.getCapabilityCode());
        put(input, "funcCode", request.getFuncCode());
        input.put("prompt", prompt == null ? "" : prompt);
        put(input, "generationLabels", labels);
        put(input, "referenceUploadId", uploadId);
        if (savedWorkId != null) input.put("savedWorkId", savedWorkId.toString());
        if (!options.isEmpty()) input.put("parameters", new LinkedHashMap<>(options));
        return input;
    }

    private static boolean supports(Map<String, Object> options, Set<String> supported) {
        return supported.containsAll(options.keySet())
                && options.values().stream().allMatch(String.class::isInstance);
    }

    private static void put(Map<String, Object> input, String key, Object value) {
        if (value != null) input.put(key, value);
    }
}
