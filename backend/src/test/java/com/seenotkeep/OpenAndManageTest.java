package com.seenotkeep;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;

import com.jayway.jsonpath.JsonPath;
import com.seenotkeep.web.RateLimitFilter;

@SpringBootTest
@AutoConfigureMockMvc
class OpenAndManageTest {

    private static final byte[] CIPHERTEXT = {10, 20, 30, 40};
    private static final String IV = Base64.getEncoder().encodeToString(new byte[12]);

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    RateLimitFilter rateLimit;

    record Created(String id, String token) {
        UUID uuid() { return UUID.fromString(id); }
    }

    @BeforeEach
    void clean() {
        rateLimit.reset();
        jdbc.update("DELETE FROM access_logs");
        jdbc.update("DELETE FROM shares");
    }

    private Created create(Integer maxViews) throws Exception {
        MockMultipartHttpServletRequestBuilder req = multipart("/api/shares")
                .file(new MockMultipartFile("blob", "b", "application/octet-stream", CIPHERTEXT));
        req.param("iv", IV).param("recipient", "Asha").param("purpose", "Hotel check-in")
                .param("expiresAt", Instant.now().plus(1, ChronoUnit.DAYS).toString());
        if (maxViews != null) {
            req.param("maxViews", maxViews.toString());
        }
        String body = mvc.perform(req).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return new Created(JsonPath.read(body, "$.id"), JsonPath.read(body, "$.manageToken"));
    }

    private List<String> logResults(UUID id) {
        return jdbc.queryForList("SELECT result FROM access_logs WHERE share_id = ? ORDER BY id", String.class, id);
    }

    private int viewCount(UUID id) {
        return jdbc.queryForObject("SELECT view_count FROM shares WHERE id = ?", Integer.class, id);
    }

    // ---- open ----

