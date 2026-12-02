package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.AppLimits;
import com.hourglass.service.PlatformSettingKey;
import com.hourglass.service.PlatformSettings;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 运行时可配置限制：登录后下发给前端，避免「后端已改、前端还写死 10MB/30 天」。
 *
 * <p>只读、无业务数据；前端在 startAuthenticatedApp 里拉一次并缓存。
 */
@RestController
public class MetaController {

    @Value("${app.upload.max-bytes:" + AppLimits.UPLOAD_MAX_BYTES + "}")
    private long uploadMaxBytes = AppLimits.UPLOAD_MAX_BYTES;
    @Value("${app.upload.max-files:" + AppLimits.UPLOAD_MAX_FILES + "}")
    private int uploadMaxFiles = AppLimits.UPLOAD_MAX_FILES;
    @Value("${app.upload.comment-max-files:" + AppLimits.UPLOAD_COMMENT_MAX_FILES + "}")
    private int uploadCommentMaxFiles = AppLimits.UPLOAD_COMMENT_MAX_FILES;
    @Value("${app.upload.allowed-ext:" + AppLimits.UPLOAD_ALLOWED_EXT + "}")
    private String uploadAllowedExt = AppLimits.UPLOAD_ALLOWED_EXT;
    @Value("${app.trash.retain-days:" + AppLimits.TRASH_RETAIN_DAYS + "}")
    private int trashRetainDaysDefault = AppLimits.TRASH_RETAIN_DAYS;
    @Value("${app.share.default-days:" + AppLimits.SHARE_DEFAULT_DAYS + "}")
    private int shareDefaultDaysDefault = AppLimits.SHARE_DEFAULT_DAYS;

    /** 平台设置里的运行参数优先；脱离 Spring 的单测未注入时退回字段默认值 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlatformSettings platformSettings;

    private int trashRetainDays() {
        return platformSettings == null
                ? trashRetainDaysDefault
                : platformSettings.getInt(PlatformSettingKey.TRASH_RETAIN_DAYS);
    }

    private int shareDefaultDays() {
        return platformSettings == null
                ? shareDefaultDaysDefault
                : platformSettings.getInt(PlatformSettingKey.SHARE_DEFAULT_DAYS);
    }

    @GetMapping("/api/meta")
    public ApiResult<Map<String, Object>> meta() {
        Map<String, Object> upload = new LinkedHashMap<String, Object>();
        upload.put("maxBytes", uploadMaxBytes);
        upload.put("maxFiles", uploadMaxFiles);
        upload.put("commentMaxFiles", uploadCommentMaxFiles);
        upload.put("allowedExt", new ArrayList<String>(AppLimits.parseExt(uploadAllowedExt)));

        Map<String, Object> trash = new LinkedHashMap<String, Object>();
        trash.put("retainDays", trashRetainDays());

        Map<String, Object> share = new LinkedHashMap<String, Object>();
        share.put("defaultDays", Math.max(1, Math.min(365, shareDefaultDays())));

        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("upload", upload);
        data.put("trash", trash);
        data.put("share", share);
        return ApiResult.ok(data);
    }
}