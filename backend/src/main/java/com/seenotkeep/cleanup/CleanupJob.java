package com.seenotkeep.cleanup;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import com.seenotkeep.share.ShareRepository;

/**
 * Removes ciphertext that can no longer be viewed and deletes old rows. Runs once at startup
 * (Render free instances sleep, so the hourly schedule may have been missed) and hourly after.
 * Expiry is still enforced on every request; this job only reclaims storage.
 */
@Component
public class CleanupJob {

    static final Duration RETENTION_AFTER_EXPIRY = Duration.ofDays(30);
    private static final Logger log = LoggerFactory.getLogger(CleanupJob.class);

    private final ShareRepository shares;
    private final Clock clock;
    private final TransactionTemplate tx;

    public CleanupJob(ShareRepository shares, Clock clock, TransactionTemplate tx) {
        this.shares = shares;
        this.clock = clock;
        this.tx = tx;
    }

    public record Result(int blobsCleared, int sharesDeleted) { }

    @EventListener(ApplicationReadyEvent.class)
    public void onStartup() {
        runSafely();
    }

    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT1H")
    public void hourly() {
        runSafely();
    }

    private void runSafely() {
        try {
            Result r = run();
            log.info("Cleanup: cleared {} blobs, deleted {} shares", r.blobsCleared(), r.sharesDeleted());
        } catch (RuntimeException e) {
            log.error("Cleanup failed", e);
        }
    }

    /** Explicit transaction: run() is also called from within this class, which bypasses @Transactional. */
    public Result run() {
        return tx.execute(status -> {
            Instant now = clock.instant();
            int cleared = shares.clearUnviewableBlobs(now);
            // access_logs rows go with their share via ON DELETE CASCADE.
            int deleted = shares.deleteExpiredBefore(now.minus(RETENTION_AFTER_EXPIRY));
            return new Result(cleared, deleted);
        });
    }
}
