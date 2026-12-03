package com.aid.model.definition;

import com.aid.aid.domain.model.ModelCapabilityDefinition;
import com.aid.aid.domain.model.ModelProtocolBinding;
import com.aid.media.util.MediaGenerationSceneResolver;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/** 只投影管理列表需要的素材约束，保留条件引用及不同协议的差异。 */
final class ModelManagementInputs {
    private ModelManagementInputs() {}

    static String videoRequirement(String mode) {
        String scene = MediaGenerationSceneResolver.videoSceneForMode(mode);
        if ("videoToVideo".equals(scene)) return "video_required";
        if ("textToVideo".equals(scene)) return "text_only";
        if ("imageToVideo".equals(scene) || "startEndToVideo".equals(scene)) return "image_required";
        return "by_capability";
    }

    static List<String> describe(ModelCapabilityDefinition cap) {
        if (!Boolean.TRUE.equals(cap.getEnabled()) || cap.getBindings() == null) return List.of();
        Map<String, List<String>> grouped = new LinkedHashMap<>();
        for (ModelProtocolBinding route : cap.getBindings()) {
            if (!Boolean.TRUE.equals(route.getEnabled())) continue;
            String rule = description(cap, route);
            grouped.computeIfAbsent(rule, unused -> new ArrayList<>()).add(route.getCode());
        }
        if (grouped.size() <= 1) return List.copyOf(grouped.keySet());
        return grouped.entrySet().stream()
                .map(item -> String.join(" / ", item.getValue()) + " · " + item.getKey()).toList();
    }

    private static String description(ModelCapabilityDefinition cap, ModelProtocolBinding route) {
        String mode = cap.getGenerateMode();
        String scene = MediaGenerationSceneResolver.videoSceneForMode(mode);
        if ("image_to_image".equals(mode) || "image_edit".equals(mode)) scene = "imageToImage";
        if ("text_to_image".equals(mode)) scene = "textToImage";
        Map<String,Object> config = route.getCapability() == null ? Map.of() : route.getCapability();
        Map<?,?> rule = scene != null && config.get("sceneRules") instanceof Map<?,?> scenes
                && scenes.get(scene) instanceof Map<?,?> value ? value : Map.of();
        Set<String> required = names(rule.get("requiredInputs"));
        Set<String> any = names(rule.get("requiredAnyOf"));
        Set<String> optional = names(rule.get("allowedInputs"));
        List<String> parts = new ArrayList<>();
        if (!required.isEmpty()) parts.add(String.join("、", required) + "必传");
        if (!any.isEmpty()) parts.add(String.join("、", any) + "至少一项");
        optional.remove("文本");
        optional.removeAll(required);
        optional.removeAll(any);
        if (!optional.isEmpty()) parts.add(String.join("、", optional) + "可传");
        for (var entry : Map.of("minReferenceImages","参考图", "minReferenceVideos","参考视频",
                "minReferenceAudios","参考音频").entrySet()) {
            Object min = rule.getOrDefault(entry.getKey(), null);
            if (min == null) min = config.get(entry.getKey());
            if (min instanceof Number n && n.intValue() > 0) parts.add(entry.getValue() + "至少 " + n.intValue() + " 个");
        }
        if (!parts.isEmpty()) return String.join("，", parts);
        if (rule.get("allowedInputs") instanceof List<?> list && list.equals(List.of("text"))) return "文本即可";
        if (mode == null) return "按业务配置";
        return switch (mode) {
            case "text_to_image", "text_to_video", "text_to_speech", "tts" -> "文本即可";
            case "image_to_video" -> "首帧图必传";
            case "last_frame_to_video" -> "尾帧图必传";
            case "start_end_to_video" -> "首帧图、尾帧图必传";
            case "video_edit","video_to_video","video_extend","video_enhance","feature_video","lip_sync" -> "视频必传";
            case "image_edit","image_to_image","image_upscale","image_layer_decomposition" -> "原图必传";
            default -> "按业务配置";
        };
    }

    private static Set<String> names(Object inputs) {
        if (!(inputs instanceof List<?> list)) return new LinkedHashSet<>();
        return list.stream().map(Object::toString).map(name -> switch (name) {
            case "image" -> "图片"; case "video" -> "视频"; case "audio" -> "音频"; case "text" -> "文本";
            case "firstFrame" -> "首帧图"; case "lastFrame" -> "尾帧图"; default -> name;
        }).collect(Collectors.toCollection(LinkedHashSet::new));
    }
}
