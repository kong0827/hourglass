package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.AppException;
import com.hourglass.common.CurrentUser;
import com.hourglass.common.Paging;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.WeComCorp;
import com.hourglass.entity.WeComMsgLog;
import com.hourglass.entity.WeComUserBind;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WeComMsgLogMapper;
import com.hourglass.mapper.WeComUserBindMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.service.AuditService;
import com.hourglass.wecom.WeComCorpRequest;
import com.hourglass.wecom.WeComCorpService;
import com.hourglass.wecom.WeComTokenService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 平台管理员：登记企业微信企业、启停、查看绑定、代绑定、连通性测试。
 * 只允许平台管理员（/api/admin/** 已由 SecurityConfig 限制角色）。
 */
@RestController
public class WeComAdminController {

    private static final int BATCH_BIND_MAX = 200;

    private final WeComCorpService corpService;
    private final WeComTokenService tokenService;
    private final com.hourglass.wecom.WeComBindingService bindingService;
    private final WeComUserBindMapper bindMapper;
    private final WeComMsgLogMapper msgMapper;
    private final UserMapper userMapper;
    private final WorkspaceMapper workspaceMapper;
    private final AuditService audit;

    public WeComAdminController(WeComCorpService corpService, WeComTokenService tokenService,
                                com.hourglass.wecom.WeComBindingService bindingService,
                                WeComUserBindMapper bindMapper, WeComMsgLogMapper msgMapper,
                                UserMapper userMapper, WorkspaceMapper workspaceMapper,
                                AuditService audit) {
        this.corpService = corpService;
        this.tokenService = tokenService;
        this.bindingService = bindingService;
        this.bindMapper = bindMapper;
        this.msgMapper = msgMapper;
        this.userMapper = userMapper;
        this.workspaceMapper = workspaceMapper;
        this.audit = audit;
    }

    @GetMapping("/api/admin/wecom/corps")
    public ApiResult<Map<String, Object>> list() {
        List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
        for (WeComCorp corp : corpService.listAll()) {
            Map<String, Object> item = corpService.mask(corp);
            item.put("bindCount", Integer.valueOf(bindMapper.countByCorp(corp.getCorpId())));
            items.add(item);
        }
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("corps", items);
        return ApiResult.ok(data);
    }

    @PostMapping("/api/admin/wecom/corps")
    public ApiResult<Map<String, Object>> create(@Valid @RequestBody WeComCorpRequest req,
                                                 HttpServletRequest request) {
        WeComCorp corp = corpService.create(CurrentUser.id(), req);
        audit.recordCurrent(null, "wecom.corp.create", "wecom_corp", corp.getId(), corp.getCorpName(),
                true, "登记企业微信企业 " + corp.getCorpId(), request);
        return ApiResult.ok(corpService.mask(corp));
    }

    @PutMapping("/api/admin/wecom/corps/{id}")
    public ApiResult<Map<String, Object>> update(@PathVariable String id,
                                                 @Valid @RequestBody WeComCorpRequest req,
                                                 HttpServletRequest request) {
        WeComCorp corp = corpService.update(id, req);
        tokenService.invalidate(corp.getCorpId());
        audit.recordCurrent(null, "wecom.corp.update", "wecom_corp", id, corp.getCorpName(),
                true, "修改企业微信企业配置", request);
        return ApiResult.ok(corpService.mask(corp));
    }

    @PostMapping("/api/admin/wecom/corps/{id}/status")
    public ApiResult<Map<String, Object>> status(@PathVariable String id,
                                                 @RequestBody Map<String, Object> body,
                                                 HttpServletRequest request) {
        String status = body.get("status") == null ? "" : String.valueOf(body.get("status"));
        corpService.setStatus(id, status);
        WeComCorp corp = corpService.requireCorp(id);
        tokenService.invalidate(corp.getCorpId());
        audit.recordCurrent(null, "wecom.corp.status", "wecom_corp", id, corp.getCorpName(),
                true, "state=" + corp.getStatus(), request);
        return ApiResult.ok(corpService.mask(corp));
    }

    @DeleteMapping("/api/admin/wecom/corps/{id}")
    public ApiResult<Void> delete(@PathVariable String id, HttpServletRequest request) {
        WeComCorp corp = corpService.requireCorp(id);
        corpService.delete(id);
        tokenService.invalidate(corp.getCorpId());
        audit.recordCurrent(null, "wecom.corp.delete", "wecom_corp", id, corp.getCorpName(),
                true, "删除企业微信企业登记", request);
        return ApiResult.ok();
    }

