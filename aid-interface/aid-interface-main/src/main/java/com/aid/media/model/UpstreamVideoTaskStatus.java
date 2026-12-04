package com.aid.media.model;

/** A provider observation, independent of the local task and its settlement. */
public enum UpstreamVideoTaskStatus {
    PROCESSING, SUCCEEDED, FAILED, CANCELLED, UNKNOWN, QUERY_IN_PROGRESS
}
