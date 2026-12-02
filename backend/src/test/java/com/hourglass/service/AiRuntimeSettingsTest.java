package com.hourglass.service;

import com.hourglass.entity.AiSharedSetting;
import com.hourglass.mapper.AiSharedSettingMapper;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 超时配置：库里有值就用库，没值/越界/读失败都用环境变量默认值。 */
class AiRuntimeSettingsTest {

    private final AiSharedSettingMapper mapper = mock(AiSharedSettingMapper.class);

    private AiRuntimeSettings runtime() {
        return new AiRuntimeSettings(mapper, 10000, 90000, 200000);
    }

    @Test
    void savedOverridesWin() {
        when(mapper.select("platform", "0")).thenReturn(row(15000, 120000, 260000));

        AiRuntimeSettings r = runtime();
        assertEquals(15000, r.connectTimeoutMs());
        assertEquals(120000, r.readTimeoutMs());
        assertEquals(260000, r.streamTimeoutMs());
    }

    @Test
    void missingRowFallsBackToEnvDefaults() {
        when(mapper.select("platform", "0")).thenReturn(null);

        AiRuntimeSettings r = runtime();
        assertEquals(10000, r.connectTimeoutMs());
        assertEquals(90000, r.readTimeoutMs());
        assertEquals(200000, r.streamTimeoutMs());
    }

    @Test
    void nullColumnsFallBackPerField() {
        when(mapper.select("platform", "0")).thenReturn(row(15000, null, null));

        AiRuntimeSettings r = runtime();
        assertEquals(15000, r.connectTimeoutMs());
        assertEquals(90000, r.readTimeoutMs());
        assertEquals(200000, r.streamTimeoutMs());
    }

    @Test
    void outOfRangeOverrideIsIgnored() {
        when(mapper.select("platform", "0")).thenReturn(row(999999, 1, 99999999));

        AiRuntimeSettings r = runtime();
        assertEquals(10000, r.connectTimeoutMs());
        assertEquals(90000, r.readTimeoutMs());
        assertEquals(200000, r.streamTimeoutMs());
    }

    @Test
    void readFailureKeepsDefaults() {
        when(mapper.select("platform", "0")).thenThrow(new IllegalStateException("db down"));

        AiRuntimeSettings r = runtime();
        assertEquals(10000, r.connectTimeoutMs());
        assertEquals(90000, r.readTimeoutMs());
        assertEquals(200000, r.streamTimeoutMs());
    }

    @Test
    void refreshReloadsSavedValue() {
        when(mapper.select("platform", "0")).thenReturn(row(null, null, null));
        AiRuntimeSettings r = runtime();
        assertEquals(90000, r.readTimeoutMs());

        when(mapper.select("platform", "0")).thenReturn(row(null, 300000, 400000));
        r.refresh();
        assertEquals(300000, r.readTimeoutMs());
        assertEquals(400000, r.streamTimeoutMs());
    }

    @Test
    void valueIsCachedWithinTtl() {
        when(mapper.select("platform", "0")).thenReturn(row(null, null, null));
        AiRuntimeSettings r = runtime();
        r.readTimeoutMs();
        r.readTimeoutMs();
        r.readTimeoutMs();
        verify(mapper, times(1)).select("platform", "0");
    }

    private static AiSharedSetting row(Integer connect, Integer read, Integer stream) {
        AiSharedSetting s = new AiSharedSetting();
        s.setScope("platform");
        s.setScopeId("0");
        s.setConnectTimeoutMs(connect);
        s.setReadTimeoutMs(read);
        s.setStreamTimeoutMs(stream);
        return s;
    }
}