    @Test
    void openReturnsCiphertextIncrementsViewCountAndLogsOk() throws Exception {
        Created s = create(3);
        mvc.perform(post("/api/s/" + s.id() + "/open")
                        .header("CF-Connecting-IP", "203.0.113.7")
                        .header("X-Forwarded-For", "198.51.100.66, 10.0.0.1")
                        .header("User-Agent", "TestBrowser/1.0"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.iv").value(IV))
                .andExpect(jsonPath("$.blob").value(Base64.getEncoder().encodeToString(CIPHERTEXT)));

        assertThat(viewCount(s.uuid())).isEqualTo(1);
        var log = jdbc.queryForMap("SELECT * FROM access_logs WHERE share_id = ?", s.uuid());
        assertThat(log.get("result")).isEqualTo("OK");
        assertThat(log.get("ip")).isEqualTo("203.0.113.7");
        assertThat(log.get("user_agent")).isEqualTo("TestBrowser/1.0");
        assertThat(log.get("viewed_at")).isNotNull();
    }

    @Test
    void openExpiredReturns410AndLogsExpired() throws Exception {
        Created s = create(null);
        jdbc.update("UPDATE shares SET expires_at = ? WHERE id = ?",
                Timestamp.from(Instant.now().minusSeconds(1)), s.uuid());
        mvc.perform(post("/api/s/" + s.id() + "/open"))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.status").value("EXPIRED"))
                .andExpect(jsonPath("$.blob").doesNotExist());
        assertThat(logResults(s.uuid())).containsExactly("EXPIRED");
        assertThat(viewCount(s.uuid())).isZero();
    }

    @Test
    void openRevokedReturns410AndLogsRevoked() throws Exception {
        Created s = create(null);
        mvc.perform(delete("/api/shares/" + s.id()).header("X-Manage-Token", s.token()))
                .andExpect(status().isNoContent());
        mvc.perform(post("/api/s/" + s.id() + "/open"))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.status").value("REVOKED"));
        assertThat(logResults(s.uuid())).containsExactly("REVOKED");
    }

    @Test
    void openPastLimitReturns410AndLogsLimitReached() throws Exception {
        Created s = create(1);
        mvc.perform(post("/api/s/" + s.id() + "/open")).andExpect(status().isOk());
        mvc.perform(post("/api/s/" + s.id() + "/open"))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.status").value("LIMIT_REACHED"));
        assertThat(logResults(s.uuid())).containsExactly("OK", "LIMIT_REACHED");
        assertThat(viewCount(s.uuid())).isEqualTo(1);
    }

    @Test
    void openUnknownIdReturns404WithoutLogging() throws Exception {
        mvc.perform(post("/api/s/" + UUID.randomUUID() + "/open"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value("NOT_FOUND"));
        mvc.perform(post("/api/s/garbage/open")).andExpect(status().isNotFound());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM access_logs", Integer.class)).isZero();
    }

    @Test
    void concurrentOpensNeverExceedMaxViews() throws Exception {
        Created s = create(3);
        int threads = 20;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Integer>> results = new ArrayList<>();
        try {
            for (int i = 0; i < threads; i++) {
                results.add(pool.submit(() -> {
                    start.await();
                    return mvc.perform(post("/api/s/" + s.id() + "/open")).andReturn().getResponse().getStatus();
                }));
            }
            start.countDown();
            List<Integer> codes = new ArrayList<>();
            for (Future<Integer> f : results) {
                codes.add(f.get(60, TimeUnit.SECONDS));
            }
            assertThat(codes).filteredOn(c -> c == 200).hasSize(3);
            assertThat(codes).filteredOn(c -> c == 410).hasSize(17);
        } finally {
            pool.shutdownNow();
        }
        assertThat(viewCount(s.uuid())).isEqualTo(3);
        assertThat(logResults(s.uuid())).filteredOn("OK"::equals).hasSize(3);
        assertThat(logResults(s.uuid())).filteredOn("LIMIT_REACHED"::equals).hasSize(17);
    }

    // ---- manage ----

    @Test
    void manageWithCorrectTokenReturnsDetailsAndLogs() throws Exception {
        Created s = create(5);
        mvc.perform(post("/api/s/" + s.id() + "/open").header("User-Agent", "UA-1")).andExpect(status().isOk());

        mvc.perform(get("/api/shares/" + s.id()).header("X-Manage-Token", s.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.recipient").value("Asha"))
                .andExpect(jsonPath("$.purpose").value("Hotel check-in"))
                .andExpect(jsonPath("$.maxViews").value(5))
                .andExpect(jsonPath("$.viewCount").value(1))
                .andExpect(jsonPath("$.createdAt").isString())
                .andExpect(jsonPath("$.expiresAt").isString())
                .andExpect(jsonPath("$.logs.length()").value(1))
                .andExpect(jsonPath("$.logs[0].result").value("OK"))
                .andExpect(jsonPath("$.logs[0].userAgent").value("UA-1"))
                .andExpect(jsonPath("$.blob").doesNotExist())
                .andExpect(jsonPath("$.manageTokenHash").doesNotExist());
    }

    @Test
    void manageWithWrongOrMissingTokenReturns404() throws Exception {
        Created s = create(null);
        Created other = create(null);

        mvc.perform(get("/api/shares/" + s.id()).header("X-Manage-Token", other.token()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("NOT_FOUND"));
        mvc.perform(get("/api/shares/" + s.id())).andExpect(status().isNotFound());
        mvc.perform(get("/api/shares/" + UUID.randomUUID()).header("X-Manage-Token", s.token()))
                .andExpect(status().isNotFound());

        mvc.perform(delete("/api/shares/" + s.id()).header("X-Manage-Token", "wrong"))
                .andExpect(status().isNotFound());
        mvc.perform(delete("/api/shares/" + s.id())).andExpect(status().isNotFound());
        assertThat(jdbc.queryForObject("SELECT revoked_at FROM shares WHERE id = ?", Timestamp.class, s.uuid()))
                .isNull();
    }

    @Test
    void revokeNullsBlobSetsRevokedAtAndIsIdempotent() throws Exception {
        Created s = create(null);
        mvc.perform(delete("/api/shares/" + s.id()).header("X-Manage-Token", s.token()))
                .andExpect(status().isNoContent());

        var row = jdbc.queryForMap("SELECT blob, revoked_at FROM shares WHERE id = ?", s.uuid());
        assertThat(row.get("blob")).isNull();
        assertThat(row.get("revoked_at")).isNotNull();

        mvc.perform(delete("/api/shares/" + s.id()).header("X-Manage-Token", s.token()))
                .andExpect(status().isNoContent());
        assertThat(jdbc.queryForMap("SELECT revoked_at FROM shares WHERE id = ?", s.uuid()).get("revoked_at"))
                .isEqualTo(row.get("revoked_at"));

        mvc.perform(get("/api/shares/" + s.id()).header("X-Manage-Token", s.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REVOKED"));
        mvc.perform(get("/api/s/" + s.id())).andExpect(jsonPath("$.status").value("REVOKED"));
    }
}
