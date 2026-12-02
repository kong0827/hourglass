package com.hourglass.controller;

import com.hourglass.common.AppLimits;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Arrays;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

class MetaControllerTest {

    @Test
    @SuppressWarnings("unchecked")
    void metaReturnsConfiguredLimitsAndNormalizedExtensions() {
        MetaController controller = new MetaController();
        ReflectionTestUtils.setField(controller, "uploadMaxBytes", 3L);
        ReflectionTestUtils.setField(controller, "uploadMaxFiles", 7);
        ReflectionTestUtils.setField(controller, "uploadCommentMaxFiles", 2);
        ReflectionTestUtils.setField(controller, "uploadAllowedExt", " .TXT , Pdf,txt ");
        ReflectionTestUtils.setField(controller, "trashRetainDaysDefault", 9);
        ReflectionTestUtils.setField(controller, "shareDefaultDaysDefault", 14);

        Map<String, Object> data = controller.meta().getData();
        Map<String, Object> upload = (Map<String, Object>) data.get("upload");
        assertEquals(3L, upload.get("maxBytes"));
        assertEquals(7, upload.get("maxFiles"));
        assertEquals(2, upload.get("commentMaxFiles"));
        assertEquals(Arrays.asList("txt", "pdf"), upload.get("allowedExt"));
        assertEquals(9, ((Map<String, Object>) data.get("trash")).get("retainDays"));
        assertEquals(14, ((Map<String, Object>) data.get("share")).get("defaultDays"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void shareDaysOutsideRangeAreClamped() {
        MetaController controller = new MetaController();
        ReflectionTestUtils.setField(controller, "shareDefaultDaysDefault", 0);

        assertEquals(1, ((Map<String, Object>) controller.meta().getData().get("share")).get("defaultDays"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void blankExtensionsFallBackToDefaults() {
        MetaController controller = new MetaController();
        ReflectionTestUtils.setField(controller, "uploadAllowedExt", " , ");

        Map<String, Object> upload = (Map<String, Object>) controller.meta().getData().get("upload");
        assertEquals(Arrays.asList(AppLimits.UPLOAD_ALLOWED_EXT.split(",")), upload.get("allowedExt"));
    }
}