    @PostMapping("/api/admin/wecom/corps/{id}/reset-key")
    public ApiResult<Map<String, Object>> resetKey(@PathVariable String id, HttpServletRequest request) {
        String key = corpService.regenerateKey(id);
        WeComCorp corp = corpService.requireCorp(id);
        audit.recordCurrent(null, "wecom.corp.reset_key", "wecom_corp", id, corp.getCorpName(),
                true, "重置入口短键", request);
        return ApiResult.ok(corpService.mask(corp));
    }

    @GetMapping("/api/admin/wecom/corps/{id}/bindings")
    public ApiResult<Map<String, Object>> bindings(@PathVariable String id,
                                                   @RequestParam(required = false) Integer offset,
                                                   @RequestParam(required = false) Integer limit) {
        WeComCorp corp = corpService.requireCorp(id);
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        int total = bindMapper.countByCorp(corp.getCorpId());
        List<WeComUserBind> binds = total > 0 && off < total
                ? bindMapper.selectByCorpPage(corp.getCorpId(), off, lim)
                : new ArrayList<WeComUserBind>();
        Set<String> userIds = new HashSet<String>();
        for (WeComUserBind bind : binds) {
            userIds.add(bind.getUserId());
        }
        Map<String, AppUser> users = new LinkedHashMap<String, AppUser>();
        if (!userIds.isEmpty()) {
            for (AppUser user : userMapper.selectByIds(new ArrayList<String>(userIds))) {
                users.put(user.getId(), user);
            }
        }
        Set<String> enabledSpaceIds = new LinkedHashSet<String>(corpService.workspaceIdsOfCorp(corp.getCorpId()));
        Map<String, List<Map<String, Object>>> effectiveByUser = new LinkedHashMap<String, List<Map<String, Object>>>();
        List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
        for (WeComUserBind bind : binds) {
            AppUser user = users.get(bind.getUserId());
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("id", bind.getId());
            item.put("userId", bind.getUserId());
            item.put("username", user == null ? null : user.getUsername());
            item.put("displayName", user == null ? null : user.getDisplayName());
            item.put("wecomUserid", bind.getWecomUserid());
            List<Map<String, Object>> effective = effectiveByUser.get(bind.getUserId());
            if (effective == null) {
                effective = new ArrayList<Map<String, Object>>();
                if (!enabledSpaceIds.isEmpty()) {
                    for (Workspace ws : workspaceMapper.selectByUser(bind.getUserId())) {
                        if (enabledSpaceIds.contains(ws.getId())) {
                            Map<String, Object> space = new LinkedHashMap<String, Object>();
                            space.put("id", ws.getId());
                            space.put("name", ws.getName() == null ? ws.getId() : ws.getName());
                            effective.add(space);
                        }
                    }
                }
                effectiveByUser.put(bind.getUserId(), effective);
            }
            item.put("effectiveSpaces", effective);
            item.put("status", bind.getStatus());
            item.put("bindSource", bind.getBindSource());
            item.put("boundAt", bind.getBoundAt());
            item.put("lastLoginAt", bind.getLastLoginAt());
            items.add(item);
        }
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("bindings", items);
        data.put("total", Integer.valueOf(total));
        data.put("offset", Integer.valueOf(off));
        data.put("limit", Integer.valueOf(lim));
        data.put("hasMore", Boolean.valueOf(off + items.size() < total));
        return ApiResult.ok(data);
    }

    @PostMapping("/api/admin/wecom/corps/{id}/bindings")
    public ApiResult<Map<String, Object>> bind(@PathVariable String id,
                                               @RequestBody Map<String, Object> body,
                                               HttpServletRequest request) {
        WeComCorp corp = corpService.requireCorp(id);
        String userId = str(body.get("userId"));
        String wecomUserid = str(body.get("wecomUserid"));
        WeComUserBind bind = bindingService.bindByAdmin(userId, corp.getCorpId(),
                wecomUserid, CurrentUser.id());
        audit.recordCurrent(null, "wecom.bind.admin", "wecom_bind", bind.getId(), corp.getCorpName(),
                true, "代绑定 " + userId + " ↔ " + bind.getWecomUserid(), request);
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("id", bind.getId());
        data.put("wecomUserid", bind.getWecomUserid());
        return ApiResult.ok(data);
    }

