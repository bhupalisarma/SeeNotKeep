package com.seenotkeep.share;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "access_logs")
public class AccessLog {

    static final int MAX_IP = 64;
    static final int MAX_USER_AGENT = 512;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "share_id", nullable = false)
    private UUID shareId;

    @Column(name = "viewed_at", nullable = false)
    private Instant viewedAt;

    @Column(name = "ip", length = MAX_IP)
    private String ip;

    @Column(name = "user_agent", length = MAX_USER_AGENT)
    private String userAgent;

    @Enumerated(EnumType.STRING)
    @Column(name = "result", nullable = false, length = 20)
    private AccessResult result;

    protected AccessLog() {
    }

    public AccessLog(UUID shareId, Instant viewedAt, String ip, String userAgent, AccessResult result) {
        this.shareId = shareId;
        this.viewedAt = viewedAt;
        this.ip = truncate(ip, MAX_IP);
        this.userAgent = truncate(userAgent, MAX_USER_AGENT);
        this.result = result;
    }

    private static String truncate(String value, int max) {
        return value == null || value.length() <= max ? value : value.substring(0, max);
    }

    public Long getId() { return id; }
    public UUID getShareId() { return shareId; }
    public Instant getViewedAt() { return viewedAt; }
    public String getIp() { return ip; }
    public String getUserAgent() { return userAgent; }
    public AccessResult getResult() { return result; }
}
