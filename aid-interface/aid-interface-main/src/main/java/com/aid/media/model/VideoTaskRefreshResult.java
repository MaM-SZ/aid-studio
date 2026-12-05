package com.aid.media.model;

/** Status and optional playback URL observed when refreshing an interrupted video task. */
public record VideoTaskRefreshResult(UpstreamVideoTaskStatus status, String videoUrl) {
    public VideoTaskRefreshResult(UpstreamVideoTaskStatus status) {
        this(status, null);
    }
}
