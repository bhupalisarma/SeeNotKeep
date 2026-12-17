package com.seenotkeep.share;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.Base64;
import java.util.Optional;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.seenotkeep.config.AppProperties;
import com.seenotkeep.web.ApiException;

@Service
public class ShareService {

    private static final int MAX_TEXT = 100;
    private static final int IV_BYTES = 12;

    private final ShareRepository shares;
    private final AppProperties props;
    private final Clock clock;

    public ShareService(ShareRepository shares, AppProperties props, Clock clock) {
        this.shares = shares;
        this.props = props;
        this.clock = clock;
    }

    public record CreateCommand(byte[] blob, String iv, String recipient, String purpose,
                                String expiresAt, Integer maxViews) {
    }

    public record Created(UUID id, String manageToken, Instant expiresAt) {
    }

    @Transactional
    public Created create(CreateCommand cmd) {
        Instant now = clock.instant();

        if (cmd.blob() == null || cmd.blob().length == 0) {
            throw ApiException.badRequest("blob is required");
        }
        if (cmd.blob().length > props.maxBlobBytes()) {
            throw new ApiException(HttpStatus.CONTENT_TOO_LARGE, "PAYLOAD_TOO_LARGE",
                    "Encrypted file must be at most 5 MB");
        }
        String iv = validateIv(cmd.iv());
        String recipient = validateText("recipient", cmd.recipient());
        String purpose = validateText("purpose", cmd.purpose());
        Instant expiresAt = validateExpiry(cmd.expiresAt(), now);
        if (cmd.maxViews() != null && cmd.maxViews() < 1) {
            throw ApiException.badRequest("maxViews must be at least 1");
        }

        String token = Tokens.newManageToken();
        Share share = new Share(UUID.randomUUID(), Tokens.sha256Hex(token), cmd.blob(), iv,
                recipient, purpose, expiresAt, cmd.maxViews(), now);
        shares.save(share);
        return new Created(share.getId(), token, expiresAt);
    }

    public record StatusView(ShareStatus status, Instant expiresAt) {
    }

    @Transactional(readOnly = true)
    public StatusView status(String rawId) {
        Optional<ShareState> state = parseId(rawId).flatMap(shares::findState);
        return state
                .map(s -> new StatusView(s.statusAt(clock.instant()), s.expiresAt()))
                .orElse(new StatusView(ShareStatus.NOT_FOUND, null));
    }

    public static Optional<UUID> parseId(String rawId) {
        try {
            return Optional.of(UUID.fromString(rawId));
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
    }

    private static String validateIv(String iv) {
        if (iv == null || iv.isBlank()) {
            throw ApiException.badRequest("iv is required");
        }
        try {
            if (Base64.getDecoder().decode(iv.trim()).length != IV_BYTES) {
                throw ApiException.badRequest("iv must be 12 bytes");
            }
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("iv must be base64");
        }
        return iv.trim();
    }

    private static String validateText(String field, String value) {
        if (value == null || value.isBlank()) {
            throw ApiException.badRequest(field + " is required");
        }
        String trimmed = value.trim();
        if (trimmed.length() > MAX_TEXT) {
            throw ApiException.badRequest(field + " must be at most " + MAX_TEXT + " characters");
        }
        return trimmed;
    }

    private Instant validateExpiry(String raw, Instant now) {
        if (raw == null || raw.isBlank()) {
            throw ApiException.badRequest("expiresAt is required");
        }
        Instant expiresAt;
        try {
            expiresAt = OffsetDateTime.parse(raw.trim()).toInstant();
        } catch (DateTimeParseException e) {
            throw ApiException.badRequest("expiresAt must be an ISO-8601 timestamp with offset");
        }
        if (!expiresAt.isAfter(now)) {
            throw ApiException.badRequest("expiresAt must be in the future");
        }
        if (expiresAt.isAfter(now.plus(Duration.ofDays(props.maxExpiryDays())))) {
            throw ApiException.badRequest("expiresAt must be at most " + props.maxExpiryDays() + " days ahead");
        }
        return expiresAt;
    }
}
