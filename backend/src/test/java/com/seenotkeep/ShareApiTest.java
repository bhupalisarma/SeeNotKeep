package com.seenotkeep;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;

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
import com.seenotkeep.share.Tokens;

@SpringBootTest
@AutoConfigureMockMvc
class ShareApiTest {

    private static final String IV = Base64.getEncoder().encodeToString(new byte[12]);

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    RateLimitFilter rateLimit;

    @BeforeEach
    void clean() {
        rateLimit.reset();
        jdbc.update("DELETE FROM access_logs");
        jdbc.update("DELETE FROM shares");
    }

    private MockMultipartHttpServletRequestBuilder createRequest(byte[] blob, Map<String, String> fields) {
        MockMultipartHttpServletRequestBuilder req = multipart("/api/shares")
                .file(new MockMultipartFile("blob", "blob.bin", "application/octet-stream", blob));
        fields.forEach(req::param);
        return req;
    }

    private Map<String, String> validFields() {
        return Map.of(
                "iv", IV,
                "recipient", "Ravi (landlord)",
                "purpose", "Rental agreement",
                "expiresAt", Instant.now().plus(2, ChronoUnit.DAYS).toString(),
                "maxViews", "3");
    }

    private String createValidShare() throws Exception {
        MvcResult res = mvc.perform(createRequest(new byte[]{1, 2, 3}, validFields()))
                .andExpect(status().isCreated())
                .andReturn();
        return JsonPath.read(res.getResponse().getContentAsString(), "$.id");
    }

    @Test
    void createValidShareReturnsIdTokenAndStoresOnlyTokenHash() throws Exception {
        MvcResult res = mvc.perform(createRequest(new byte[]{1, 2, 3}, validFields()))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").isString())
                .andExpect(jsonPath("$.manageToken").isString())
                .andExpect(jsonPath("$.expiresAt").isString())
                .andReturn();

        String body = res.getResponse().getContentAsString();
        String id = JsonPath.read(body, "$.id");
        String token = JsonPath.read(body, "$.manageToken");

        assertThat(Base64.getUrlDecoder().decode(token)).hasSize(32);
        Map<String, Object> row = jdbc.queryForMap("SELECT * FROM shares WHERE id = ?", UUID.fromString(id));
        assertThat(row.get("manage_token_hash")).isEqualTo(Tokens.sha256Hex(token));
        assertThat(row.get("manage_token_hash")).isNotEqualTo(token);
        assertThat((byte[]) row.get("blob")).containsExactly(1, 2, 3);
        assertThat(row.get("view_count")).isEqualTo(0);
        assertThat(row.get("max_views")).isEqualTo(3);
    }

    @Test
    void createWithoutMaxViewsMeansUnlimited() throws Exception {
        Map<String, String> fields = new java.util.HashMap<>(validFields());
        fields.remove("maxViews");
        MvcResult res = mvc.perform(createRequest(new byte[]{9}, fields))
                .andExpect(status().isCreated()).andReturn();
        String id = JsonPath.read(res.getResponse().getContentAsString(), "$.id");
        assertThat(jdbc.queryForObject("SELECT max_views FROM shares WHERE id = ?", Integer.class,
                UUID.fromString(id))).isNull();
    }

    @Test
    void createRejectsExpiryInThePast() throws Exception {
        Map<String, String> fields = new java.util.HashMap<>(validFields());
        fields.put("expiresAt", Instant.now().minus(1, ChronoUnit.MINUTES).toString());
        mvc.perform(createRequest(new byte[]{1}, fields))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.message").isString());
    }

