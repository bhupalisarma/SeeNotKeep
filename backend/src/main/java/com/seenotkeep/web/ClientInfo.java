package com.seenotkeep.web;

import jakarta.servlet.http.HttpServletRequest;

/**
 * Client details for rate limiting and the access log.
 *
 * <p>Public traffic to a Render web service passes through Cloudflare, which sets
 * {@code CF-Connecting-IP} to the visitor's address. Per Render's documentation, a public
 * request that supplies its own {@code CF-Connecting-IP} is rejected by Cloudflare (HTTP 403),
 * so the value cannot be forged by an internet client. {@code X-Forwarded-For} is NOT used:
 * Cloudflare appends to it, so a caller controls its leftmost entry, and Render does not
 * document which position holds the real client.
 *
 * <p>When the header is absent (local development, Render private network), the TCP peer
 * address is used.
 */
public record ClientInfo(String ip, String userAgent) {

    public static final String TRUSTED_IP_HEADER = "CF-Connecting-IP";
    private static final int MAX_IP_LENGTH = 64;

    public static ClientInfo from(HttpServletRequest request) {
        return new ClientInfo(clientIp(request), request.getHeader("User-Agent"));
    }

    public static String clientIp(HttpServletRequest request) {
        String trusted = request.getHeader(TRUSTED_IP_HEADER);
        String ip = (trusted != null && !trusted.isBlank()) ? trusted.trim() : request.getRemoteAddr();
        return ip != null && ip.length() > MAX_IP_LENGTH ? ip.substring(0, MAX_IP_LENGTH) : ip;
    }
}
