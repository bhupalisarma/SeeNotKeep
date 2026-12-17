package com.seenotkeep.share;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface AccessLogRepository extends JpaRepository<AccessLog, Long> {

    /** Newest first, capped so an unlimited-view share cannot produce an unbounded response. */
    List<AccessLog> findTop500ByShareIdOrderByViewedAtDescIdDesc(UUID shareId);
}