    @Test
    void createRejectsExpiryMoreThan366DaysAhead() throws Exception {
        Map<String, String> fields = new java.util.HashMap<>(validFields());
        fields.put("expiresAt", Instant.now().plus(367, ChronoUnit.DAYS).toString());
        mvc.perform(createRequest(new byte[]{1}, fields))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("VALIDATION_ERROR"));
    }

    @Test
    void createRejectsMalformedExpiry() throws Exception {
        Map<String, String> fields = new java.util.HashMap<>(validFields());
        fields.put("expiresAt", "next tuesday");
        mvc.perform(createRequest(new byte[]{1}, fields))
                .andExpect(status().isBadRequest());
    }

    @Test
    void createRejectsOversizedBlob() throws Exception {
        byte[] tooBig = new byte[5 * 1024 * 1024 + 1];
        mvc.perform(createRequest(tooBig, validFields()))
                .andExpect(status().isContentTooLarge())
                .andExpect(jsonPath("$.error").value("PAYLOAD_TOO_LARGE"));
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM shares", Integer.class)).isZero();
    }

    @Test
    void createAcceptsBlobOfExactly5MB() throws Exception {
        mvc.perform(createRequest(new byte[5 * 1024 * 1024], validFields()))
                .andExpect(status().isCreated());
    }

    @Test
    void createRejectsBlankOrLongRecipientAndPurpose() throws Exception {
        Map<String, String> blank = new java.util.HashMap<>(validFields());
        blank.put("recipient", "   ");
        mvc.perform(createRequest(new byte[]{1}, blank)).andExpect(status().isBadRequest());

        Map<String, String> tooLong = new java.util.HashMap<>(validFields());
        tooLong.put("purpose", "x".repeat(101));
        mvc.perform(createRequest(new byte[]{1}, tooLong)).andExpect(status().isBadRequest());
    }

    @Test
    void createRejectsBadIvAndZeroMaxViews() throws Exception {
        Map<String, String> badIv = new java.util.HashMap<>(validFields());
        badIv.put("iv", "not-base64!!");
        mvc.perform(createRequest(new byte[]{1}, badIv)).andExpect(status().isBadRequest());

        Map<String, String> zeroViews = new java.util.HashMap<>(validFields());
        zeroViews.put("maxViews", "0");
        mvc.perform(createRequest(new byte[]{1}, zeroViews)).andExpect(status().isBadRequest());
    }

    @Test
    void createRejectsMissingBlob() throws Exception {
        MockMultipartHttpServletRequestBuilder req = multipart("/api/shares");
        validFields().forEach(req::param);
        mvc.perform(req)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("VALIDATION_ERROR"));
    }

    @Test
    void statusIsActiveAndDoesNotCountAView() throws Exception {
        String id = createValidShare();
        mvc.perform(get("/api/s/" + id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.expiresAt").isString());
        mvc.perform(get("/api/s/" + id)).andExpect(status().isOk());
        assertThat(jdbc.queryForObject("SELECT view_count FROM shares WHERE id = ?", Integer.class,
                UUID.fromString(id))).isZero();
    }

    @Test
    void statusReportsExpiredEvenBeforeCleanupRuns() throws Exception {
        String id = createValidShare();
        jdbc.update("UPDATE shares SET expires_at = ? WHERE id = ?",
                java.sql.Timestamp.from(Instant.now().minusSeconds(5)), UUID.fromString(id));
        mvc.perform(get("/api/s/" + id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("EXPIRED"));
    }

    @Test
    void statusReportsRevokedAndLimitReached() throws Exception {
        String revoked = createValidShare();
        jdbc.update("UPDATE shares SET revoked_at = CURRENT_TIMESTAMP, blob = NULL WHERE id = ?",
                UUID.fromString(revoked));
        mvc.perform(get("/api/s/" + revoked)).andExpect(jsonPath("$.status").value("REVOKED"));

        String limited = createValidShare();
        jdbc.update("UPDATE shares SET view_count = 3 WHERE id = ?", UUID.fromString(limited));
        mvc.perform(get("/api/s/" + limited)).andExpect(jsonPath("$.status").value("LIMIT_REACHED"));
    }

    @Test
    void statusUnknownOrMalformedIdIsNotFound() throws Exception {
        mvc.perform(get("/api/s/" + UUID.randomUUID()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value("NOT_FOUND"));
        mvc.perform(get("/api/s/not-a-uuid"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value("NOT_FOUND"));
    }

    @Test
    void healthIsUp() throws Exception {
        mvc.perform(get("/api/health")).andExpect(status().isOk());
    }
}
