package com.seenotkeep.share;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ShareRepository extends JpaRepository<Share, UUID> {

    @Query("""
            select new com.seenotkeep.share.ShareState(
                s.expiresAt, s.revokedAt, s.maxViews, s.viewCount,
                case when s.blob is null then true else false end)
            from Share s where s.id = :id
            """)
    Optional<ShareState> findState(@Param("id") UUID id);

    @Query("""
            select new com.seenotkeep.share.ShareDetails(
                s.id, s.manageTokenHash, s.recipient, s.purpose, s.expiresAt, s.maxViews,
                s.viewCount, s.revokedAt, s.createdAt,
                case when s.blob is null then true else false end)
            from Share s where s.id = :id
            """)
    Optional<ShareDetails> findDetails(@Param("id") UUID id);

    /**
     * Consumes one view in a single atomic statement. The row lock taken by the UPDATE
     * serialises concurrent opens, so view_count can never pass max_views.
     * Returns 1 if a view was granted, 0 otherwise.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("""
            update Share s set s.viewCount = s.viewCount + 1
            where s.id = :id
              and s.revokedAt is null
              and s.blob is not null
              and s.expiresAt > :now
              and (s.maxViews is null or s.viewCount < s.maxViews)
            """)
    int consumeView(@Param("id") UUID id, @Param("now") Instant now);

    interface Payload {
        String getIv();
        byte[] getBlob();
    }

    @Query("select s.iv as iv, s.blob as blob from Share s where s.id = :id")
    Optional<Payload> findPayload(@Param("id") UUID id);

    /** Keeps the original revocation time if the share was already revoked. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update Share s set s.revokedAt = coalesce(s.revokedAt, :now), s.blob = null where s.id = :id")
    int revoke(@Param("id") UUID id, @Param("now") Instant now);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("""
            update Share s set s.blob = null
            where s.blob is not null
              and (s.expiresAt <= :now
                   or s.revokedAt is not null
                   or (s.maxViews is not null and s.viewCount >= s.maxViews))
            """)
    int clearUnviewableBlobs(@Param("now") Instant now);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "DELETE FROM shares WHERE expires_at < :cutoff", nativeQuery = true)
    int deleteExpiredBefore(@Param("cutoff") Instant cutoff);
}
