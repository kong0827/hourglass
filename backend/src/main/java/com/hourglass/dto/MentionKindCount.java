package com.hourglass.dto;

import lombok.Data;

/** 「我发出的提及」按对象类型的全量计数（配合筛选页签）。 */
@Data
public class MentionKindCount {

    private String kind;
    private int count;
}
