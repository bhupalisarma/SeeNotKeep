package com.seenotkeep.share;

import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.Optional;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.seenotkeep.web.ClientInfo;

@Service
public class ViewService {

    private final ShareRepository shares;
    private final AccessLogRepository logs;
    private final Clock clock;

    public ViewService(ShareRepository shares, AccessLogRepository logs, Clock clock) {
        this.shares = shares;
        this.logs = logs;
        this.clock = clock;
    }

    /** Outcome of an open attempt. Exactly one of payload / denied is set, or notFound. */
    public sealed interface OpenResult {
        record Granted(String iv, String blob) implements OpenResult { }
        record Denied(ShareStatus status) implements OpenResult { }
        record NotFound() implements OpenResult { }
    }

    @Transactional
    public OpenResult open(String rawId, ClientInfo client) {
        Optional<UUID> parsed = ShareService.parseId(rawId);
        if (parsed.isEmpty()) {
            return new OpenResult.NotFound();
        }
        UUID id = parsed.get();
        Instant now = clock.instant();

        if (shares.consumeView(id, now) == 1) {
            ShareRepository.Payload payload = shares.findPayload(id).orElseThrow();
            logs.save(new AccessLog(id, now, client.ip(), client.userAgent(), AccessResult.OK));
            return new OpenResult.Granted(payload.getIv(), Base64.getEncoder().encodeToString(payload.getBlob()));
        }

        Optional<ShareState> state = shares.findState(id);
        if (state.isEmpty()) {
            return new OpenResult.NotFound();
        }
        AccessResult reason = AccessResult.from(state.get().statusAt(now));
        logs.save(new AccessLog(id, now, client.ip(), client.userAgent(), reason));
        return new OpenResult.Denied(ShareStatus.valueOf(reason.name()));
    }
}
