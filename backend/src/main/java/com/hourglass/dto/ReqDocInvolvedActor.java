package com.hourglass.dto;

import lombok.Data;

/** 讨论串的参与人（按首次发言排序，同一人只出现一次） */
@Data
public class ReqDocInvolvedActor {

    private String rootId;
    private String userId;
}
