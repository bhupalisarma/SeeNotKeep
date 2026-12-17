package com.seenotkeep.share;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "shares")
public class Share {

    @Id
    private UUID id;

    @Column(name = "manage_token_hash", nullable = false, length = 64)
    private String manageTokenHash;

    /** Ciphertext only. Never plaintext. Set to NULL when the share is deleted. */
    @Column(name = "blob")
    private byte[] blob;

    @Column(name = "iv", nullable = false)
    private String iv;

    @Column(name = "recipient", nullable = false, length = 100)
    private String recipient;

    @Column(name = "purpose", nullable = false, length = 100)
    private String purpose;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "max_views")
    private Integer maxViews;

    @Column(name = "view_count", nullable = false)
    private int viewCount;

    @Column(name = "revoked_at")
    private Instant revokedAt;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected Share() {
    }

    public Share(UUID id, String manageTokenHash, byte[] blob, String iv, String recipient, String purpose,
                 Instant expiresAt, Integer maxViews, Instant createdAt) {
        this.id = id;
        this.manageTokenHash = manageTokenHash;
        this.blob = blob;
        this.iv = iv;
        this.recipient = recipient;
        this.purpose = purpose;
        this.expiresAt = expiresAt;
        this.maxViews = maxViews;
        this.viewCount = 0;
        this.createdAt = createdAt;
    }

    public UUID getId() { return id; }
    public String getManageTokenHash() { return manageTokenHash; }
    public byte[] getBlob() { return blob; }
    public String getIv() { return iv; }
    public String getRecipient() { return recipient; }
    public String getPurpose() { return purpose; }
    public Instant getExpiresAt() { return expiresAt; }
    public Integer getMaxViews() { return maxViews; }
    public int getViewCount() { return viewCount; }
    public Instant getRevokedAt() { return revokedAt; }
    public Instant getCreatedAt() { return createdAt; }
}
