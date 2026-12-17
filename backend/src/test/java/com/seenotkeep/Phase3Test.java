package com.seenotkeep;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;

import com.seenotkeep.cleanup.CleanupJob;
import com.seenotkeep.web.RateLimitFilter;

@SpringBootTest
@AutoConfigureMockMvc
class Phase3Test {

    private static final String IV = Base64.getEncoder().encodeToString(new byte[12]);
    private static final String ORIGIN = "http://localhost:5173";

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired RateLimitFilter rateLimit;
    @Autowired CleanupJob cleanup;

    @BeforeEach
    void clean() {
        rateLimit.reset();
        jdbc.update("DELETE FROM access_logs");
        jdbc.update("DELETE FROM shares");
    }

    private MockMultipartHttpServletRequestBuilder createReq() {
        MockMultipartHttpServletRequestBuilder req = multipart("/api/shares")
                .file(new MockMultipartFile("blob", "b", "application/octet-stream", new byte[]{1}));
        req.param("iv", IV).param("recipient", "R").param("purpose", "P")
                .param("expiresAt", Instant.now().plus(1, ChronoUnit.DAYS).toString());
        return req;
    }

    /** Inserts a share directly so tests can set any state. */
    private UUID insert(Instant expiresAt, Instant revokedAt, Integer maxViews, int viewCount) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO shares (id, manage_token_hash, blob, iv, recipient, purpose, expires_at,
                                    max_views, view_count, revoked_at, created_at)
                VALUES (?, ?, ?, ?, 'R', 'P', ?, ?, ?, ?, ?)""",
                id, "0".repeat(64), new byte[]{1, 2, 3}, IV, Timestamp.from(expiresAt), maxViews, viewCount,
                revokedAt == null ? null : Timestamp.from(revokedAt), Timestamp.from(Instant.now()));
        return id;
    }

    private boolean hasBlob(UUID id) {
        return jdbc.queryForObject("SELECT blob IS NOT NULL FROM shares WHERE id = ?", Boolean.class, id);
    }

    private boolean exists(UUID id) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM shares WHERE id = ?", Integer.class, id) == 1;
    }

    // ---- cleanup ----

    @Test
    void cleanupNullsBlobsOfExpiredRevokedAndExhaustedShares() {
        Instant now = Instant.now();
        UUID active = insert(now.plus(1, ChronoUnit.DAYS), null, 3, 1);
        UUID unlimited = insert(now.plus(1, ChronoUnit.DAYS), null, null, 99);
        UUID expired = insert(now.minus(1, ChronoUnit.HOURS), null, null, 0);
        UUID revoked = insert(now.plus(1, ChronoUnit.DAYS), now, null, 0);
        UUID exhausted = insert(now.plus(1, ChronoUnit.DAYS), null, 3, 3);

        CleanupJob.Result r = cleanup.run();

        assertThat(r.blobsCleared()).isEqualTo(3);
        assertThat(hasBlob(active)).isTrue();
        assertThat(hasBlob(unlimited)).isTrue();
        assertThat(hasBlob(expired)).isFalse();
        assertThat(hasBlob(revoked)).isFalse();
        assertThat(hasBlob(exhausted)).isFalse();
        // Rows are kept (status still reported) until 30 days after expiry.
        assertThat(exists(expired)).isTrue();
    }

    @Test
    void cleanupDeletesSharesAndLogsThirtyDaysAfterExpiry() {
        Instant now = Instant.now();
        UUID old = insert(now.minus(31, ChronoUnit.DAYS), null, null, 0);
        UUID recent = insert(now.minus(29, ChronoUnit.DAYS), null, null, 0);
        jdbc.update("INSERT INTO access_logs (share_id, viewed_at, result) VALUES (?, ?, 'OK')",
                old, Timestamp.from(now.minus(40, ChronoUnit.DAYS)));

        CleanupJob.Result r = cleanup.run();

        assertThat(r.sharesDeleted()).isEqualTo(1);
        assertThat(exists(old)).isFalse();
        assertThat(exists(recent)).isTrue();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM access_logs WHERE share_id = ?", Integer.class, old))
                .isZero();
    }

    @Test
    void scheduledEntryPointsRunInATransaction() {
        UUID expired = insert(Instant.now().minus(1, ChronoUnit.HOURS), null, null, 0);
        cleanup.onStartup();
        assertThat(hasBlob(expired)).isFalse();
    }

    // ---- rate limiting ----

    @Test
    void publicEndpointsAllow30PerMinutePerIpThenReturn429() throws Exception {
        String path = "/api/s/" + UUID.randomUUID();
        for (int i = 0; i < 30; i++) {
            mvc.perform(get(path).header("CF-Connecting-IP", "203.0.113.1")).andExpect(status().isNotFound());
        }
        mvc.perform(post(path + "/open").header("CF-Connecting-IP", "203.0.113.1"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.error").value("RATE_LIMITED"))
                .andExpect(jsonPath("$.message").isString());
        // A different client is unaffected.
        mvc.perform(get(path).header("CF-Connecting-IP", "203.0.113.2")).andExpect(status().isNotFound());
    }

    @Test
    void createAllows10PerMinutePerIpThenReturns429() throws Exception {
        for (int i = 0; i < 10; i++) {
            mvc.perform(createReq().header("CF-Connecting-IP", "203.0.113.9")).andExpect(status().isCreated());
        }
        mvc.perform(createReq().header("CF-Connecting-IP", "203.0.113.9"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error").value("RATE_LIMITED"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM shares", Integer.class)).isEqualTo(10);
    }

    @Test
    void spoofedXForwardedForDoesNotBypassRateLimit() throws Exception {
        String path = "/api/s/" + UUID.randomUUID();
        for (int i = 0; i < 30; i++) {
            mvc.perform(get(path).header("CF-Connecting-IP", "203.0.113.50")
                    .header("X-Forwarded-For", "10.9.8." + i)).andExpect(status().isNotFound());
        }
        mvc.perform(get(path).header("CF-Connecting-IP", "203.0.113.50")
                        .header("X-Forwarded-For", "192.0.2.123"))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    void manageEndpointsAndHealthAreNotRateLimited() throws Exception {
        for (int i = 0; i < 40; i++) {
            mvc.perform(get("/api/health")).andExpect(status().isOk());
        }
    }

    // ---- CORS ----

    @Test
    void corsAllowsConfiguredFrontendOrigin() throws Exception {
        mvc.perform(options("/api/shares/" + UUID.randomUUID())
                        .header("Origin", ORIGIN)
                        .header("Access-Control-Request-Method", "DELETE")
                        .header("Access-Control-Request-Headers", "X-Manage-Token"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", ORIGIN));
        mvc.perform(get("/api/health").header("Origin", ORIGIN))
                .andExpect(header().string("Access-Control-Allow-Origin", ORIGIN));
    }

    @Test
    void corsExposesRetryAfterOnCrossOrigin429() throws Exception {
        String path = "/api/s/" + UUID.randomUUID();
        for (int i = 0; i < 30; i++) {
            mvc.perform(get(path).header("Origin", ORIGIN).header("CF-Connecting-IP", "203.0.113.77"))
                    .andExpect(status().isNotFound())
                    .andExpect(header().string("Access-Control-Expose-Headers", "Retry-After"));
        }
        mvc.perform(get(path).header("Origin", ORIGIN).header("CF-Connecting-IP", "203.0.113.77"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().string("Access-Control-Allow-Origin", ORIGIN))
                .andExpect(header().string("Access-Control-Expose-Headers", "Retry-After"))
                .andExpect(header().exists("Retry-After"));
        // Other origins get neither.
        mvc.perform(get("/api/health").header("Origin", "https://evil.example"))
                .andExpect(header().doesNotExist("Access-Control-Expose-Headers"));
    }

    @Test
    void corsRejectsOtherOrigins() throws Exception {
        mvc.perform(options("/api/shares")
                        .header("Origin", "https://evil.example")
                        .header("Access-Control-Request-Method", "POST"))
                .andExpect(status().isForbidden())
                .andExpect(header().doesNotExist("Access-Control-Allow-Origin"));
        mvc.perform(get("/api/health").header("Origin", "https://evil.example"))
                .andExpect(status().isForbidden());
    }

    // ---- headers and error format ----

    @Test
    void publicEndpointsSendNoStoreAndNoReferrer() throws Exception {
        UUID id = insert(Instant.now().plus(1, ChronoUnit.DAYS), null, null, 0);
        mvc.perform(get("/api/s/" + id))
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("Referrer-Policy", "no-referrer"));
        mvc.perform(post("/api/s/" + id + "/open"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("Referrer-Policy", "no-referrer"));
        mvc.perform(get("/api/s/" + UUID.randomUUID()))
                .andExpect(header().string("Cache-Control", "no-store"));
    }

    @Test
    void unknownRoutesAndWrongMethodsUseJsonErrorBody() throws Exception {
        mvc.perform(get("/api/nope"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("NOT_FOUND"))
                .andExpect(jsonPath("$.message").isString());
        mvc.perform(get("/api/s/" + UUID.randomUUID() + "/open"))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(jsonPath("$.error").value("METHOD_NOT_ALLOWED"));
    }
}
