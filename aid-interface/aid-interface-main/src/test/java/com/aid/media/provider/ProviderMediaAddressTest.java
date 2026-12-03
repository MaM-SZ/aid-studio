package com.aid.media.provider;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ProviderMediaAddressTest {
    @Test
    void acceptsRegisteredStoragePathInPreflightAndSignedUrlForDelivery() {
        assertTrue(ProviderMediaAddress.isWebAddress("/upload/canvas/%E5%9B%BE.png", true, true));
        assertFalse(ProviderMediaAddress.isWebAddress("/upload/canvas/%E5%9B%BE.png", true, false));
        assertTrue(ProviderMediaAddress.isWebAddress("https://assets.example/canvas/ref.png?sign=valid", true, false));
        assertFalse(ProviderMediaAddress.isWebAddress("http://assets.example/ref.png", true, true));
        assertTrue(ProviderMediaAddress.isWebAddress("http://assets.example/ref.png", false, false));
    }

    @Test
    void rejectsUnsafeRelativeAndAbsoluteReferencesInBothPhases() {
        for (String input : java.util.List.of("//external.example/ref.png", "/upload/%2e%2e/ref.png",
                "/%2fexternal.example/ref.png", "/upload/%5csecret.png", "/upload/raw path.png",
                "/upload/ref.png?token=unsafe", "file:///tmp/ref.png", "https://user@assets.example/ref.png",
                "https://assets.example/ref.png#fragment")) {
            assertFalse(ProviderMediaAddress.isWebAddress(input, true, true), input);
            assertFalse(ProviderMediaAddress.isWebAddress(input, true, false), input);
        }
    }
}
