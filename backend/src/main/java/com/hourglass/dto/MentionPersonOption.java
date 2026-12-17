package com.hourglass.dto;

import lombok.Data;

/** 「我发出的提及」被 @ 人筛选项：按最近一次提及时间倒序。 */
@Data
public class MentionPersonOption {

    private String id;
    private String name;
    private int count;
}
