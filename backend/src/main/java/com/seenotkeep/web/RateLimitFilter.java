package com.seenotkeep.web;

import java.io.IOException;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.filter.OncePerRequestFilter;

import com.seenotkeep.config.RateLimitProperties;

import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;

/**
 * Per-IP rate limits (Bucket4j, in memory): /api/s/** and POST /api/shares.
 * Keyed by the trusted client IP from {@link ClientInfo}, never by X-Forwarded-For.
 * In-memory buckets suit a single Render instance; multiple instances would each keep their own.
 */
public class RateLimitFilter extends OncePerRequestFilter {

    enum Group { PUBLIC, CREATE }

    private final RateLimitProperties props;
    private final Map<String, Bucket> buckets = new ConcurrentHashMap<>();

    public RateLimitFilter(RateLimitProperties props) {
        this.props = props;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Group group = groupFor(request);
        if (group == null) {
            chain.doFilter(request, response);
            return;
        }
        String key = group + "|" + ClientInfo.clientIp(request);
        ConsumptionProbe probe = buckets.computeIfAbsent(key, k -> newBucket(group)).tryConsumeAndReturnRemaining(1);
        if (probe.isConsumed()) {
            chain.doFilter(request, response);
            return;
        }
        long retryAfter = Math.max(1, TimeUnit.NANOSECONDS.toSeconds(probe.getNanosToWaitForRefill()) + 1);
        response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        response.setHeader("Retry-After", Long.toString(retryAfter));
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.getWriter().write(
                "{\"error\":\"RATE_LIMITED\",\"message\":\"Too many requests. Try again in " + retryAfter + " s.\"}");
    }

    static Group groupFor(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        String method = request.getMethod();
        if (HttpMethod.OPTIONS.matches(method)) {
            return null; // CORS preflights are not counted
        }
        if (path.startsWith("/api/s/")) {
            return Group.PUBLIC;
        }
        if (HttpMethod.POST.matches(method) && (path.equals("/api/shares") || path.equals("/api/shares/"))) {
            return Group.CREATE;
        }
        return null;
    }

    private Bucket newBucket(Group group) {
        int perMinute = group == Group.PUBLIC ? props.publicPerMinute() : props.createPerMinute();
        return Bucket.builder()
                .addLimit(limit -> limit.capacity(perMinute).refillGreedy(perMinute, Duration.ofMinutes(1)))
                .build();
    }

    /** Drops buckets that have fully refilled (idle clients) so memory stays bounded. */
    @Scheduled(fixedDelayString = "PT5M")
    public void evictIdle() {
        buckets.entrySet().removeIf(e -> {
            int capacity = e.getKey().startsWith(Group.PUBLIC.name()) ? props.publicPerMinute() : props.createPerMinute();
            return e.getValue().getAvailableTokens() >= capacity;
        });
    }

    /** For tests. */
    public void reset() {
        buckets.clear();
    }
}
