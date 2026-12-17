package com.seenotkeep.share;

public enum AccessResult {
    OK, EXPIRED, REVOKED, LIMIT_REACHED;

    static AccessResult from(ShareStatus status) {
        return switch (status) {
            case EXPIRED -> EXPIRED;
            case REVOKED -> REVOKED;
            case LIMIT_REACHED -> LIMIT_REACHED;
            // ACTIVE after a failed conditional update means another request used the last view.
            case ACTIVE -> LIMIT_REACHED;
            case NOT_FOUND -> throw new IllegalArgumentException("No access result for NOT_FOUND");
        };
    }
}
