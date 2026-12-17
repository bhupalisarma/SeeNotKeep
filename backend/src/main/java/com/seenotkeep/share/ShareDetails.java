package com.seenotkeep.share;

import java.time.Instant;
import java.util.UUID;

/** Owner-facing fields of a share, loaded without the blob. */
public record ShareDetails(UUID id, String manageTokenHash, String recipient, String purpose,
                           Instant expiresAt, Integer maxViews, int viewCount, Instant revokedAt,
                           Instant createdAt, boolean blobDeleted) {

    public ShareState state() {
        return new ShareState(expiresAt, revokedAt, maxViews, viewCount, blobDeleted);
    }
}
