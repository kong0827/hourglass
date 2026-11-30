package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 按版本带入用例：不传 caseIds 表示带入全部新候选。 */
@Data
public class VersionCaseImportRequest {

    private List<String> caseIds;
}
