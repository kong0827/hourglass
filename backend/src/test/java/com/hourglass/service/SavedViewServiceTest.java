package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.SavedViewRequest;
import com.hourglass.entity.SavedView;
import com.hourglass.mapper.SavedViewMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 缺陷视图参数白名单：提出人 / 分组方式要能随视图存取，未知字段仍然丢弃。 */
class SavedViewServiceTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private SavedViewMapper mapper;
    private SavedViewService service;

    @BeforeEach
    void setUp() {
        mapper = mock(SavedViewMapper.class);
        service = new SavedViewService(mapper);
        when(mapper.insert(any(SavedView.class))).thenAnswer(inv -> {
            SavedView v = inv.getArgument(0);
            when(mapper.selectById(v.getId())).thenReturn(v);
            return 1;
        });
    }

    @Test
    void defectViewKeepsCreatorAndGroupBy() throws Exception {
        SavedView v = service.create("U1", "S1", request("{\"scope\":\"defect\",\"creator\":\"U2\","
                + "\"groupBy\":\"creator\",\"pub\":\"published\",\"status\":\"open\"}"));

        JsonNode saved = JSON.readTree(v.getParams());
        assertEquals("U2", saved.path("creator").asText());
        assertEquals("creator", saved.path("groupBy").asText());
        assertEquals("published", saved.path("pub").asText());
        assertEquals("open", saved.path("status").asText());
        verify(mapper).insert(any(SavedView.class));
    }

    @Test
    void defectViewDropsUnknownFields() throws Exception {
        SavedView v = service.create("U1", "S1", request("{\"scope\":\"defect\",\"creator\":\"U2\","
                + "\"junk\":\"x\"}"));

        JsonNode saved = JSON.readTree(v.getParams());
        assertEquals("defect", saved.path("scope").asText());
        assertEquals("U2", saved.path("creator").asText());
        assertFalse(saved.has("junk"));
        assertTrue(saved.has("creator"));
    }

    @Test
    void defectGroupByMustBeKnownDimension() {
        SavedViewRequest req = request("{\"scope\":\"defect\",\"groupBy\":\"nonsense\"}");
        assertThrows(AppException.class, () -> service.create("U1", "S1", req));
    }

    private static SavedViewRequest request(String params) {
        SavedViewRequest req = new SavedViewRequest();
        req.setName("视图");
        req.setParams(params);
        return req;
    }
}