package com.seenotkeep;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

import com.seenotkeep.share.Tokens;

class TokensTest {

    @Test
    void tokensAreUniqueAndMatchOnlyTheirOwnHash() {
        String a = Tokens.newManageToken();
        String b = Tokens.newManageToken();
        assertThat(a).isNotEqualTo(b).doesNotContain("=", "+", "/");
        assertThat(Tokens.sha256Hex(a)).hasSize(64);
        assertThat(Tokens.matches(a, Tokens.sha256Hex(a))).isTrue();
        assertThat(Tokens.matches(b, Tokens.sha256Hex(a))).isFalse();
        assertThat(Tokens.matches(null, Tokens.sha256Hex(a))).isFalse();
    }
}