    @GetMapping("/api/admin/wecom/corps/{id}/spaces")
    public ApiResult<Map<String, Object>> spaces(@PathVariable String id) {
        WeComCorp corp = corpService.requireCorp(id);
        return ApiResult.ok(spacesView(corp));
    }

    @PutMapping("/api/admin/wecom/corps/{id}/spaces")
    public ApiResult<Map<String, Object>> setSpaces(@PathVariable String id,
                                                    @RequestBody Map<String, Object> body,
                                                    HttpServletRequest request) {
        WeComCorp corp = corpService.requireCorp(id);
        List<String> workspaceIds = new ArrayList<String>();
        Object raw = body == null ? null : body.get("workspaceIds");
        if (raw instanceof List) {
            for (Object item : (List<?>) raw) {
                if (item != null) {
                    workspaceIds.add(String.valueOf(item));
                }
            }
        }
        corpService.setCorpSpaces(corp.getCorpId(), CurrentUser.id(), workspaceIds);
        audit.recordCurrent(null, "wecom.corp.spaces", "wecom_corp", id, corp.getCorpName(),
                true, "应用空间数=" + corpService.workspaceIdsOfCorp(corp.getCorpId()).size(), request);
        return ApiResult.ok(spacesView(corp));
    }

    @PostMapping("/api/admin/wecom/corps/{id}/bindings/batch")
    public ApiResult<Map<String, Object>> batchBind(@PathVariable String id,
                                                    @RequestBody Map<String, Object> body,
                                                    HttpServletRequest request) {
        WeComCorp corp = corpService.requireCorp(id);
        String text = body == null || body.get("text") == null ? "" : String.valueOf(body.get("text"));
        String[] rawLines = text.replace("\r\n", "\n").replace('\r', '\n').split("\n", -1);
        List<BatchRow> rows = new ArrayList<BatchRow>();
        for (int i = 0; i < rawLines.length; i++) {
            String line = rawLines[i].trim();
            if (line.isEmpty() || line.startsWith("#")) {
                continue;
            }
            String[] parts = line.split("[\\s,，;；\\t]+");
            if (isBatchHeader(parts)) {
                continue;
            }
            BatchRow row = new BatchRow();
            row.line = i + 1;
            if (parts.length != 2) {
                row.account = parts.length > 0 ? parts[0] : line;
                row.error = "格式应为：沙漏账号,企微UserID";
                rows.add(row);
                continue;
            }
            row.account = parts[0];
            row.wecomUserid = parts[1];
            rows.add(row);
        }
        if (rows.size() > BATCH_BIND_MAX) {
            throw AppException.badRequest("一次最多批量绑定 " + BATCH_BIND_MAX + " 条，请分批提交");
        }
        List<Map<String, Object>> results = new ArrayList<Map<String, Object>>();
        int succeeded = 0;
        int failed = 0;
        String operatorId = CurrentUser.id();
        for (BatchRow row : rows) {
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("line", Integer.valueOf(row.line));
            item.put("account", row.account == null ? "" : row.account);
            item.put("wecomUserid", row.wecomUserid == null ? "" : row.wecomUserid);
            if (row.error != null) {
                item.put("ok", Boolean.FALSE);
                item.put("error", row.error);
                results.add(item);
                failed++;
                continue;
            }
            String account = row.account.startsWith("@") ? row.account.substring(1) : row.account;
            AppUser user = userMapper.selectById(account);
            if (user == null) {
                user = userMapper.selectByUsername(account);
            }
            if (user == null) {
                item.put("ok", Boolean.FALSE);
                item.put("error", "账号不存在");
                results.add(item);
                failed++;
                continue;
            }
            item.put("userId", user.getId());
            item.put("username", user.getUsername());
            item.put("displayName", user.getDisplayName());
            try {
                WeComUserBind bind = bindingService.bindByAdmin(user.getId(), corp.getCorpId(),
                        row.wecomUserid, operatorId);
                item.put("ok", Boolean.TRUE);
                item.put("bindId", bind.getId());
                succeeded++;
            } catch (AppException ex) {
                item.put("ok", Boolean.FALSE);
                item.put("error", ex.getMessage());
                failed++;
            } catch (Exception ex) {
                item.put("ok", Boolean.FALSE);
                item.put("error", "绑定失败，请重试");
                failed++;
            }
            results.add(item);
        }
        if (succeeded > 0 || failed > 0) {
            audit.recordCurrent(null, "wecom.bind.batch", "wecom_bind", corp.getId(), corp.getCorpName(),
                    succeeded > 0, "批量绑定：成功 " + succeeded + " 条，失败 " + failed + " 条", request);
        }
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("total", Integer.valueOf(rows.size()));
        data.put("succeeded", Integer.valueOf(succeeded));
        data.put("failed", Integer.valueOf(failed));
        data.put("results", results);
        return ApiResult.ok(data);
    }

