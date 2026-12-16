package com.hourglass.service;

import com.hourglass.common.Texts;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 文档编辑占用租约（轻量、单机内存）：实时协同不做的情况下避免多人同时改同一篇正文。
 * 租约 90 秒有效，编辑中前端每 30 秒续约；可主动释放，也可由他人显式接管。
 * 只做提示与前端锁的软约束，不替代保存时的乐观锁（409）。
 */
@Service
public class DocEditLeaseService {

    private static final Logger log = LoggerFactory.getLogger(DocEditLeaseService.class);

    /** 租约有效期：超过即视为过期，可被他人获取 */
    public static final long TTL_MS = 90_000L;

    private static final class Lease {
        String workspaceId;
        String docId;
        String userId;
        String userName;
        String clientId;
        long acquiredAt;
        long expiresAt;
    }

    private final SseService sseService;
    private final Map<String, Lease> leases = new ConcurrentHashMap<String, Lease>();

    public DocEditLeaseService(SseService sseService) {
        this.sseService = sseService;
    }

    private static String key(String workspaceId, String docId) {
        return workspaceId + ":" + docId;
    }

    private Lease active(String workspaceId, String docId) {
        Lease cur = leases.get(key(workspaceId, docId));
        if (cur != null && cur.expiresAt <= System.currentTimeMillis()) {
            leases.remove(key(workspaceId, docId), cur);
            return null;
        }
        return cur;
    }

    private Map<String, Object> view(Lease l) {
        if (l == null) {
            return null;
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("docId", l.docId);
        out.put("userId", l.userId);
        out.put("userName", l.userName);
        out.put("clientId", l.clientId);
        out.put("acquiredAt", l.acquiredAt);
        out.put("expiresAt", l.expiresAt);
        return out;
    }

    /** 当前租约状态（不改变租约） */
    public Map<String, Object> state(String workspaceId, String docId, String userId) {
        Lease cur = active(workspaceId, docId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("active", cur != null);
        out.put("mine", cur != null && userId != null && userId.equals(cur.userId));
        out.put("holder", view(cur));
        out.put("lease", view(cur));
        out.put("ttlMs", TTL_MS);
        return out;
    }

    /**
     * 申请或续约：空闲/自己持有直接成功并续期；他人持有时默认拒绝，takeover=true 时强制接管。
     * 只有首次占用或持有人变化才广播，续约不产生事件。
     */
    public Map<String, Object> acquire(String workspaceId, String docId, String userId, String userName,
                                       String clientId, boolean takeover) {
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        Lease granted = null;
        Lease blockedBy = null;
        boolean broadcast = false;
        synchronized (this) {
            long now = System.currentTimeMillis();
            Lease cur = leases.get(key(workspaceId, docId));
            if (cur != null && cur.expiresAt <= now) {
                leases.remove(key(workspaceId, docId));
                cur = null;
            }
            if (cur != null && !cur.userId.equals(userId) && !takeover) {
                blockedBy = cur;
            } else {
                Lease next = new Lease();
                next.workspaceId = workspaceId;
                next.docId = docId;
                next.userId = userId;
                next.userName = userName;
                next.clientId = Texts.trimToNull(clientId);
                next.acquiredAt = cur != null && cur.userId.equals(userId) ? cur.acquiredAt : now;
                next.expiresAt = now + TTL_MS;
                broadcast = cur == null || !cur.userId.equals(userId);
                leases.put(key(workspaceId, docId), next);
                granted = next;
            }
        }
        if (granted != null) {
            out.put("acquired", true);
            out.put("lease", view(granted));
            out.put("holder", view(granted));
            if (broadcast) {
                try {
                    sseService.broadcastLease(workspaceId, docId, granted.userId, granted.userName,
                            "editing", granted.expiresAt, userName, granted.clientId);
                } catch (Exception e) {
                    log.warn("编辑租约广播失败（不影响租约本身）：doc={}", docId, e);
                }
            }
        } else {
            out.put("acquired", false);
            out.put("lease", view(blockedBy));
            out.put("holder", view(blockedBy));
            out.put("message", (blockedBy == null ? "他人" : blockedBy.userName) + " 正在编辑这篇文档");
        }
        return out;
    }

    /** 主动释放：只释放本人持有的租约；释放成功后广播 released */
    public Map<String, Object> release(String workspaceId, String docId, String userId, String actorName,
                                       String clientId) {
        Lease removed = null;
        synchronized (this) {
            Lease cur = leases.get(key(workspaceId, docId));
            if (cur != null && cur.userId.equals(userId)) {
                leases.remove(key(workspaceId, docId));
                removed = cur;
            }
        }
        if (removed != null) {
            try {
                sseService.broadcastLease(workspaceId, docId, removed.userId, removed.userName,
                        "released", 0L, actorName, Texts.trimToNull(clientId));
            } catch (Exception e) {
                log.warn("编辑租约释放广播失败（不影响释放本身）：doc={}", docId, e);
            }
        }
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("released", removed != null);
        out.put("active", false);
        out.put("mine", false);
        out.put("holder", null);
        out.put("lease", null);
        return out;
    }

    /** 过期租约回收：不额外广播，客户端按 expiresAt 自行失效 */
    @Scheduled(fixedDelay = 30_000L)
    public void sweep() {
        long now = System.currentTimeMillis();
        Iterator<Map.Entry<String, Lease>> it = leases.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, Lease> e = it.next();
            if (e.getValue() == null || e.getValue().expiresAt <= now) {
                it.remove();
            }
        }
    }

    /** 测试辅助：当前活跃租约数量 */
    public int activeCount() {
        sweep();
        return leases.size();
    }
}
