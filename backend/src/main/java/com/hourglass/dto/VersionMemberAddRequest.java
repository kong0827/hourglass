package com.hourglass.dto;

import lombok.Data;

import java.util.List;

@Data
public class VersionMemberAddRequest {

    private List<String> userIds;
}
