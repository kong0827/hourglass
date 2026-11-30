package com.hourglass.dto;

import lombok.Data;

import java.util.List;
import java.util.Map;

/** 项目权限档位能力：write/test 可配置，read/none 固定。 */
@Data
public class AccessPolicyDto {

    /** 当前生效值：tier → capability 数组（read/none 恒为空） */
    private Map<String, List<String>> tiers;
    /** 内置默认值，用于「恢复默认」与说明 */
    private Map<String, List<String>> defaults;
    private List<Tier> tierOptions;
    private List<Option> options;

    @Data
    public static class Tier {
        private String value;
        private String label;

        public Tier() {
        }

        public Tier(String value, String label) {
            this.value = value;
            this.label = label;
        }
    }

    @Data
    public static class Option {
        private String value;
        private String label;
        private String description;

        public Option() {
        }

        public Option(String value, String label, String description) {
            this.value = value;
            this.label = label;
            this.description = description;
        }
    }
}
