package com.aid.aid.service.support;

import com.aid.common.exception.ServiceException;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.sql.ResultSet;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ModelConnectionStoreTest {
    @Test
    @SuppressWarnings("unchecked")
    void encryptedCredentialsAreBoundToModelAndRevision() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        var store = new ModelConnectionStore(jdbc, "test-deployment-secret");
        var connection = store.validate("https://gateway.example.test/", "first-test-key");
        assertEquals("https://gateway.example.test", connection.baseUrl());
        store.save(5, 1, connection);
        var invocation = mockingDetails(jdbc).getInvocations().iterator().next();
        var invocationArguments = invocation.getArguments();
        String ciphertext = (String) invocationArguments[4];
        assertFalse(ciphertext.contains(connection.apiKey()));
        assertFalse(connection.toString().contains(connection.apiKey()));

        ResultSet row = mock(ResultSet.class);
        when(row.getString("base_url")).thenReturn(connection.baseUrl());
        when(row.getString("encrypted_key")).thenReturn(ciphertext);
        when(jdbc.query(anyString(), any(RowMapper.class), anyLong(), anyLong()))
                .thenAnswer(call -> List.of(((RowMapper<?>) call.getArgument(1)).mapRow(row, 0)));
        assertEquals(connection, store.load(5, 1));
        assertThrows(ServiceException.class, () -> store.load(5, 2));
        assertThrows(ServiceException.class, () -> store.load(6, 1));
    }

    @Test
    void requiresACompleteConnectionWithoutEmbeddedCredentials() {
        var store = new ModelConnectionStore(mock(JdbcTemplate.class), "test-deployment-secret");
        assertThrows(ServiceException.class, () -> store.validate("https://gateway.example.test/", ""));
        assertThrows(ServiceException.class, () -> store.validate("https://user:pass@gateway.example.test/", "key"));
        assertThrows(ServiceException.class, () -> store.validate("https://gateway.example.test/?key=secret", "key"));
    }
}
