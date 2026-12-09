package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.dto.WorkspaceOptionRequest;
import com.hourglass.service.OptionDictService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/** 空间级字段候选：成员可读，非查看者可加，空间主 / 管理员可删。 */
@RestController
public class OptionDictController {

    private final OptionDictService optionDictService;

    public OptionDictController(OptionDictService optionDictService) {
        this.optionDictService = optionDictService;
    }

    @GetMapping("/api/workspaces/{id}/options")
    public ApiResult<Map<String, List<String>>> list(@PathVariable String id) {
        return ApiResult.ok(optionDictService.listAll(CurrentUser.id(), id));
    }

    @PostMapping("/api/workspaces/{id}/options")
    public ApiResult<Map<String, List<String>>> add(@PathVariable String id,
                                                    @RequestBody WorkspaceOptionRequest req) {
        String kind = req == null ? null : req.getKind();
        String name = req == null ? null : req.getName();
        return ApiResult.ok(optionDictService.add(CurrentUser.id(), id, kind, name));
    }

    @DeleteMapping("/api/workspaces/{id}/options")
    public ApiResult<Map<String, List<String>>> remove(@PathVariable String id,
                                                       @RequestParam String kind,
                                                       @RequestParam String name) {
        return ApiResult.ok(optionDictService.remove(CurrentUser.id(), id, kind, name));
    }
}