    private Map<String, Object> spacesView(WeComCorp corp) {
        Set<String> enabled = new LinkedHashSet<String>(corpService.workspaceIdsOfCorp(corp.getCorpId()));
        List<Workspace> shared = new ArrayList<Workspace>();
        List<Workspace> personal = new ArrayList<Workspace>();
        for (Workspace ws : workspaceMapper.selectAll()) {
            if ("personal".equals(ws.getType())) {
                personal.add(ws);
            } else {
                shared.add(ws);
            }
        }
        shared.addAll(personal);
        List<Map<String, Object>> workspaces = new ArrayList<Map<String, Object>>();
        for (Workspace ws : shared) {
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("id", ws.getId());
            item.put("name", ws.getName());
            item.put("type", ws.getType());
            item.put("enabled", Boolean.valueOf(enabled.contains(ws.getId())));
            workspaces.add(item);
        }
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("corpId", corp.getCorpId());
        data.put("corpName", corp.getCorpName());
        data.put("status", corp.getStatus());
        data.put("workspaces", workspaces);
        data.put("enabledCount", Integer.valueOf(enabled.size()));
        return data;
    }

    private static boolean isBatchHeader(String[] parts) {
        if (parts.length == 0) {
            return false;
        }
        String first = parts[0].toLowerCase(Locale.ROOT);
        if (first.contains("沙漏") || first.equals("账号") || first.equals("account") || first.equals("username")) {
            return true;
        }
        if (parts.length > 1) {
            String second = parts[1].toLowerCase(Locale.ROOT);
            return second.contains("企微") || second.equals("wecomuserid") || second.equals("wecom_userid");
        }
        return false;
    }

    private static final class BatchRow {
        int line;
        String account;
        String wecomUserid;
        String error;
    }

    @DeleteMapping("/api/admin/wecom/bindings/{bindId}")
    public ApiResult<Void> unbind(@PathVariable String bindId, HttpServletRequest request) {
        WeComUserBind bind = bindMapper.selectById(bindId);
        if (bind != null) {
            bindMapper.deleteById(bindId);
            audit.recordCurrent(null, "wecom.bind.delete", "wecom_bind", bindId,
                    bind.getWecomUserid(), true, "管理员解绑", request);
        }
        return ApiResult.ok();
    }

    @PostMapping("/api/admin/wecom/corps/{id}/test")
    public ApiResult<Map<String, Object>> test(@PathVariable String id) {
        WeComCorp corp = corpService.requireCorp(id);
        tokenService.token(corp);
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("ok", Boolean.TRUE);
        data.put("corpName", corp.getCorpName());
        return ApiResult.ok(data);
    }

    @GetMapping("/api/admin/wecom/corps/{id}/messages")
    public ApiResult<Map<String, Object>> messages(@PathVariable String id,
                                                   @RequestParam(required = false) Integer offset,
                                                   @RequestParam(required = false) Integer limit) {
        WeComCorp corp = corpService.requireCorp(id);
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        int total = msgMapper.countRecent(null, corp.getCorpId());
        List<WeComMsgLog> rows = total > 0 && off < total
                ? msgMapper.selectRecentPage(null, corp.getCorpId(), off, lim)
                : new ArrayList<WeComMsgLog>();
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("messages", rows);
        data.put("total", Integer.valueOf(total));
        data.put("offset", Integer.valueOf(off));
        data.put("limit", Integer.valueOf(lim));
        data.put("hasMore", Boolean.valueOf(off + rows.size() < total));
        return ApiResult.ok(data);
    }

    private static String str(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }
}