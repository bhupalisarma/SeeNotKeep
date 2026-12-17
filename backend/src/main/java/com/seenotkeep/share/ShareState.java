package com.seenotkeep.share;

import java.time.Instant;

/** Lightweight view of a share's lifecycle fields (no blob loaded). */
public record ShareState(Instant expiresAt, Instant revokedAt, Integer maxViews, int viewCount, boolean blobDeleted) {

    /**
     * Evaluated on every request so expiry holds even if the cleanup job has not run
     * (Render free instances sleep). Order: revoked, then expired, then view limit.
     */
    public ShareStatus statusAt(Instant now) {
        if (revokedAt != null) {
            return ShareStatus.REVOKED;
        }
        if (!expiresAt.isAfter(now)) {
            return ShareStatus.EXPIRED;
        }
        if (maxViews != null && viewCount >= maxViews) {
            return ShareStatus.LIMIT_REACHED;
        }
        if (blobDeleted) {
            // Blob is only removed for one of the reasons above; treat a stray case as expired.
            return ShareStatus.EXPIRED;
        }
        return ShareStatus.ACTIVE;
    }
}
