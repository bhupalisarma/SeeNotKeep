package com.seenotkeep.share;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Owner operations, authorised by the manage token. A wrong or missing token is
 * indistinguishable from an unknown id (both return empty), so existence is not revealed.
 */
@Service
public class ManageService {

    // Compared against when the id is unknown so both paths do the same hashing work.
    private static final String DUMMY_HASH = Tokens.sha256Hex("seenotkeep-no-such-share");

    private final ShareRepository shares;
    private final AccessLogRepository logs;
    private final Clock clock;

    public ManageService(ShareRepository shares, AccessLogRepository logs, Clock clock) {
        this.shares = shares;
        this.logs = logs;
        this.clock = clock;
    }

    public record LogEntry(Instant viewedAt, String ip, String userAgent, AccessResult result) { }

    public record ManageView(UUID id, ShareStatus status, Instant expiresAt, Integer maxViews, int viewCount,
                             Instant createdAt, Instant revokedAt, String recipient, String purpose,
                             List<LogEntry> logs) { }

    @Transactional(readOnly = true)
    public Optional<ManageView> details(String rawId, String token) {
        return authorise(rawId, token).map(d -> new ManageView(
                d.id(), d.state().statusAt(clock.instant()), d.expiresAt(), d.maxViews(), d.viewCount(),
                d.createdAt(), d.revokedAt(), d.recipient(), d.purpose(),
                logs.findTop500ByShareIdOrderByViewedAtDescIdDesc(d.id()).stream()
                        .map(l -> new LogEntry(l.getViewedAt(), l.getIp(), l.getUserAgent(), l.getResult()))
                        .toList()));
    }

    /** Returns false if the share is unknown or the token is wrong. Idempotent. */
    @Transactional
    public boolean revoke(String rawId, String token) {
        Optional<ShareDetails> details = authorise(rawId, token);
        details.ifPresent(d -> shares.revoke(d.id(), clock.instant()));
        return details.isPresent();
    }

    private Optional<ShareDetails> authorise(String rawId, String token) {
        Optional<ShareDetails> details = ShareService.parseId(rawId).flatMap(shares::findDetails);
        String storedHash = details.map(ShareDetails::manageTokenHash).orElse(DUMMY_HASH);
        boolean ok = Tokens.matches(token, storedHash);
        return ok ? details : Optional.empty();
    }
}
