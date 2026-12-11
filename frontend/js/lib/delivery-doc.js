/* ==========================================================================
   delivery-doc.js · 一页式交付报告的纯渲染器
   工作台（views/delivery.js）与接收人只读页（share.js）共用同一份投影。
   后端只给事实与口径，这里按「语气 × 详略」把事实投影成文：改生成控制不需要重新请求，
   快照冻结同一份 payload 后，接收人看到的文字与编制人完全一致。
   约定：不读写 DOM、不发请求、不改入参；只依赖 icons.js（因此分享页可直接复用）。
   ========================================================================== */

import { icon } from "../core/icons.js";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function nz(v) { return Number(v) || 0; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function txt(v) { return v == null ? "" : String(v).trim(); }
  /* 项目内编号：未取号回退原 ID，不编造编号。渲染器保持自包含，分享页不额外引分类 */
  function noText(prefix, no, fallback) {
    var n = Number(no) || 0;
    if (n <= 0) return txt(fallback);
    var s = String(n);
    while (s.length < 3) s = "0" + s;
    return prefix + "-" + s;
  }
  function itemNo(x) { return noText("WI", x.itemNo, x.id); }
  function relNo(x) { return noText("REL", x.releaseNo, x.id); }
  function demandNo(x) { return noText("DM", x.demandNo, x.id); }
  function planNo(x) { return noText("PL", x.planNo, x.id); }

  /* ---- 日期：后端 LocalDate 给 "YYYY-MM-DD"，LocalDateTime 给 "YYYY-MM-DDTHH:mm:ss"，
     VersionRelease 的 occurredAt/recordedAt 是带字面 Z 的 UTC 串，必须按本地时区换算 ---- */
  function p2(n) { return n < 10 ? "0" + n : String(n); }
  function dateText(s) { return s ? String(s).slice(0, 10) : "—"; }
  function timeText(s) {
    if (!s) return "—";
    var raw = String(s);
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    var d = new Date(raw.replace(/(\.\d{3})\d+/, "$1"));
    if (isNaN(d.getTime())) {
      var m = raw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
      return m ? (m[1] + " " + m[2]) : dateText(raw);
    }
    return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate())
      + " " + p2(d.getHours()) + ":" + p2(d.getMinutes());
  }
  function mdText(s) { return s ? String(s).slice(5, 10) : "—"; }
  function periodText(d) {
    if (!d.periodStart && !d.periodEnd) return "未记录周期";
    return dateText(d.periodStart) + " → " + dateText(d.periodEnd);
  }
  /* ---- 数字：工时按小时给一位小数，比率沿用后端算好的口径，不在前端重算 ---- */
  function hours(minutes) {
    var h = Math.round(nz(minutes) / 6) / 10;
    return String(h);
  }
  function num(v) {
    if (v == null || v === "") return "—";
    var n = Math.round(Number(v) * 10) / 10;
    return String(n);
  }
  function signed(v) { var n = Number(v) || 0; return (n > 0 ? "+" : "") + num(n); }

  var TONES = { customer: "客户版", manager: "管理版", internal: "内部复盘版" };
  var EVIDENCE_NAMES = ["仅关键依据", "含完整依据", "含制品校验值"];
  var VERBOSITY_NAMES = ["精简", "标准", "详细"];
  var OPERATION_NAMES = { deploy: "部署", redeploy: "重部署", rollback: "回滚" };
  var COVERAGE_NAMES = { full: "全量", partial: "部分", unknown: "覆盖未知" };
  var STATE_NAMES = { fulfilled: "已兑现", partial: "部分兑现", deferred: "已延后", pending: "未兑现" };
  /* 需求性质：与需求池 itemKind 一一对应；工作项无该字段时不推断，按类型展示 */
  var KIND_NAMES = { new: "新增", improve: "优化", fix: "修复", other: "其他" };
  var KIND_TONES = { new: "ok", improve: "pri", fix: "warn", other: "" };
  var GROUPS = { demand: "按需求", project: "按项目", type: "按类型" };
  var EVIDENCE_ICONS = { test: "checklist", demands: "demand", swap: "refresh" };

  /* 与后端 DeliveryNoteService.defaultOptions() 一一对应；后端只接受这些键 */
  var DEFAULTS = {
    tone: "customer", releaseId: "", includeUnreleased: true, groupBy: "demand", showChanges: false,
    showEffort: false, effortDim: "module", evidence: 0, verbosity: 0, density: "compact", brand: true, watermark: false,
    showDemands: true, showDefects: false, showRelease: true, showAcceptance: true, showSupport: false,
    showCaliber: false, showRevisions: false
  };
  var CONFIRM_FIELDS = ["summary", "change", "issue", "acceptance"];
  /* 叙述字段名与区块键不同名：拿字段名当区块键会让变更说明与缺陷两段永远算不进待确认，闸门形同虚设 */
  var CONFIRM_SECTION = { summary: "summary", change: "changes", issue: "defects", acceptance: "acceptance" };

  function options(d) {
    var o = {}, raw = (d && d.options) || {};
    Object.keys(DEFAULTS).forEach(function (k) {
      o[k] = raw[k] == null ? DEFAULTS[k] : raw[k];
    });
    o.verbosity = Math.max(0, Math.min(2, nz(o.verbosity)));
    o.evidence = Math.max(0, Math.min(2, nz(o.evidence)));
    if (!TONES[o.tone]) o.tone = "customer";
    if (!GROUPS[o.groupBy]) o.groupBy = "demand";
    return o;
  }
  function toneName(t) { return TONES[t] || TONES.customer; }
  function locked(d) { return !!(d && d.locked); }
  function blocked(d) { return !d || d.evidenceKind !== "release_snapshot"; }
  function narrative(d, field) {
    var v = d && d.narratives ? d.narratives[field] : null;
    return v == null ? null : String(v);
  }
  function confirmed(d, field) { return arr(d && d.confirmed).indexOf(field) !== -1; }
  function audience(d) { return txt(d && d.audience) || "未指定交付对象"; }
  function showEffort(d) { return !!options(d).showEffort; }

  /* ==================== 区块与门禁 ==================== */

  function sectionList(d) {
    var o = options(d), list = [];
    list.push({ k: "summary", title: "交付摘要" });
    /* 内容清单是正文主线：回答「这次发了什么」；其余章节都是补充口径 */
    list.push({ k: "scope", title: "交付内容" });
    if (o.showChanges) list.push({ k: "changes", title: "变更记录" });
    list.push({ k: "quality", title: "验证与遗留" });
    if (o.showDefects) list.push({ k: "defects", title: "缺陷与已知问题" });
    /* 需求兑现率是管理口径，客户版用内容清单里的需求分组表达，不重复列一张表 */
    if (o.showDemands && o.tone !== "customer" && arr(d.demands).length) list.push({ k: "demands", title: "需求兑现" });
    if (o.showEffort) list.push({ k: "effort", title: o.tone === "customer" ? "投入概况" : "投入与负载" });
    if (o.showRelease) list.push({ k: "release", title: "发布与运行信息" });
    list.push({ k: "risks", title: "后续计划与风险" });
    if (o.showAcceptance) list.push({ k: "acceptance", title: "验收与结论" });
    if (o.showSupport) list.push({ k: "support", title: "支持与联系" });
    if (o.tone === "internal") list.push({ k: "internal", title: "内部备注" });
    if (txt(narrative(d, "note"))) list.push({ k: "note", title: "补充说明" });
    list.push({ k: "evidence", title: "证据与附件" });
    if (o.showCaliber) list.push({ k: "caliber", title: "附录 · 统计口径" });
    if (o.showRevisions && arr(d.revisions).length) list.push({ k: "revisions", title: "附录 · 修订记录" });
    return list;
  }
  function sectionVisible(d, key) {
    return sectionList(d).some(function (s) { return s.k === key; });
  }
  /* 待确认 = 会出现在文档里、且尚未人工确认的对外表述 */
  function pendingFields(d) {
    if (locked(d)) return [];
    return CONFIRM_FIELDS.filter(function (f) {
      return sectionVisible(d, CONFIRM_SECTION[f]) && !confirmed(d, f);
    });
  }
  /* 第一处待确认落在哪个区块：给「逐项查看」用 */
  function pendingSection(d) {
    var list = pendingFields(d);
    return list.length ? CONFIRM_SECTION[list[0]] : "";
  }
  function visibleEvidence(d) {
    var o = options(d);
    return arr(d.evidence).filter(function (e) {
      return nz(e.level) <= o.evidence && (!e.internal || o.tone !== "customer");
    });
  }
  function evidenceMeta(e) {
    return txt(e && e.meta) + (e && e.occurredAt ? " · 实际发生 " + timeText(e.occurredAt) : "");
  }
  function gates(d) {
    var o = options(d), rel = d.release || {};
    var isBlocked = blocked(d);
    var customerBlocked = isBlocked && o.tone === "customer";
    var pending = pendingFields(d);
    var production = rel.environment === "production" && rel.result === "success" && rel.operation !== "rollback";
    var exportBlock = customerBlocked ? "未确认成功的生产发布，客户版不可导出；请切到管理版或内部版"
      : pending.length ? "还有 " + pending.length + " 处对外表述待确认，逐段核对后再导出" : "";
    var shareBlock = locked(d) ? ""
      : customerBlocked ? "未确认成功的生产发布，客户版不可分享"
      : o.tone === "internal" ? "内部复盘版含内部备注，不提供分享链接"
      : !production ? "只有成功的生产发布记录可作为对外交付依据"
      : pending.length ? "还有 " + pending.length + " 处对外表述待确认，确认后才能冻结快照" : "";
    return {
      blocked: isBlocked, customerBlocked: customerBlocked, pending: pending, production: production,
      canExport: !exportBlock, exportBlock: exportBlock,
      canShare: !shareBlock, shareBlock: shareBlock
    };
  }

  /* ==================== 文字投影（语气 × 详略） ==================== */

  function releasePhrase(d) {
    var rel = d.release || {};
    return timeText(rel.occurredAt) + " 完成" + (rel.environmentName || "生产")
      + (OPERATION_NAMES[rel.operation] || "部署");
  }
  function summaryText(d) {
    var o = options(d), c = d.counts || {}, ds = d.demandSummary || {}, q = d.quality || {}, def = d.defects || {};
    var v = o.verbosity, g = gates(d), L = [];
    if (g.blocked) {
      L.push("截至 " + timeText(d.generatedAt) + "，" + d.projectName + " " + d.versionName
        + " 尚未确认成功的生产发布，本说明为内部草稿；完成数量不代表已交付。");
    } else {
      L.push(d.projectName + " " + d.versionName + " 已于 " + releasePhrase(d)
        + "，发布记录 " + noText("REL", (d.release || {}).releaseNo, d.releaseRecordId)
        + " 为不可变快照，本说明的范围与数字均取自该快照。");
    }
    L.push("本次承诺 " + nz(c.planned) + " 项工作项，"
      + (g.blocked ? "其中 " + nz(c.done) + " 项已完成、" + nz(c.pending) + " 项未完成"
        : "实际发布 " + nz(c.released) + " 项、未纳入 " + nz(c.pending) + " 项")
      + "，改版本延后 " + nz(c.deferred) + " 项。");
    if (v >= 1) {
      if (arr(d.demands).length) {
        L.push("涉及需求 " + nz(ds.total) + " 条，已兑现 " + nz(ds.fulfilled) + " 条"
          + (nz(ds.partial) ? "、部分兑现 " + nz(ds.partial) + " 条" : "")
          + (nz(ds.deferred) ? "、延后 " + nz(ds.deferred) + " 条" : "")
          + "，兑现率 " + (ds.ratePct == null ? "—" : num(ds.ratePct) + "%") + "。");
      }
      L.push(q.missing ? "本次未创建测试计划，系统内没有回归执行结果，不推断质量水平。"
        : "回归执行 " + nz(q.executedCount) + " / " + nz(q.caseCount) + " 条，通过率 "
          + (q.passRatePct == null ? "—" : num(q.passRatePct) + "%") + "（通过 / 已执行去跳过）。");
      if (!def.missing) {
        L.push("缺陷共 " + nz(def.totalCount) + " 项，已修复 " + nz(def.fixedCount) + " 项，遗留 "
          + nz(def.openCount) + " 项" + (nz(def.blockerOpenCount) ? "，其中 " + nz(def.blockerOpenCount) + " 项可能阻塞验收" : "，均不阻塞验收") + "。");
      }
    }
    if (v >= 2) {
      var b = d.baseline || {}, rel = d.release || {};
      if (b.capturedAt) {
        L.push("承诺基线冻结于 " + timeText(b.capturedAt) + "（" + nz(b.taskCount) + " 项）；此后新增 "
          + nz(b.addedCount) + " 项、移出 " + nz(b.removedCount) + " 项，逐条见变更说明。");
      } else {
        L.push("尚未冻结承诺基线，无法给出「最初承诺 vs 现在」的对照。");
      }
      if (!g.blocked) {
        L.push("目标就绪日 " + dateText(d.targetDate) + "，实际发布日 " + dateText(rel.publishedOn)
          + (rel.delayDays == null ? "，未设置目标日，不给延迟" :
            (nz(rel.delayDays) > 0 ? "，晚于目标 " + nz(rel.delayDays) + " 天" : "，未晚于目标日"))
          + "；本版本共 " + nz(rel.attemptCount) + " 次发布记录，成功 " + nz(rel.successCount)
          + " 次、回滚 " + nz(rel.rollbackCount) + " 次。");
      }
      if (o.showEffort && o.tone !== "customer" && !d.effort.missing) {
        L.push("实际投入 " + hours(d.effort.workMinutes) + " 小时，预估 " + hours(d.effort.estimateMinutes)
          + " 小时，偏差 " + signed(hours(d.effort.deviationMinutes)) + " 小时。");
      }
      if (o.tone === "internal") {
        L.push("内部口径：本文档含责任人与内部备注，不对外分享；对外请切客户版并重新冻结快照。");
      }
    }
    return L.join(v === 0 ? "" : "\n");
  }
  function changeText(d) {
    var o = options(d), b = d.baseline || {}, rows = arr(d.changes), v = o.verbosity, L = [];
    if (!rows.length) {
      L.push(b.capturedAt
        ? "本版本自基线（" + timeText(b.capturedAt) + "）以来没有记录到范围或排期变更。"
        : "本版本尚未冻结承诺基线，此前的调期与改版本没有留痕，不反推变更原因。");
      if (v >= 1) L.push("后续对范围、负责人与目标日期的调整会自动进入变更台账，并带操作人与来源。");
      return L.join(v === 0 ? "" : "\n");
    }
    var added = rows.filter(function (r) { return r.kind === "add"; }).length;
    var moved = rows.filter(function (r) { return r.kind === "move" || r.kind === "scope"; }).length;
    var dated = rows.filter(function (r) { return r.kind === "date"; }).length;
    L.push("交付周期内共记录 " + rows.length + " 条变更"
      + (added ? "，新增范围 " + added + " 条" : "")
      + (moved ? "，改版本 / 范围调整 " + moved + " 条" : "")
      + (dated ? "，排期调整 " + dated + " 条" : "") + "，每条均有操作人与来源。");
    if (v >= 1) {
      if (b.capturedAt && !b.late) {
        L.push("与基线（" + nz(b.taskCount) + " 项 · " + hours(b.estimateMinutes) + " 小时预估）相比，新增 "
          + nz(b.addedCount) + " 项 / " + hours(b.addedEstimateMinutes) + " 小时，移出 "
          + nz(b.removedCount) + " 项 / " + hours(b.removedEstimateMinutes) + " 小时。");
      } else if (b.late) {
        L.push("承诺基线建立晚于发布日，此前的变更没有对照，不反推原因。");
      }
      var reasons = rows.filter(function (r) { return txt(r.reason); }).slice(0, v >= 2 ? 6 : 2);
      reasons.forEach(function (r) { L.push("· " + dateText(r.date) + " " + r.title + "：" + r.reason); });
      if (!reasons.length) L.push("变更台账未填写理由字段，此处只陈述事实，不补造原因。");
    }
    if (v >= 2 && o.tone !== "customer") {
      L.push("移出项仍保留在承诺台账中并标注去向，不计入本次已发布数量；口径见附录。");
    }
    return L.join(v === 0 ? "" : "\n");
  }
  function issueText(d) {
    var o = options(d), q = d.quality || {}, def = d.defects || {}, v = o.verbosity, L = [];
    if (q.missing) {
      L.push("本次未创建测试计划，系统内没有执行结果，因此不给出通过率，也不推断质量水平。");
      if (v >= 1) L.push("建议发布后补做一轮回归并关联本版本，执行结果会自动进入本说明。");
    } else {
      L.push("测试计划「" + (q.planName || "未命名") + "」圈选 " + nz(q.caseCount) + " 条用例，已执行 "
        + nz(q.executedCount) + " 条，通过 " + nz(q.passedCount) + " 条、失败 " + nz(q.failedCount)
        + " 条、阻塞 " + nz(q.blockedCount) + " 条、跳过 " + nz(q.skippedCount) + " 条，通过率 "
        + (q.passRatePct == null ? "—（无有效分母）" : num(q.passRatePct) + "%") + "。");
      if (v >= 1 && nz(q.unexecutedCount)) {
        L.push("尚有 " + nz(q.unexecutedCount) + " 条未执行，执行覆盖 "
          + (q.coveragePct == null ? "—" : num(q.coveragePct) + "%") + "，未执行部分不计入通过率分母。");
      }
    }
    if (!def.missing) {
      if (nz(def.openCount)) {
        L.push("遗留 " + nz(def.openCount) + " 项未关闭缺陷"
          + (nz(def.blockerOpenCount) ? "，其中 " + nz(def.blockerOpenCount) + " 项严重度为阻断 / 严重，可能阻塞验收" : "，均为一般或轻微，不阻塞验收")
          + "，逐项见「缺陷与已知问题」。");
      } else {
        L.push("本版本关联的 " + nz(def.totalCount) + " 项缺陷已全部关闭。");
      }
    } else if (v >= 1) {
      L.push("系统内没有与本版本关联的缺陷记录；已知问题清单为空不代表没有质量问题。");
    }
    if (v >= 2 && nz(q.blockedCount)) {
      L.push("阻塞用例按「未通过」处理，不计入通过数；阻塞原因需在缺陷或补充说明中记录，系统不推断。");
    }
    return L.join(v === 0 ? "" : "\n");
  }
  function acceptanceText(d) {
    var o = options(d), a = d.acceptance || {}, c = d.counts || {}, def = d.defects || {}, v = o.verbosity, L = [];
    if (a.conclusionKind === "verified") {
      L.push("按系统记录核对：承诺范围已全部纳入生产发布快照，回归无未通过项，无阻塞验收的遗留缺陷，具备提交验收的条件。");
    } else if (a.conclusionKind === "partial") {
      L.push("按系统记录核对：本次交付为部分达成——"
        + (nz(c.pending) ? "尚有 " + nz(c.pending) + " 项承诺未纳入本次发布；" : "")
        + (nz(def.blockerOpenCount) ? "有 " + nz(def.blockerOpenCount) + " 项严重缺陷未关闭；" : "")
        + (d.quality && (d.quality.missing || d.quality.passRatePct == null) ? "本次没有有效的回归执行结果；" : "")
        + "建议按下方条件逐项核对后再签认。");
    } else {
      L.push("尚未确认成功的生产发布，交付事实无法核对，本文档不构成验收依据。");
    }
    if (v >= 1) {
      L.push("验收依据全部取自可核对的系统记录（见下方清单），不含人工推断；签认仍需人工完成，系统不代替客户签字。");
    }
    if (v >= 2) {
      L.push("若验收条件与实际约定不一致，请在「验收补充」中写明差异与双方确认结论，该说明会随快照一起冻结。");
    }
    return L.join(v === 0 ? "" : "\n");
  }
  function autoText(d, field) {
    if (field === "summary") return summaryText(d);
    if (field === "change") return changeText(d);
    if (field === "issue") return issueText(d);
    if (field === "acceptance") return acceptanceText(d);
    return "";
  }
  /* 一键发布内容：把「交付内容」按需求归组投影成可直接外发的纯文本。
     与正文同一口径——已确认发布时只取已上线项，草稿期退回承诺台账；只读投影，不写字段。 */
  function releaseNotesText(d, g) {
    g = g || gates(d);
    var dm = demandMap(d), all = arr(d.scope);
    var listed = g.blocked ? all : all.filter(function (x) { return x.state === "released"; });
    if (!listed.length) return "";
    var name = txt(d.scopeName) || [txt(d.projectName), txt(d.versionName)].filter(Boolean).join(" ") || "本期发布";
    var rel = d.release || {}, plan = arr(d.versionChapters).length > 0, meta = [];
    if (g.blocked) {
      meta.push("内部草稿：尚未确认成功的生产发布");
    } else if (plan) {
      var chs = arr(d.versionChapters);
      meta.push("发布：计划内 " + chs.filter(function (c) { return c.released; }).length + " / " + chs.length + " 个版本已上线");
    } else {
      meta.push("发布：" + timeText(rel.occurredAt) + " " + (txt(rel.environmentName) || "生产")
        + (OPERATION_NAMES[rel.operation] || "部署"));
    }
    var groups = scopeGroups(listed, "demand", dm);
    var demandCount = groups.filter(function (x) { return x.key !== "d:__unlinked__"; }).length;
    meta.push("交付 " + listed.length + " 项工作项" + (demandCount ? " / " + demandCount + " 条需求" : ""));
    var L = [name + " · 发布内容", meta.join(" · ")];
    groups.forEach(function (grp, i) {
      L.push("");
      L.push((i + 1) + ". " + grp.title + "（" + grp.rows.length + " 项）");
      grp.rows.forEach(function (x) {
        /* 正文里的 ref 带「· 待处理」等过程状态，外发文本只留编号，避免把内部状态带出去 */
        var tags = [KIND_NAMES[x.kind] || typeName(x), itemNo(x)];
        if (plan && txt(x.versionName)) tags.push(txt(x.versionName));
        L.push("- " + txt(x.title) + "（" + tags.filter(Boolean).join(" · ") + "）");
      });
    });
    return L.join("\n");
  }

  /* ==================== 片段 ==================== */

  function chip(cls, text, ic) {
    return '<span class="dl-chip ' + (cls || "") + '">' + (ic ? icon(ic, 11) : "") + esc(text) + "</span>";
  }
  function badge(cls, text) {
    return '<span class="dl-badge ' + (cls || "") + '">' + esc(text) + "</span>";
  }
  function secHead(n, title, hint) {
    return '<div class="dl-sec-head"><span class="dl-sec-idx">' + esc(n) + "</span><h2>" + esc(title) + "</h2>"
      + (hint ? '<span class="dl-sec-hint">' + esc(hint) + "</span>" : "") + "</div>";
  }
  function sec(key, n, title, hint, body, extraClass) {
    return '<section class="dl-sec' + (extraClass ? " " + extraClass : "") + '" id="dl-sec-' + key + '">'
      + secHead(n, title, hint) + body + "</section>";
  }
  function metric(key, value, unit, label, sub, cls) {
    return '<button type="button" class="dl-metric ' + (cls || "") + '" data-dl-act="source" data-dl-src="' + esc(key)
      + '" title="查看数据来源与口径"><span class="src">' + icon("extlink", 11) + "</span>"
      + "<b>" + esc(value) + (unit ? "<small>" + esc(unit) + "</small>" : "") + "</b>"
      + "<span>" + esc(label) + "</span>" + (sub ? "<em>" + esc(sub) + "</em>" : "") + "</button>";
  }
  function missing(text) {
    return '<div class="dl-missing">' + icon("infoCircle", 15) + "<div>" + text + "</div></div>";
  }
  function gap() { return '<div class="dl-gap"></div>'; }
  function bar(segs, total, height) {
    var sum = Math.max(1, nz(total));
    return '<div class="dl-bar"' + (height ? ' style="height:' + height + 'px"' : "") + ">"
      + segs.map(function (s) {
        return '<i style="width:' + (nz(s.v) / sum * 100) + "%;background:" + s.c + '" title="' + esc(s.n) + '"></i>';
      }).join("") + "</div>";
  }
  function legend(segs) {
    return '<div class="dl-legend">' + segs.map(function (s) {
      return "<span><i style=\"background:" + s.c + "\"></i>" + esc(s.n) + "</span>";
    }).join("") + "</div>";
  }
  function kv(label, value, cls) {
    return '<div class="dl-kvbox' + (cls ? " " + cls : "") + '"><span>' + esc(label) + "</span><strong>"
      + esc(value == null || value === "" ? "未记录" : value) + "</strong></div>";
  }
  function kvMono(label, value) {
    return '<div class="dl-kvbox wide"><span>' + esc(label) + '</span><strong class="mono">'
      + esc(value == null || value === "" ? "未记录" : value) + "</strong></div>";
  }

  /* ---- 叙述块：系统草拟 → 人工确认 / 改写 → 可恢复 ---- */
  function narr(d, field, view) {
    var isLocked = locked(d) || view.readonly;
    var pending = !isLocked && CONFIRM_FIELDS.indexOf(field) !== -1 && !confirmed(d, field);
    var edited = narrative(d, field);
    var val = edited != null ? edited : autoText(d, field);
    var editable = !isLocked && d.canEdit !== false && (view.editMode || view.editingField === field);
    return '<div class="dl-narr-wrap' + (pending ? " pending" : "") + '" data-dl-wrap="' + field + '">'
      + '<div class="dl-narr" data-dl-field="' + field + '"'
      + (editable ? ' contenteditable="true" spellcheck="false" role="textbox" aria-label="编辑这段说明"' : "") + ">"
      + esc(val) + "</div>"
      + (view.readonly ? "" : '<div class="dl-narr-bar">' + narrBar(d, field, pending, edited != null) + "</div>")
      + "</div>";
  }
  function narrBar(d, field, pending, edited) {
    if (locked(d)) return chip("plum", "快照已锁定", "lock");
    /* 只有查看权限时不能确认/改写：给原因，不要把按钮画出来却点不动 */
    if (d.canEdit === false) return chip("plain", "只读 · 无改写权限", "lock");
    if (pending) {
      return chip("warn", "系统草拟 · 待确认") + '<span class="nb-t">核对这段对外表述</span>'
        + '<button class="btn sm soft" type="button" data-dl-act="accept" data-dl-key="' + field + '">确认这段</button>'
        + '<button class="btn sm ghost" type="button" data-dl-act="edit-one" data-dl-field="' + field + '">改写</button>';
    }
    /* DEL-4：确认可撤回。撤回只撤销确认状态，改写内容保留，可再次确认 */
    return chip("ok", edited ? "已人工改写并确认" : "已确认", "check")
      + (edited ? '<button class="btn sm ghost" type="button" data-dl-act="restore" data-dl-field="' + field + '">恢复系统草稿</button>' : "")
      + '<button class="btn sm ghost" type="button" data-dl-act="edit-one" data-dl-field="' + field + '">改写</button>'
      + '<button class="btn sm ghost" type="button" data-dl-act="unconfirm" data-dl-key="' + field + '">撤回确认</button>';
  }

  /* ==================== 各区块 ==================== */

  function secSummary(d, n, view) {
    var c = d.counts || {}, g = gates(d), kinds = kindCounts(d);
    var projects = arr(d.projects), unshipped = nz(c.pending) + nz(c.deferred);
    var projectNames = projects.map(function (p) { return p.name; }).filter(Boolean);
    var tiles = [
      metric("released", nz(c.released) + "/" + nz(c.planned), "", g.blocked ? "已完成 / 承诺" : "已上线 / 承诺",
        g.blocked ? "未完成 " + nz(c.pending) + " 项 · 未确认发布" : "本次未上线 " + unshipped + " 项",
        g.blocked ? "warn" : "ok"),
      metric("kinds", kinds.new + " / " + kinds.improve + " / " + kinds.fix, "", "新增 / 优化 / 修复",
        kindsText(kinds, true) || (g.blocked ? "承诺台账暂无工作项" : "本次没有已上线工作项"), "pri"),
      metric("projects", projects.length + " / " + nz(d.demandSummary && d.demandSummary.total), "",
        "涉及项目 / 涉及需求",
        projectNames.length > 2 ? projectNames.slice(0, 2).join(" · ") + " 等 " + projectNames.length + " 个"
          : projectNames.join(" · ") || "未归属项目", ""),
      g.blocked
        ? metric("unshipped", nz(c.pending), "项", "尚未完成", "延后 " + nz(c.deferred) + " 项 · 未确认生产发布", nz(c.pending) ? "warn" : "ok")
        : metric("unshipped", unshipped, "项", "本次未上线", "未完成 " + nz(c.pending) + " · 顺延 " + nz(c.deferred), unshipped ? "warn" : "ok")
    ];
    return sec("summary", n, "交付摘要", "自动生成 · 数字只读，文字可改",
      '<div class="dl-mgrid">' + tiles.join("") + "</div>" + narr(d, "summary", view));
  }

  /* 交付内容：先回答「这次发了什么」，再按需求 / 项目 / 类型给出分组。
     性质取需求池 itemKind；工作项未关联需求时不推断性质，单独计数。 */
  var TYPE_LABELS = { story: "需求", task: "任务", bug: "缺陷", epic: "主题" };
  var TYPE_ORDER = ["story", "task", "bug", "epic", ""];
  var SCOPE_STATE_NAMES = { released: "已上线", done: "已完成", pending: "未纳入", deferred: "延后" };

  function typeName(x) { return x.itemTypeName || TYPE_LABELS[x.itemType] || "工作项"; }
  function demandMap(d) {
    var map = {};
    arr(d.demands).forEach(function (x) { if (x.id) map[x.id] = x; });
    return map;
  }
  function kindCountsOf(rows) {
    var c = { new: 0, improve: 0, fix: 0, other: 0, unlinked: 0 };
    rows.forEach(function (x) { if (KIND_NAMES[x.kind]) c[x.kind]++; else c.unlinked++; });
    return c;
  }
  /* 已上线取后端按快照统计的数；未确认发布时按承诺台账统计，口径由副标题写清 */
  function kindCounts(d) {
    var c = d.counts || {};
    if (blocked(d)) return kindCountsOf(arr(d.scope));
    return { new: nz(c.newCount), improve: nz(c.improveCount), fix: nz(c.fixCount), other: nz(c.otherCount), unlinked: nz(c.unlinkedCount) };
  }
  function kindsText(c, withOther) {
    var parts = [];
    if (c.new) parts.push("新增 " + c.new);
    if (c.improve) parts.push("优化 " + c.improve);
    if (c.fix) parts.push("修复 " + c.fix);
    if (withOther && c.other) parts.push("其他 " + c.other);
    if (withOther && c.unlinked) parts.push("未关联需求 " + c.unlinked);
    return parts.join(" · ");
  }
  function kindBadge(kind) {
    return KIND_NAMES[kind] ? badge(KIND_TONES[kind] || "", KIND_NAMES[kind]) : badge("", "未关联");
  }
  function scopeState(x, isBlocked) {
    if (x.state === "released") return badge("ok", "已上线");
    if (x.state === "deferred") return badge("warn", "延后");
    if (x.state === "done") return badge(isBlocked ? "" : "ok", "已完成");
    return badge("", isBlocked ? "未完成" : "未纳入");
  }
  function demandLabel(drow, fallbackId, fallbackTitle) {
    return [drow ? demandNo(drow) : noText("DM", 0, fallbackId), fallbackTitle || (drow && drow.title)]
      .filter(Boolean).join(" ");
  }
  function scopeItemRow(x, o, ctx) {
    var drow = x.demandId ? ctx.dm[x.demandId] : null;
    var parts = [x.ref || itemNo(x), typeName(x)];
    if (ctx.multiProject && x.projectName) parts.push(x.projectName);
    if (ctx.groupBy !== "demand" && x.demandId) parts.push(demandLabel(drow, x.demandId, x.demandTitle));
    if (o.tone !== "customer" && x.owner) parts.push(x.owner);
    return '<div class="dl-crow">'
      + '<span class="tt"><b>' + esc(x.title) + "</b><span>" + esc(parts.filter(Boolean).join(" · ")) + "</span></span>"
      + "<span>" + (ctx.hideKind ? "" : kindBadge(x.kind)) + "</span>"
      + "<span>" + scopeState(x, ctx.blocked) + "</span></div>";
  }
  function scopeGroups(rows, groupBy, dm) {
    var groups = [], index = {};
    function slot(key, title) {
      if (!index[key]) { index[key] = { key: key, title: title, rows: [] }; groups.push(index[key]); }
      return index[key];
    }
    rows.forEach(function (x) {
      if (groupBy === "type") {
        var t = x.itemType || "";
        slot("t:" + t, TYPE_LABELS[t] || typeName(x)).rows.push(x);
      } else if (groupBy === "project") {
        slot("p:" + (x.projectId || "__none__"), x.projectName || "未归属项目").rows.push(x);
      } else {
        var k = x.demandId || "__unlinked__";
        var drow = x.demandId ? dm[x.demandId] : null;
        slot("d:" + k, x.demandId ? demandLabel(drow, x.demandId, x.demandTitle) : "未关联需求").rows.push(x);
      }
    });
    if (groupBy === "type") {
      groups.sort(function (a, b) {
        return TYPE_ORDER.indexOf(a.key.slice(2)) - TYPE_ORDER.indexOf(b.key.slice(2));
      });
    }
    /* 未关联需求垫底：先看有需求归属的交付，再看零散工作项 */
    if (groupBy === "demand") {
      var unlinked = groups.filter(function (g) { return g.key === "d:__unlinked__"; });
      groups = groups.filter(function (g) { return g.key !== "d:__unlinked__"; }).concat(unlinked);
    }
    return groups;
  }
  function scopeGroupHTML(g, o, ctx) {
    var chips = "";
    if (ctx.groupBy === "demand") {
      var p = g.rows[0];
      if (p && p.projectName && ctx.multiProject) chips = chip("", p.projectName);
    } else if (ctx.groupBy === "project") {
      var ids = {}, n = 0;
      g.rows.forEach(function (x) { if (x.demandId && !ids[x.demandId]) { ids[x.demandId] = 1; n++; } });
      chips = chip("", n ? n + " 个需求" : "无关联需求");
    }
    var body;
    if (ctx.groupBy === "project") {
      var subs = [], sidx = {};
      g.rows.forEach(function (x) {
        var k = x.demandId || "__unlinked__";
        if (!sidx[k]) { sidx[k] = { key: k, rows: [] }; subs.push(sidx[k]); }
        sidx[k].rows.push(x);
      });
      body = subs.map(function (s) {
        var drow = s.key === "__unlinked__" ? null : ctx.dm[s.key];
        var title = s.key === "__unlinked__" ? "未关联需求" : demandLabel(drow, s.key, "");
        return '<div class="dl-csub"><div class="dl-csub-h"><span>' + esc(title) + '</span><span class="cnt">'
          + s.rows.length + " 项" + (kindsText(kindCountsOf(s.rows), true) ? " · " + esc(kindsText(kindCountsOf(s.rows), true)) : "")
          + "</span></div>" + s.rows.map(function (x) { return scopeItemRow(x, o, ctx); }).join("") + "</div>";
      }).join("");
    } else {
      body = g.rows.map(function (x) { return scopeItemRow(x, o, ctx); }).join("");
    }
    return '<div class="dl-cgrp"><div class="dl-cgrp-head"><span class="gt">' + esc(g.title) + "</span>"
      + '<span class="gm">' + esc(kindsText(kindCountsOf(g.rows), true)) + "</span>"
      + '<span class="sp"></span>' + chips + "</div>"
      + '<div class="dl-rows">' + body + "</div></div>";
  }
  function unshippedBlock(rows, dm, o) {
    var items = rows.map(function (x) {
      var drow = x.demandId ? dm[x.demandId] : null;
      var sub = [x.ref || itemNo(x), x.demandId ? demandLabel(drow, x.demandId, x.demandTitle) : "未关联需求",
        o.tone === "customer" ? "" : x.owner].filter(Boolean).join(" · ");
      return '<div class="dl-off-row"><span class="dl-ot">' + esc(typeName(x)) + "</span>"
        + '<div class="dl-om"><b>' + esc(x.title) + "</b><span>" + esc(sub) + "</span></div>"
        + (kindBadge(x.kind)) + '<span class="r">' + esc(x.reason || "未纳入本次发布") + "</span></div>";
    }).join("");
    return gap() + '<div class="dl-off"><div class="dl-off-head"><b>本次未上线</b><span>'
      + rows.length + " 项 · 不计入本次交付，不计入上线统计</span></div>" + items + "</div>";
  }
  function secScope(d, n, view) {
    var o = options(d), c = d.counts || {}, g = gates(d), dm = demandMap(d);
    var all = arr(d.scope), rest = [];
    all.forEach(function (x) { if (x.state !== "released") rest.push(x); });
    /* 已确认发布后主线只列快照内已上线项；草稿期没有「已上线」，退回承诺台账全貌 */
    var listed = g.blocked ? all : all.filter(function (x) { return x.state === "released"; });
    var ctx = { dm: dm, blocked: g.blocked, multiProject: arr(d.projects).length > 1, groupBy: o.groupBy, hideKind: false };
    var body;
    if (!listed.length) {
      body = missing(g.blocked
        ? "承诺台账为空：本版本没有绑定工作项。"
        : "本次发布快照内没有「已上线」的工作项；本说明不虚构交付内容。");
    } else {
      body = scopeGroups(listed, o.groupBy, dm).map(function (grp) { return scopeGroupHTML(grp, o, ctx); }).join("");
    }
    var off = !g.blocked && o.includeUnreleased && rest.length ? unshippedBlock(rest, dm, o) : "";
    var composition = kindsText(kindCounts(d), false);
    return sec("scope", n, "交付内容",
      g.blocked ? "承诺台账 " + nz(c.planned) + " 项 · 草稿，未确认发布"
        : "已上线 " + nz(c.released) + " 项" + (composition ? " · " + composition : "") + " · " + GROUPS[o.groupBy],
      body + off);
  }

  function secDemands(d, n) {
    var ds = d.demandSummary || {}, rows = arr(d.demands);
    var segs = [
      { v: nz(ds.fulfilled), c: "var(--success)", n: "已兑现 " + nz(ds.fulfilled) },
      { v: nz(ds.partial), c: "var(--primary)", n: "部分兑现 " + nz(ds.partial) },
      { v: nz(ds.pending), c: "var(--dl-slate)", n: "未兑现 " + nz(ds.pending) },
      { v: nz(ds.deferred), c: "var(--warning)", n: "已延后 " + nz(ds.deferred) }
    ];
    var body = '<div class="dl-mgrid c3">'
      + metric("demands", ds.ratePct == null ? "—" : num(ds.ratePct), ds.ratePct == null ? "" : "%", "需求兑现率",
        "关联工作项全部发布的需求 / 涉及需求", nz(ds.ratePct) >= 90 ? "ok" : "warn")
      + metric("demands", nz(ds.fulfilled) + "/" + nz(ds.total), "", "已兑现需求", "部分兑现 " + nz(ds.partial) + " 条", "ok")
      + metric("demands", nz(ds.deferred) + nz(ds.pending), "条", "未兑现需求", "延后 " + nz(ds.deferred) + " · 未兑现 " + nz(ds.pending), "warn")
      + "</div>" + bar(segs, nz(ds.total)) + legend(segs) + gap()
      + '<div class="dl-rows"><div class="dl-row head"><span>分类</span><span>需求</span><span>工作项</span><span>兑现</span></div>'
      + rows.map(function (x) {
        var sub = [demandNo(x), x.priority, x.targetVersionName ? "去向 " + x.targetVersionName : "", x.deliveredAt ? "交付 " + dateText(x.deliveredAt) : ""]
          .filter(Boolean).join(" · ");
        var cls = x.state === "fulfilled" ? "ok" : x.state === "deferred" ? "warn" : x.state === "partial" ? "pri" : "";
        return '<div class="dl-row body"><span class="dl-mod">' + esc(x.module || "未分分类") + "</span>"
          + '<span class="tt"><b>' + esc(x.title) + "</b><span>" + esc(sub) + "</span></span>"
          + '<span class="ty">' + nz(x.releasedCount) + " / " + nz(x.taskCount) + "</span>"
          + "<span>" + badge(cls, STATE_NAMES[x.state] || "未兑现") + "</span></div>";
      }).join("") + "</div>";
    return sec("demands", n, "需求兑现", nz(ds.total) + " 条需求 · 兑现率按工作项是否全部发布计算", body);
  }

  function secChanges(d, n, view) {
    var b = d.baseline || {}, rows = arr(d.changes);
    if (!rows.length) {
      return sec("changes", n, "变更说明", "无变更记录",
        missing(b.capturedAt
          ? "范围基线于 <b>" + esc(timeText(b.capturedAt)) + "</b> 建立，此后没有记录到范围或排期变更。"
          : "尚未冻结承诺基线，此前的调期与改版本<b>没有留痕</b>，不反推变更原因。后续变更会自动进入台账。")
        + gap() + narr(d, "change", view));
    }
    var ledger = '<div class="dl-ledger">' + rows.map(function (x) {
      var first = x.kind === "add" ? "ok" : x.kind === "date" ? "warn" : "pri";
      return '<div class="dl-led"><span class="dl-led-d">' + esc(mdText(x.date)) + "</span><div>"
        + '<div class="dl-led-t">' + esc(x.title) + "</div>"
        + '<div class="dl-led-m">' + arr(x.tags).map(function (t, i) { return chip(i === 0 ? first : "", t); }).join("") + "</div>"
        + '<div class="dl-led-w">' + esc([x.actorName, x.source ? "来源：" + x.source : "", x.reason].filter(Boolean).join(" · "))
        + "</div></div></div>";
    }).join("") + "</div>";
    return sec("changes", n, "变更说明",
      (b.capturedAt ? "基线 " + timeText(b.capturedAt) + " · " : "") + rows.length + " 条变更 · 均有操作人",
      ledger + gap() + narr(d, "change", view));
  }

  function secQuality(d, n, view) {
    var q = d.quality || {};
    if (q.missing) {
      return sec("quality", n, "质量与验证", "未执行回归",
        missing("该版本<b>未创建测试计划或未圈选用例</b>，系统内没有执行结果。此处不显示通过率，也不推断质量水平。")
        + gap() + narr(d, "issue", view)
        + (view.readonly ? "" : gap() + '<button class="btn sm" type="button" data-dl-act="goto" data-dl-view="testcases">'
          + icon("checklist", 13) + "去补一次回归</button>"));
    }
    var segs = [
      { v: nz(q.passedCount), c: "var(--success)", n: "通过 " + nz(q.passedCount) },
      { v: nz(q.failedCount), c: "var(--danger)", n: "失败 " + nz(q.failedCount) },
      { v: nz(q.blockedCount), c: "var(--warning)", n: "阻塞 " + nz(q.blockedCount) },
      { v: nz(q.skippedCount), c: "var(--info)", n: "跳过 " + nz(q.skippedCount) },
      { v: nz(q.unexecutedCount), c: "var(--dl-slate)", n: "未执行 " + nz(q.unexecutedCount) }
    ];
    var valid = nz(q.executedCount) - nz(q.skippedCount);
    var body = '<div class="dl-qgrid"><div class="dl-qbox"><h4>回归执行分布</h4>'
      + bar(segs, nz(q.caseCount), 14) + legend(segs)
      + '<div class="dl-qnums"><div><b>' + (q.passRatePct == null ? "—" : num(q.passRatePct) + "%")
      + "</b>通过率（通过 / 有效执行）</div><div><b>" + nz(q.executedCount) + "/" + nz(q.caseCount)
      + "</b>执行覆盖</div><div><b>" + valid + "</b>有效分母（去跳过）</div></div></div>"
      + '<div class="dl-qbox"><h4>验证口径</h4><div class="dl-defs">'
      + '<div class="dl-def"><span class="grow">通过</span><b>' + nz(q.passedCount) + "</b></div>"
      + '<div class="dl-def"><span class="grow">失败 / 阻塞（均不计入通过）</span><b>' + (nz(q.failedCount) + nz(q.blockedCount)) + "</b></div>"
      + '<div class="dl-def"><span class="grow">跳过（本次不适用，出分母）</span><b>' + nz(q.skippedCount) + "</b></div>"
      + '<div class="dl-def total"><span class="grow">圈选 / 已执行</span><b>' + nz(q.caseCount) + " / " + nz(q.executedCount) + "</b></div>"
      + "</div></div></div>" + setEvidenceBlock(q) + gap() + narr(d, "issue", view);
    return sec("quality", n, "质量与验证",
      (q.planName || "测试计划") + " · " + nz(q.caseCount) + " 条用例" + (nz(q.planCount) > 1 ? " · " + nz(q.planCount) + " 个计划" : ""), body);
  }

  /* 团队共享分组进证据：只列结果分布，不复制用例全文，也不改变阻断判定 */
  function setEvidenceBlock(q) {
    var sets = arr(q.caseSets);
    if (!sets.length) return "";
    var cell = function (v) { return "<td>" + nz(v) + "</td>"; };
    return gap() + '<div class="dl-qbox"><h4>团队共享分组 · 结果分布</h4>'
      + '<table class="dl-set-tbl"><thead><tr><th>分组</th><th>类型</th><th>条数</th><th>通过</th><th>失败</th><th>阻塞</th><th>跳过</th><th>未执行</th></tr></thead><tbody>'
      + sets.map(function (s) {
        return "<tr><td>" + esc(s.name || s.id || "—") + "</td><td>" + (s.kind === "dynamic" ? "动态收录" : "手工挑选") + "</td>"
          + cell(s.total) + cell(s.passed) + cell(s.failed) + cell(s.blocked) + cell(s.skipped) + cell(s.untested) + "</tr>";
      }).join("") + "</tbody></table>"
      + '<p class="dl-set-note">分组是引用不是复制：一条用例可进多个分组，条数不能相加当总数。只有团队共享分组进证据，指定成员 / 仅自己可见的分组不写入；分布只作呈现，不改变发布阻断判定。</p></div>';
  }

  function secDefects(d, n) {
    var def = d.defects || {}, o = options(d);
    if (def.missing) {
      return sec("defects", n, "缺陷与已知问题", "无关联缺陷记录",
        missing("系统内没有与本版本关联的缺陷记录。<b>已知问题清单为空不代表没有质量问题</b>，未执行回归时尤其如此。"));
    }
    var tiles = '<div class="dl-mgrid">'
      + metric("defects", nz(def.totalCount), "项", "关联缺陷", "发现或计划版本指向本版本", "pri")
      + metric("fixedDefects", nz(def.fixedCount), "项", "已修复关闭", "当前处于已完成列", "ok")
      + metric("defects", nz(def.openCount), "项", "遗留未关闭", "逐项列在下方", nz(def.openCount) ? "warn" : "ok")
      + metric("blockerDefects", nz(def.blockerOpenCount), "项", "可能阻塞验收", "未关闭且阻断 / 严重", nz(def.blockerOpenCount) ? "bad" : "ok")
      + "</div>";
    var sev = '<div class="dl-qbox"><h4>严重度分布</h4><div class="dl-defs">'
      + arr(def.bySeverity).map(function (x) {
        return '<div class="dl-def"><span class="p ' + esc(x.severity) + '">' + esc(x.severityName) + "</span>"
          + '<span class="grow">' + (nz(x.open) ? "未关闭 " + nz(x.open) + " 项" : "全部已关闭") + "</span><b>" + nz(x.total) + " 项</b></div>";
      }).join("")
      + '<div class="dl-def total"><span class="grow">合计</span><b>' + nz(def.totalCount) + " 项 · 未关闭 " + nz(def.openCount) + "</b></div>"
      + "</div></div>";
    var openRows = arr(def.open);
    var openBox = '<div class="dl-qbox"><h4>遗留清单（' + openRows.length + " 项）</h4>"
      + (openRows.length
        ? '<div class="dl-defs">' + openRows.map(function (x) {
          return '<div class="dl-def"><span class="p ' + esc(x.severity) + '">' + esc(x.severityName) + "</span>"
            + '<span class="grow">' + esc(x.title) + '<i class="dl-def-id">' + esc(itemNo(x)) + "</i></span>"
            + (x.blocksAcceptance ? badge("bad", "阻塞验收") : badge("", x.regressionName || x.columnName || "未关闭")) + "</div>";
        }).join("") + "</div>"
        : '<div class="dl-def"><span class="grow">本版本关联缺陷已全部关闭</span>' + badge("ok", "无遗留") + "</div>")
      + "</div>";
    var fixed = arr(def.fixed), shown = fixed.slice(0, 6);
    var fixedBlock = fixed.length
      ? gap() + '<div class="dl-rows"><div class="dl-row head"><span>严重度</span><span>已修复缺陷</span><span>完成日</span><span>状态</span></div>'
        + shown.map(function (x) {
          var sub = [itemNo(x), o.tone === "customer" ? "" : x.owner, x.environment].filter(Boolean).join(" · ");
          return '<div class="dl-row body"><span class="dl-mod">' + esc(x.severityName) + "</span>"
            + '<span class="tt"><b>' + esc(x.title) + "</b><span>" + esc(sub) + "</span></span>"
            + '<span class="ty">' + esc(dateText(x.completedAt)) + "</span><span>" + badge("ok", "已修复") + "</span></div>";
        }).join("") + "</div>"
        + (fixed.length > shown.length
          ? '<div class="dl-more-row plain"><span class="dl-sec-hint" style="margin:0">另有 ' + (fixed.length - shown.length)
            + " 项已修复缺陷，完整清单见缺陷库（按本版本筛选）</span></div>" : "")
      : "";
    return sec("defects", n, "缺陷与已知问题",
      "已修复 " + nz(def.fixedCount) + " · 遗留 " + nz(def.openCount) + (nz(def.blockerOpenCount) ? " · " + nz(def.blockerOpenCount) + " 项阻塞验收" : ""),
      tiles + '<div class="dl-qgrid">' + sev + openBox + "</div>" + fixedBlock);
  }

  function secEffort(d, n) {
    var e = d.effort || {}, o = options(d), title = o.tone === "customer" ? "投入概况" : "投入与负载";
    if (e.missing) {
      return sec("effort", n, title, "未记录工时",
        missing("该版本范围内<b>没有计时与补记记录</b>，投入无法给出。不用完成数量或预估工时反推实际投入。"));
    }
    var list = arr(o.effortDim === "member" ? e.byMember : e.byModule);
    var max = list.reduce(function (m, x) { return Math.max(m, nz(x.minutes)); }, 1);
    var colors = ["var(--primary)", "var(--dl-teal)", "var(--plum)", "var(--warning)", "var(--dl-magenta)", "var(--info)"];
    var body = '<div class="dl-mgrid c3">'
      + metric("effort", hours(e.workMinutes), "h", "实际投入", "计时 + 补记", "pri")
      + metric("estimate", hours(e.estimateMinutes), "h", "预估工时", "版本范围内工作项", "")
      + metric("deviation", signed(hours(e.deviationMinutes)), "h", "偏差",
        e.deviationPct == null ? "预估为 0，不给偏差率" : "偏差率 " + signed(e.deviationPct) + "%",
        nz(e.deviationMinutes) > 0 ? "warn" : "ok")
      + "</div>"
      + (list.length
        ? '<div class="dl-hbars">' + list.map(function (x, i) {
          return '<div class="dl-hb"><span class="hn">' + esc(x.name) + "</span>"
            + '<span class="ht"><i style="width:' + (nz(x.minutes) / max * 100) + "%;background:" + colors[i % colors.length] + '"></i></span>'
            + '<span class="hv">' + hours(x.minutes) + "h · " + nz(x.pct) + "%</span></div>";
        }).join("") + "</div>"
        : missing("有工时合计但没有可分组的明细，按" + (o.effortDim === "member" ? "成员" : "分类") + "拆分不可用。"))
      + '<div class="dl-effort-foot"><span>口径：版本范围内工作项的<b>计时 + 补记</b>，不用于计费结算</span>'
      + "<span>参与 <b>" + nz(e.memberCount) + "</b> 人</span>"
      + (o.tone === "customer" ? "<span>不含成员明细</span>" : "<span>点击数字可看来源</span>") + "</div>";
    return sec("effort", n, title, "有效工时，不用于计费结算", body);
  }

  function secRelease(d, n, view) {
    var rel = d.release, o = options(d), g = gates(d);
    var plan = planBlock(d, o);
    if (!rel) {
      return sec("release", n, "发布与运行信息", "尚未确认发布",
        missing("尚无成功的生产发布记录，运行信息不可给出。测试环境发布、失败与回滚都不构成对外交付依据。")
        + (plan ? gap() + plan : ""));
    }
    var boxes = [
      kv("环境与操作", (rel.environmentName || rel.environment) + " · " + (rel.operationName || OPERATION_NAMES[rel.operation] || "部署")),
      kv("发布结果", (rel.result === "success" ? "成功" : rel.result === "failed" ? "失败" : "未记录") + " · " + (COVERAGE_NAMES[rel.coverage] || rel.coverage || "覆盖未知")),
      kv("实际发生时间", timeText(rel.occurredAt)),
      kv("记录时间", timeText(rel.recordedAt)),
      kv("目标就绪日", dateText(d.targetDate)),
      kv("发布延迟", rel.delayDays == null ? "未设置目标日，不给延迟" : nz(rel.delayDays) > 0 ? "晚 " + nz(rel.delayDays) + " 天" : "未晚于目标日"),
      kv("本次快照项数", "已发布 " + nz(rel.publishedCount) + " 项 · 未纳入 " + nz(rel.excludedCount) + " 项"),
      kv("发布尝试", "共 " + nz(rel.attemptCount) + " 次 · 成功 " + nz(rel.successCount) + " · 回滚 " + nz(rel.rollbackCount)),
      kv(o.tone === "customer" ? "发布方" : "实际执行人", o.tone === "customer" ? rel.releasedByName : rel.executorName)
    ];
    /* 制品坐标、部署目标与校验值都是内部运行信息：客户版整行不出现，而不是显示「未记录」 */
    if (o.tone !== "customer") {
      boxes.push(kv("部署目标", arr(rel.targets).join("、")));
      boxes.push(kvMono("制品标识", rel.artifactRef));
      if (o.evidence >= 2) boxes.push(kvMono("制品 SHA256", rel.artifactDigest || "未记录"));
    }
    if (txt(rel.relatedReleaseId)) boxes.push(kv("关联正式事件", noText("REL", rel.relatedReleaseNo, rel.relatedReleaseId)));
    if (txt(rel.deviationReason)) boxes.push(kv("未按计划发布的原因", rel.deviationReason, "wide"));
    if (txt(rel.failureReason)) boxes.push(kv("失败原因", rel.failureReason, "wide"));
    if (txt(rel.notes)) boxes.push(kv("发布说明", rel.notes, "wide"));
    return sec("release", n, "发布与运行信息",
      "记录 " + relNo(rel) + (g.production ? " · 可作为对外交付依据" : " · 不构成对外交付依据"),
      '<div class="dl-kvs">' + boxes.join("") + "</div>"
      + (g.production ? "" : gap() + missing("该记录不是成功的生产部署，<b>不构成对外交付依据</b>；对外说明请选择成功的生产发布记录。"))
      + (plan ? gap() + plan : ""));
  }

  /* 发布窗口与回滚约定：原文引用发布计划里团队写下的内容，系统不改写、不代拟 */
  function planBlock(d, o) {
    var p = d.plan;
    if (!p) return "";
    var boxes = [
      kv("计划窗口", p.plannedAt ? timeText(p.plannedAt) : "未定"),
      kv("计划状态", p.statusName || p.status || "未记录"),
      kv("环境与覆盖", (p.environmentName || p.environment || "未记录") + " · " + (COVERAGE_NAMES[p.coverage] || "覆盖未知")),
      kv("计划范围", nz(p.taskCount) + " 项工作项" + (nz(p.versionCount) > 1 ? " · 跨 " + nz(p.versionCount) + " 个版本" : ""))
    ];
    /* 部署目标是 prod-shanghai-a 这类机房主机键，和发布记录里的制品坐标同属内部运行信息：客户版两处都不给 */
    if (o.tone !== "customer" && arr(p.targets).length) boxes.push(kv("部署目标", arr(p.targets).join("、")));
    if (o.tone !== "customer" && txt(p.ownerName)) boxes.push(kv("计划负责人", p.ownerName));
    if (nz(p.versionCount) > 1) boxes.push(kv("同批版本", arr(p.versionNames).join("；"), "wide"));
    if (txt(p.notes)) boxes.push(kv("发布安排（计划原文）", p.notes, "wide"));
    if (txt(p.risks)) boxes.push(kv("风险与回滚约定（计划原文）", p.risks, "wide"));
    return '<div class="dl-plan"><div class="dl-plan-head">' + icon("calendar", 13)
      + "<b>发布计划与窗口</b><span>计划 " + esc(planNo(p)) + " · 原文引用，不改写</span></div>"
      + '<div class="dl-kvs">' + boxes.join("") + "</div>"
      + (txt(p.risks) ? "" : '<div class="dl-plan-note">该计划未填写风险与回滚约定，此处不代拟；如需对外承诺回滚口径，请在发布计划中补齐。</div>')
      + "</div>";
  }

  function secRisks(d, n, view) {
    var o = options(d), rows = arr(d.risks), showOwner = o.tone !== "customer";
    var cols = showOwner ? "minmax(0,1.4fr) 1fr 78px 1fr 92px" : "minmax(0,1.4fr) 1fr 1fr 92px";
    if (!rows.length) {
      return sec("risks", n, "后续计划与风险", "无遗留事项",
        missing("承诺范围已全部交付，且没有未关闭缺陷与未验证项，系统内没有需要跟踪的后续事项。"));
    }
    /* 一页纸只铺前 6 项（后端已按严重度排序）；其余指回对应区块，不在这里重复整张范围表 */
    var expanded = !view.readonly && view.risksExpanded;
    var shown = expanded ? rows : rows.slice(0, 6);
    var rest = rows.length - shown.length;
    var body = '<div class="dl-rows"><div class="dl-row head" style="grid-template-columns:' + cols + '">'
      + "<span>事项</span><span>影响</span>" + (showOwner ? "<span>责任人</span>" : "") + "<span>下一步</span><span>状态</span></div>"
      + shown.map(function (x) {
        return '<div class="dl-row body" style="grid-template-columns:' + cols + '">'
          + '<span class="tt"><b>' + esc(x.title) + "</b>"
          + (txt(x.refId) ? "<span>" + esc(x.refId) + "</span>" : "") + "</span>"
          + '<span class="cell">' + esc(x.impact) + "</span>"
          + (showOwner ? '<span class="cell">' + esc(x.owner || "待指派") + "</span>" : "")
          + '<span class="cell">' + esc(x.next) + "</span>"
          + "<span>" + badge(x.tone, x.status) + "</span></div>";
      }).join("") + "</div>"
      + (rest > 0
        ? '<div class="dl-more-row' + (view.readonly ? " plain" : "") + '">'
          + (view.readonly
            ? '<span class="dl-sec-hint" style="margin:0">另有 ' + rest + " 项后续事项，逐项清单见「交付范围」与「缺陷与已知问题」</span>"
            : '<button class="btn sm ghost" type="button" data-dl-act="risks">展开其余 ' + rest + " 项" + icon("chevronRight", 12) + "</button>")
          + "</div>"
        : expanded && rows.length > 6
          ? '<div class="dl-more-row"><button class="btn sm ghost" type="button" data-dl-act="risks">收起，只看前 6 项</button></div>'
          : "");
    return sec("risks", n, "后续计划与风险",
      rows.length + " 项 · " + (showOwner ? "按严重度排序，含责任人与下一步" : "按严重度排序，供了解后续安排"), body);
  }

  function secAcceptance(d, n, view) {
    var a = d.acceptance || {}, kind = a.conclusionKind || "unverified";
    var cls = kind === "verified" ? "ok" : kind === "partial" ? "warn" : "bad";
    var name = kind === "verified" ? "具备验收条件" : kind === "partial" ? "部分达成，需逐项核对" : "尚不可验收";
    var ic = kind === "verified" ? "checkCircle" : kind === "partial" ? "alert" : "alertCircle";
    var basis = arr(a.basis), conds = arr(a.conditions);
    var body = '<div class="dl-conclusion ' + cls + '"><span class="cc">' + icon(ic, 16) + "</span><div>"
      + "<b>" + esc(name) + "</b><p>" + esc(kind === "verified"
        ? "结论由系统记录派生，签认仍需人工完成。"
        : "结论由系统记录派生：存在未纳入范围的承诺、未关闭的严重缺陷或缺少回归结果。") + "</p></div></div>"
      + narr(d, "acceptance", view) + gap()
      + '<div class="dl-qgrid"><div class="dl-qbox"><h4>验收依据（可核对的系统记录）</h4>'
      + (basis.length
        ? '<ul class="dl-condlist">' + basis.map(function (t) {
          return '<li class="ok"><span class="ci">' + icon("check", 11) + "</span><span>" + esc(t) + "</span></li>";
        }).join("") + "</ul>"
        : missing("没有可核对的系统记录作为验收依据。"))
      + "</div>"
      + '<div class="dl-qbox"><h4>验收条件（取自需求验收标准）</h4>'
      + (conds.length
        ? '<ul class="dl-condlist">' + conds.map(function (t, i) {
          var cut = String(t).indexOf("：");
          var lead = cut > 0 ? String(t).slice(0, cut) : "";
          var rest = cut > 0 ? String(t).slice(cut + 1) : String(t);
          return '<li><span class="ci">' + p2(i + 1) + '</span><span class="ct">'
            + (lead ? "<b>" + esc(lead) + "</b>" : "") + esc(rest) + "</span></li>";
        }).join("") + "</ul>"
        : missing("关联需求未填写验收标准，此处不代拟条件。"))
      + "</div></div>"
      + gap() + '<div class="dl-kvs">'
      + kv("阻塞验收的缺陷", nz(a.blockerCount) ? nz(a.blockerCount) + " 项（阻断 / 严重且未关闭）" : "无")
      + kv("人工签认", a.signOffPending ? "待双方签认，系统不代替签字" : "已签认")
      + (txt(a.note) ? kv("验收补充（人工填写）", a.note, "wide") : "")
      + "</div>"
      + signOff(d);
    return sec("acceptance", n, "验收与结论", "依据只读 · 结论由记录派生", body);
  }

  /* 签认栏：纸面上留白供双方手签，系统只印角色与已知的编制人，不生成签名、不预填日期 */
  function signOff(d) {
    var rows = [
      { role: "交付方", who: txt(d.ownerName) ? "编制：" + d.ownerName : "编制：未记录" },
      { role: "接收方", who: audience(d) }
    ];
    return '<div class="dl-signoff"><div class="dl-signoff-head">' + icon("edit", 13)
      + "<b>验收签认</b><span>下方留白供双方手签；系统不代替签字，签认前本页结论仅为记录派生结果</span></div>"
      + '<div class="dl-signoff-grid">' + rows.map(function (x) {
        return '<div class="dl-sign"><span class="sr">' + esc(x.role) + "</span>"
          + '<span class="sw">' + esc(x.who) + "</span>"
          + '<span class="sl"><i>签字</i></span><span class="sl"><i>日期</i></span></div>';
      }).join("") + "</div></div>";
  }

  function secSupport(d, n) {
    var contact = txt(d.supportContact);
    var body = '<div class="dl-kvs">'
      + kv("交付对象", audience(d))
      + kv("编制", d.ownerName || "未记录")
      + kv("支持联系人", contact, "wide")
      + "</div>"
      + (contact ? "" : gap() + missing("未填写支持联系人。接收人拿到本说明后需要一个可联系的人，建议在右侧控制区补齐。"));
    return sec("support", n, "支持与联系", "人工填写 · 随快照冻结", body);
  }

  function secInternal(d, n, view) {
    var val = narrative(d, "internal");
    var editable = !locked(d) && !view.readonly && d.canEdit !== false && (view.editMode || view.editingField === "internal");
    var body = '<div class="dl-narr-wrap"><div class="dl-narr" data-dl-field="internal"'
      + (editable ? ' contenteditable="true" spellcheck="false" role="textbox" aria-label="编辑内部备注"' : "") + ">"
      + esc(val == null ? "" : val) + "</div>"
      + (val == null && !editable && !view.readonly && d.canEdit !== false ? '<div class="dl-narr-bar"><span class="nb-t">尚未填写内部备注，点「编辑文字」后可写。</span></div>' : "")
      + "</div>"
      + (view.readonly ? "" : '<div class="dl-narr-bar">' + chip("bad", "切到客户版 / 管理版即隐藏，分享接口不下发", "lock") + "</div>");
    return sec("internal", n, "内部备注", "仅内部版可见 · 永不进入分享链接", body, "dl-internal-sec");
  }
  function secNote(d, n, view) {
    var editable = !locked(d) && !view.readonly && d.canEdit !== false && (view.editMode || view.editingField === "note");
    return sec("note", n, "补充说明", "由编制人填写",
      '<div class="dl-narr-wrap"><div class="dl-narr" data-dl-field="note"'
      + (editable ? ' contenteditable="true" spellcheck="false" role="textbox" aria-label="编辑补充说明"' : "") + ">"
      + esc(narrative(d, "note") || "") + "</div></div>");
  }

  function secEvidence(d, n, view) {
    var o = options(d), list = visibleEvidence(d), miss = arr(d.missing);
    var body = '<div class="dl-evlist">' + list.map(function (e) {
      var name = EVIDENCE_ICONS[e.icon] || e.icon || "note";
      return '<div class="dl-ev ' + esc(e.color || "") + '"><span class="ei">' + icon(name, 15) + "</span>"
        + '<div class="ec"><b>' + esc(e.name) + (e.internal ? " " + chip("", "内部") : "") + "</b>"
        + '<span class="em">' + esc(evidenceMeta(e)) + "</span></div>"
        + (e.missing ? badge("warn", "缺失")
          : view.readonly ? ""
          : '<button class="btn sm ghost" type="button" data-dl-act="goto" data-dl-view="' + esc(e.view || "")
            + '" data-dl-ref="' + esc(e.refId || "") + '" aria-label="打开' + esc(e.name) + '原始记录">' + icon("extlink", 13) + "</button>")
        + "</div>";
    }).join("") + "</div>"
      + (o.evidence < 2 && !view.readonly
        ? '<div class="dl-more-row plain"><button class="btn sm ghost" type="button" data-dl-act="evidence-level" data-dl-lv="2">显示全部证据（含制品校验值）'
          + icon("chevronRight", 12) + "</button></div>" : "")
      + (miss.length
        ? gap() + missing("<b>系统内确实没有记录的部分</b>（不推断、不补造）：<br>" + miss.map(esc).join("<br>")) : "");
    return sec("evidence", n, "证据与附件",
      EVIDENCE_NAMES[o.evidence] + (view.readonly ? " · 均来自系统记录" : " · 可追溯到原始记录"), body);
  }

  function secCaliber(d, n) {
    var rows = arr(d.calibers);
    return sec("caliber", n, "附录 · 统计口径", "每个数字的定义与分母",
      '<table class="dl-caliber-tbl"><thead><tr><th>指标</th><th>定义与分母</th><th>数据来源</th></tr></thead><tbody>'
      + rows.map(function (x) {
        return "<tr><td>" + esc(x.name) + "</td><td>" + esc(x.definition) + "</td><td>" + esc(x.source) + "</td></tr>";
      }).join("") + "</tbody></table>");
  }
  function secRevisions(d, n) {
    var rows = arr(d.revisions);
    return sec("revisions", n, "附录 · 修订记录", rows.length + " 份已导出快照",
      rows.map(function (x) {
        return '<div class="dl-rev"><span class="dl-sec-idx">' + esc(p2(x.seq)) + "</span>"
          + '<div class="rc"><b>' + esc(x.docNo) + "</b><span>"
          + esc(timeText(x.createdAt) + " · " + (x.createdByName || "未记录") + " · " + toneName(x.tone)
            + " · 校验值 " + String(x.contentHash || "").slice(0, 12)) + "</span></div>"
          + (x.shared ? badge("pri", "已分享") : badge("", "未分享")) + "</div>";
      }).join(""));
  }

  /* ==================== 纸张 ==================== */

  var HOURGLASS = '<svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 3.5h10M5 16.5h10M6 3.5c0 3.2 1.3 4.8 4 6.5-2.7 1.7-4 3.3-4 6.5M14 3.5c0 3.2-1.3 4.8-4 6.5 2.7 1.7 4 3.3 4 6.5"/></svg>';

  function sheetHTML(d, viewOpts) {
    var view = viewOpts || {}, o = options(d), g = gates(d), rel = d.release;
    var list = sectionList(d), idx = {};
    list.forEach(function (s, i) { idx[s.k] = p2(i + 1); });
    var sub = o.tone === "customer" ? "提交 " + audience(d) + " · 说明本次交付范围与实际发布内容"
      : o.tone === "manager" ? "内部管理版 · 含投入、负载与风险责任人"
      : "内部复盘版 · 含内部备注，不对外";
    /* 未确认生产发布时水印与警示不可关闭：导出的管理版也必须一眼看出是草稿 */
    var watermark = g.blocked || (!!o.watermark && !view.clean);
    var head = '<div class="dl-doc-head">'
      + (watermark ? '<div class="dl-watermark">草稿</div>' : "")
      + (o.brand ? '<div class="dl-letter"><span class="dl-mark">' + HOURGLASS + "</span>"
        + '<div><div class="lt">沙漏 · 交付报告</div><div class="ls">DELIVERY REPORT</div></div>'
        + '<span class="grow"></span><div class="dl-doc-no">' + esc(d.docNo || "未编号") + "<br>"
        + esc(timeText(d.generatedAt)) + "</div></div>" : "")
      + '<div class="dl-kicker">' + esc(toneName(o.tone)) + (view.readonly ? " · 只读快照" : "") + "</div>"
      + '<h1 class="dl-doc-title">' + esc(d.projectName || "未归属项目") + " · " + esc(d.versionName || "") + "</h1>"
      + '<p class="dl-doc-sub">' + esc(sub) + "</p>"
      + '<div class="dl-doc-meta">'
      + "<div><span>交付对象</span><strong>" + esc(audience(d)) + "</strong></div>"
      + "<div><span>交付周期</span><strong>"
      + (d.periodStart || d.periodEnd
        ? '<span class="dt">' + esc(dateText(d.periodStart)) + '</span> → <span class="dt">'
          + esc(dateText(d.periodEnd)) + "</span>"
        : "未记录周期") + "</strong></div>"
      + "<div><span>发布记录</span><strong>" + (rel
        ? '<span class="rid">' + esc(relNo(rel)) + "</span>"
          + esc((rel.environmentName || rel.environment) + " · " + timeText(rel.occurredAt))
        : "尚未确认") + "</strong></div>"
      + "<div><span>编制</span><strong>" + esc(d.ownerName || "未记录") + "</strong></div>"
      + "</div>"
      + '<div class="dl-doc-flags">'
      + '<span class="dl-chip pri"><i class="dl-dot pri"></i>由系统记录自动生成</span>'
      + (g.blocked ? chip("bad", "发布未确认") : chip("ok", (rel.environmentName || "生产") + "发布已确认", "check"))
      + (g.pending.length && !view.readonly ? chip("warn", g.pending.length + " 处待确认") : chip("ok", "文字已确认", "check"))
      + (locked(d) || view.readonly ? chip("plum", "不可变快照", "lock") : "")
      + (nz(d.snapshotSeq) ? chip("plum", "第 " + nz(d.snapshotSeq) + " 份") : "")
      + "</div>"
      + (view.readonly || view.clean ? "" : '<div class="dl-doc-tools">'
        + '<button class="btn sm" type="button" data-dl-act="edit-mode"' + (locked(d) || d.canEdit === false ? " disabled" : "")
        + (locked(d) ? ' title="快照已锁定，不能编辑"' : d.canEdit === false ? ' title="你对该项目只有查看权限，不能编辑文字"' : "") + ">"
        + icon("edit", 13) + (view.editMode ? "完成编辑" : "编辑文字") + "</button>"
        + '<button class="btn sm ghost" type="button" data-dl-act="sources">' + icon("eye", 13) + "数据来源总览</button>"
        + chip("", "数字只读 · 点击任意数字看来源") + "</div>")
      + "</div>"
      + (g.blocked
        ? '<div class="dl-doc-warning">未确认生产发布：本说明为内部草稿'
          + (o.tone === "customer" ? "，客户版不可导出" : "")
          + "。实际交付以成功的生产发布记录为准，完成数量不代表已交付。</div>" : "");

    var body = secSummary(d, idx.summary, view) + secScope(d, idx.scope, view);
    if (idx.demands) body += secDemands(d, idx.demands);
    if (idx.changes) body += secChanges(d, idx.changes, view);
    body += secQuality(d, idx.quality, view);
    if (idx.defects) body += secDefects(d, idx.defects);
    if (idx.effort) body += secEffort(d, idx.effort);
    if (idx.release) body += secRelease(d, idx.release, view);
    body += secRisks(d, idx.risks, view);
    if (idx.acceptance) body += secAcceptance(d, idx.acceptance, view);
    if (idx.support) body += secSupport(d, idx.support);
    if (idx.internal) body += secInternal(d, idx.internal, view);
    if (idx.note) body += secNote(d, idx.note, view);
    body += secEvidence(d, idx.evidence, view);
    if (idx.caliber) body += secCaliber(d, idx.caliber);
    if (idx.revisions) body += secRevisions(d, idx.revisions);

    var foot = '<div class="dl-doc-foot">本说明由沙漏根据系统记录自动生成，实际交付以发布记录为准；不替代部署执行、流水线验证或客户验收签认。'
      + "数字为只读统计，点击任意数字可查看口径与来源记录；标注「未记录 / 未验证」的内容表示系统内确实没有记录，未做推断。<br>"
      + "<b>" + esc(d.docNo || "未编号") + "</b> · 生成时间 " + esc(timeText(d.generatedAt)) + " · " + esc(toneName(o.tone))
      + (locked(d) || view.readonly ? " · 快照已锁定，内容不随系统变化" : " · 草稿，导出后锁定")
      + (txt(d.contentHash) ? " · 内容校验值 " + esc(String(d.contentHash).slice(0, 16)) : "")
      + "</div>";
    return head + body + foot;
  }
  function sheetClass(d) {
    return "dl-sheet" + (options(d).density === "compact" ? " compact" : "");
  }
  function sheetMarkup(d, view) {
    /* a4：按真实 A4 内容宽排版，预览与打印共用同一套收缩规则，否则预览是 4 列、印出来是 2 列 */
    var a4 = view && view.a4 ? " dl-a4" : "";
    return '<article class="' + sheetClass(d) + a4 + '">' + sheetHTML(d, view) + "</article>";
  }

  /* ==================== 数字来源 ==================== */

  function sourceInfo(d, key) {
    var c = d.counts || {}, def = d.defects || {}, e = d.effort || {}, ds = d.demandSummary || {};
    var rel = d.release, rows = [];
    function row(id, m, s) { return { id: id, m: m, s: s }; }
    function scopeRow(x) { return row(x.ref || x.id, x.title, [x.module, x.owner, x.targetVersionName].filter(Boolean).join(" · ")); }
    if (key === "released") {
      rows = (rel ? [row(relNo(rel), "发布快照 · 已上线 " + nz(rel.publishedCount) + " 项 · 未纳入 " + nz(rel.excludedCount) + " 项",
        (rel.environmentName || rel.environment) + " · " + timeText(rel.occurredAt) + " · 不可变快照，记录后不可修改")] : [])
        .concat(arr(d.scope).filter(function (x) { return x.state === "released"; }).slice(0, 8).map(scopeRow));
      return {
        title: "已上线 " + nz(c.released) + " / " + nz(c.planned), view: "phase", refId: d.versionId,
        caliber: "口径：选中发布记录快照中处理结果为「已上线」的工作项数 / 版本承诺台账项数（当前绑定 + 基线内已移出）。完成列不等于交付。",
        rows: rows
      };
    }
    if (key === "kinds") {
      var kk = kindCounts(d);
      return {
        title: "新增 " + kk.new + " · 优化 " + kk.improve + " · 修复 " + kk.fix, view: "phase", refId: d.versionId,
        caliber: "口径：工作项按其关联需求在需求池登记的性质（新功能 / 体验优化 / 缺陷 / 其他）归类；未关联需求的工作项不推断性质，单独计为「未关联需求」。",
        rows: arr(d.scope).filter(function (x) { return blocked(d) || x.state === "released"; }).map(function (x) {
          return row(itemNo(x), x.title, [KIND_NAMES[x.kind] || "未关联需求", x.demandTitle, x.projectName].filter(Boolean).join(" · "));
        })
      };
    }
    if (key === "projects") {
      return {
        title: "涉及 " + arr(d.projects).length + " 个项目 · " + nz(ds.total) + " 条需求", view: "phase", refId: d.versionId,
        caliber: "口径：项目取发布快照内工作项的归属项目；需求取本次承诺范围内涉及的需求（含需求池在册与快照出现过的需求）。单项目版本只有一行。",
        rows: arr(d.projects).map(function (p) {
          return row(p.id, p.name, "已上线 " + nz(p.releasedCount) + " 项 · 未上线 " + nz(p.pendingCount) + " 项 · 共 " + nz(p.taskCount) + " 项");
        })
      };
    }
    if (key === "unshipped") {
      var off = arr(d.scope).filter(function (x) { return x.state !== "released"; });
      return {
        title: "本次未上线 " + off.length + " 项", view: "phase", refId: d.versionId,
        caliber: "口径：承诺台账中未进入本次发布快照的项，含未完成、已完成未纳入与改版本延后；原因取台账列与目标版本，不推断。",
        rows: off.map(function (x) {
          return row(itemNo(x), x.title, [SCOPE_STATE_NAMES[x.state] || x.state, x.reason, x.targetVersionName ? "去向 " + x.targetVersionName : ""].filter(Boolean).join(" · "));
        })
      };
    }
    if (key === "demands") {
      return {
        title: "需求兑现率 " + (ds.ratePct == null ? "—" : num(ds.ratePct) + "%"), view: "demands", refId: null,
        caliber: "口径：关联工作项全部纳入发布快照的需求数 / 本次涉及需求总数。部分兑现与延后都不计入已兑现。",
        rows: arr(d.demands).map(function (x) {
          return row(x.id, x.title, (STATE_NAMES[x.state] || x.state) + " · 工作项 " + nz(x.releasedCount) + " / " + nz(x.taskCount)
            + (x.targetVersionName ? " · 去向 " + x.targetVersionName : ""));
        })
      };
    }
    if (key === "defects" || key === "blockerDefects") {
      var list = key === "blockerDefects"
        ? arr(def.open).filter(function (x) { return x.blocksAcceptance; }) : arr(def.open);
      return {
        title: key === "blockerDefects" ? "阻塞验收 " + nz(def.blockerOpenCount) + " 项" : "未关闭缺陷 " + nz(def.openCount) + " 项",
        view: "defects", refId: null,
        caliber: key === "blockerDefects"
          ? "口径：未关闭且严重度为阻断 / 严重的缺陷；一般与轻微不阻塞验收。"
          : "口径：发现版本或计划版本指向本版本、且当前不在「已完成」列的缺陷。",
        rows: def.missing ? [row("—", "无关联缺陷记录", "不代表没有质量问题")]
          : list.length ? list.map(function (x) {
            return row(itemNo(x), x.title, [x.severityName, x.columnName, x.regressionName, x.owner, x.targetVersionName].filter(Boolean).join(" · "));
          }) : [row("—", "没有符合条件的缺陷", "全部已关闭")]
      };
    }
    if (key === "fixedDefects") {
      return {
        title: "已修复关闭 " + nz(def.fixedCount) + " 项", view: "defects", refId: null,
        caliber: "口径：关联本版本且当前处于「已完成」列的缺陷，完成日取工作项完成时间。",
        rows: arr(def.fixed).map(function (x) {
          return row(itemNo(x), x.title, [x.severityName, x.owner, dateText(x.completedAt)].filter(Boolean).join(" · "));
        })
      };
    }
    if (key === "effort") {
      return {
        title: "实际投入 " + hours(e.workMinutes) + " 小时", view: "report", refId: null,
        caliber: "口径：版本范围内工作项的计时 + 补记合计；有发布快照时取快照内工时。不是计费工时，不用于结算。",
        rows: e.missing ? [row("—", "无计时与补记记录", "不用完成数量或预估反推投入")]
          : arr(e.byMember).map(function (x) { return row(x.name, hours(x.minutes) + " 小时", "占比 " + nz(x.pct) + "% · 计时明细可在工时报表下钻"); })
      };
    }
    if (key === "estimate") {
      return {
        title: "预估工时 " + hours(e.estimateMinutes) + " 小时", view: "phase", refId: d.versionId,
        caliber: "口径：版本范围内工作项预估分钟之和；有发布快照时取快照时刻的值，快照后预估变化不影响本说明。",
        rows: arr(d.scope).filter(function (x) { return nz(x.estimateMinutes); }).slice(0, 10).map(function (x) {
          return row(x.ref || x.id, x.title, "预估 " + hours(x.estimateMinutes) + " 小时");
        })
      };
    }
    if (key === "deviation") {
      return {
        title: "投入偏差 " + signed(hours(e.deviationMinutes)) + " 小时", view: "report", refId: null,
        caliber: "口径：实际投入 − 预估工时；偏差率以预估为分母，预估为 0 时不给比率。超出原因需人工在变更台账或补充说明里解释，系统不编造。",
        rows: arr(d.changes).filter(function (x) { return x.kind === "add" || x.kind === "date"; }).map(function (x) {
          return row(dateText(x.date), x.title, arr(x.tags).join(" · ") + (x.reason ? " · " + x.reason : ""));
        })
      };
    }
    return { title: "数据来源", caliber: "该数字来自系统记录，口径见附录「统计口径」。", rows: rows, view: "phase", refId: d.versionId };
  }
  function sourcesOverview(d) {
    return [
      { name: "交付摘要 / 交付内容", from: "版本承诺台账 + 发布记录快照", table: "version_task / version_commitment_task / version_release_item" },
      { name: "需求兑现", from: "需求池条目与工作项关联 + 发布快照", table: "demand / version_release_item" },
      { name: "变更说明", from: "承诺基线对照 + 排期与改版本日志", table: "version_commitment_task / task_log / version_log" },
      { name: "质量与验证", from: "测试计划执行结果", table: "test_plan / test_plan_case" },
      { name: "缺陷与已知问题", from: "缺陷库（按发现版本 / 计划版本）", table: "task.item_type = bug" },
      { name: "投入与负载", from: "计时与补记", table: "time_log / version_release_item.work_minutes" },
      { name: "发布与运行信息", from: "正式发布记录（含失败与回滚）", table: "version_release" },
      { name: "发布计划与窗口", from: "发布计划原文（窗口、部署目标、风险与回滚约定）", table: "version_release_plan / version_release_plan_task" },
      { name: "验收与结论", from: "发布记录 + 基线 + 回归结果 + 需求验收标准", table: "只读派生，不新增录入" },
      { name: "证据与附件", from: "发布记录、版本快照、测试报告、需求来源", table: "version_release / test_plan / demand" }
    ].map(function (x) { return { name: x.name, from: x.from, table: x.table, version: d.versionName }; });
  }

  /* ==================== 导出 ==================== */

  function markdown(d) {
    var o = options(d), c = d.counts || {}, q = d.quality || {}, def = d.defects || {}, ds = d.demandSummary || {};
    var e = d.effort || {}, rel = d.release, a = d.acceptance || {}, idx = {}, L = [];
    sectionList(d).forEach(function (s, i) { idx[s.k] = i + 1; });
    function heading(key, title) { L.push(""); L.push("## " + idx[key] + ". " + title); }
    function text(field) { var v = narrative(d, field); L.push(v == null ? autoText(d, field) : v); }
    L.push("# 交付报告 · " + (d.projectName || "") + " · " + (d.versionName || ""));
    L.push("");
    L.push("- 语气：" + toneName(o.tone) + "　交付对象：" + audience(d));
    L.push("- 交付周期：" + periodText(d));
    L.push("- 发布记录：" + (rel ? relNo(rel) + " · " + (rel.environmentName || rel.environment) + " · " + timeText(rel.occurredAt) : "尚未确认"));
    L.push("- 编制：" + (d.ownerName || "未记录") + "　编号：" + (d.docNo || "未编号") + "　生成时间：" + timeText(d.generatedAt));
    if (locked(d)) L.push("- 状态：不可变快照" + (txt(d.contentHash) ? "　内容校验值：" + d.contentHash : ""));
    heading("summary", "交付摘要");
    text("summary");
    L.push("");
    L.push("| 指标 | 数值 | 口径 |");
    L.push("| --- | --- | --- |");
    var kk = kindCounts(d);
    L.push("| 已上线 | " + nz(c.released) + " / " + nz(c.planned) + " | 发布快照中已上线的工作项 / 承诺台账 |");
    L.push("| 新增 / 优化 / 修复 | " + kk.new + " / " + kk.improve + " / " + kk.fix + " | 关联需求在需求池登记的性质；未关联需求不推断 |");
    L.push("| 涉及项目 / 涉及需求 | " + arr(d.projects).length + " / " + nz(ds.total) + " | 发布快照内工作项所属项目与实际涉及的需求 |");
    L.push("| 本次未上线 | " + nz(c.pending) + " | 承诺台账内未随本次发布交付（含延后 " + nz(c.deferred) + " 项） |");
    L.push("| 回归通过率 | " + (q.passRatePct == null ? "未执行回归" : num(q.passRatePct) + "%") + " | 通过 / （已执行 − 跳过） |");
    if (idx.demands) L.push("| 需求兑现率 | " + (ds.ratePct == null ? "—" : num(ds.ratePct) + "%") + " | 全部工作项已发布的需求 / 涉及需求 |");
    if (!def.missing) L.push("| 未关闭缺陷 | " + nz(def.openCount) + " | 其中阻塞验收 " + nz(def.blockerOpenCount) + " 项 |");
    if (idx.effort) L.push("| 实际投入 | " + (e.missing ? "未记录工时" : hours(e.workMinutes) + "h") + " | 计时 + 补记 |");
    heading("scope", "交付内容");
    var gk = gates(d), dmk = demandMap(d), scopeAll = arr(d.scope), scopeOff = [];
    scopeAll.forEach(function (x) { if (x.state !== "released") scopeOff.push(x); });
    var scopeList = gk.blocked ? scopeAll : scopeAll.filter(function (x) { return x.state === "released"; });
    L.push(gk.blocked ? "尚未确认生产发布：以下为承诺台账，未上线不代表已交付。" : "以下为本次发布快照内已上线的工作项，" + GROUPS[o.groupBy] + "分组。");
    if (!scopeList.length) L.push("- 无已上线工作项（不虚构交付内容）");
    scopeList.forEach(function (x) {
      var drow = x.demandId ? dmk[x.demandId] : null;
      var meta = [x.ref || itemNo(x), typeName(x), x.demandId ? demandLabel(drow, x.demandId, x.demandTitle) : "未关联需求",
        o.tone === "customer" ? "" : x.owner].filter(Boolean).join(" · ");
      L.push("- [" + (SCOPE_STATE_NAMES[x.state] || x.state) + "]" + (KIND_NAMES[x.kind] ? " " + KIND_NAMES[x.kind] : "") + " "
        + x.title + "（" + meta + "）");
    });
    if (!gk.blocked && scopeOff.length) {
      L.push("");
      L.push("**本次未上线**（" + scopeOff.length + " 项，不计入本次交付）");
      scopeOff.forEach(function (x) {
        L.push("- " + x.title + "（" + (x.ref || itemNo(x)) + "）　" + (x.reason || ""));
      });
    }
    if (idx.demands) {
      heading("demands", "需求兑现");
      arr(d.demands).forEach(function (x) {
        L.push("- [" + (STATE_NAMES[x.state] || x.state) + "] " + x.title + "（" + demandNo(x) + "）　工作项 " + nz(x.releasedCount) + "/" + nz(x.taskCount)
          + (x.targetVersionName ? "　去向 " + x.targetVersionName : ""));
      });
    }
    if (idx.changes) {
      heading("changes", "变更说明");
      text("change");
      arr(d.changes).forEach(function (x) {
        L.push("- " + dateText(x.date) + "　" + x.title + "　" + arr(x.tags).join(" / ") + "　" + (x.actorName || "")
          + (x.reason ? "　理由：" + x.reason : ""));
      });
      if (!arr(d.changes).length) L.push("- 无变更记录" + (d.baseline && d.baseline.capturedAt ? "（基线 " + timeText(d.baseline.capturedAt) + " 建立）" : "（未冻结基线）"));
    }
    heading("quality", "质量与验证");
    text("issue");
    if (arr(q.caseSets).length) {
      L.push("");
      L.push("团队共享分组 · 结果分布（分组间成员可重叠，条数不能相加当总数；只作呈现，不改变发布阻断判定）");
      arr(q.caseSets).forEach(function (s) {
        L.push("- " + (s.name || s.id || "—") + "（" + (s.kind === "dynamic" ? "动态收录" : "手工挑选") + "）　"
          + nz(s.total) + " 条：通过 " + nz(s.passed) + " / 失败 " + nz(s.failed) + " / 阻塞 " + nz(s.blocked)
          + " / 跳过 " + nz(s.skipped) + " / 未执行 " + nz(s.untested));
      });
    }
    if (idx.defects) {
      heading("defects", "缺陷与已知问题");
      if (def.missing) L.push("无关联缺陷记录；清单为空不代表没有质量问题。");
      else {
        L.push("共 " + nz(def.totalCount) + " 项，已修复 " + nz(def.fixedCount) + " 项，遗留 " + nz(def.openCount)
          + " 项，其中阻塞验收 " + nz(def.blockerOpenCount) + " 项。");
        arr(def.open).forEach(function (x) {
          L.push("- [遗留] " + x.severityName + " · " + x.title + "（" + itemNo(x) + "）　" + [x.columnName, x.regressionName, o.tone === "customer" ? "" : x.owner, x.targetVersionName].filter(Boolean).join(" · "));
        });
        arr(def.fixed).forEach(function (x) {
          L.push("- [已修复] " + x.severityName + " · " + x.title + "　完成 " + dateText(x.completedAt));
        });
      }
    }
    if (idx.effort) {
      heading("effort", o.tone === "customer" ? "投入概况" : "投入与负载");
      if (e.missing) L.push("未记录工时，不用完成数量或预估反推投入。");
      else {
        L.push("实际 " + hours(e.workMinutes) + "h · 预估 " + hours(e.estimateMinutes) + "h · 偏差 "
          + signed(hours(e.deviationMinutes)) + "h" + (e.deviationPct == null ? "" : "（" + signed(e.deviationPct) + "%）"));
        arr(o.effortDim === "member" ? e.byMember : e.byModule).forEach(function (x) {
          L.push("- " + x.name + "　" + hours(x.minutes) + "h　" + nz(x.pct) + "%");
        });
      }
    }
    if (idx.release) {
      heading("release", "发布与运行信息");
      if (!rel) L.push("尚未确认成功的生产发布，运行信息不可给出。");
      else {
        L.push("- 环境与操作：" + (rel.environmentName || rel.environment) + " · " + (rel.operationName || rel.operation));
        L.push("- 结果与覆盖：" + (rel.result === "success" ? "成功" : rel.result === "failed" ? "失败" : "未记录")
          + " · " + (COVERAGE_NAMES[rel.coverage] || rel.coverage || "未知"));
        L.push("- 实际发生：" + timeText(rel.occurredAt) + "　记录时间：" + timeText(rel.recordedAt));
        L.push("- 目标就绪日：" + dateText(d.targetDate) + "　延迟：" + (rel.delayDays == null ? "未设置目标日" : nz(rel.delayDays) + " 天"));
        if (o.tone !== "customer") {
          L.push("- 部署目标：" + (arr(rel.targets).join("、") || "未记录"));
          L.push("- 制品：" + (rel.artifactRef || "未记录"));
          if (o.evidence >= 2) L.push("- SHA256：" + (rel.artifactDigest || "未记录"));
        }
        L.push("- 发布尝试：共 " + nz(rel.attemptCount) + " 次 · 成功 " + nz(rel.successCount) + " · 回滚 " + nz(rel.rollbackCount));
        if (o.tone !== "customer") L.push("- 实际执行人：" + (rel.executorName || "未记录"));
        if (txt(rel.deviationReason)) L.push("- 未按计划发布的原因：" + rel.deviationReason);
        if (txt(rel.failureReason)) L.push("- 失败原因：" + rel.failureReason);
        if (txt(rel.notes)) L.push("- 说明：" + rel.notes);
      }
      if (d.plan) {
        var p = d.plan;
        L.push("");
        L.push("**发布计划与窗口**（计划 " + planNo(p) + "，原文引用）");
        L.push("- 计划窗口：" + (p.plannedAt ? timeText(p.plannedAt) : "未定") + "　状态：" + (p.statusName || p.status || "未记录"));
        L.push("- 环境与覆盖：" + (p.environmentName || p.environment || "未记录") + " · " + (COVERAGE_NAMES[p.coverage] || "覆盖未知")
          + "　计划范围：" + nz(p.taskCount) + " 项");
        if (o.tone !== "customer" && arr(p.targets).length) L.push("- 部署目标：" + arr(p.targets).join("、"));
        if (o.tone !== "customer" && txt(p.ownerName)) L.push("- 计划负责人：" + p.ownerName);
        if (nz(p.versionCount) > 1) L.push("- 同批版本：" + arr(p.versionNames).join("；"));
        L.push("- 发布安排：" + (txt(p.notes) || "未填写"));
        L.push("- 风险与回滚约定：" + (txt(p.risks) || "未填写，不代拟"));
      }
    }
    heading("risks", "后续计划与风险");
    arr(d.risks).forEach(function (x) {
      L.push("- " + x.title + (txt(x.refId) ? "（" + x.refId + "）" : "") + "　" + x.impact
        + (o.tone === "customer" ? "" : "　责任人 " + (x.owner || "待指派")) + "　" + x.next + "　" + x.status);
    });
    if (!arr(d.risks).length) L.push("- 无遗留事项");
    if (idx.acceptance) {
      heading("acceptance", "验收与结论");
      text("acceptance");
      L.push("");
      L.push("**验收依据**");
      arr(a.basis).forEach(function (t) { L.push("- " + t); });
      if (!arr(a.basis).length) L.push("- 无可核对的系统记录");
      L.push("");
      L.push("**验收条件**");
      arr(a.conditions).forEach(function (t, i) { L.push((i + 1) + ". " + t); });
      if (!arr(a.conditions).length) L.push("- 关联需求未填写验收标准");
      L.push("");
      L.push("- 阻塞验收缺陷：" + nz(a.blockerCount) + " 项　人工签认：" + (a.signOffPending ? "待签认" : "已签认"));
      if (txt(a.note)) L.push("- 验收补充：" + a.note);
      L.push("");
      L.push("**验收签认**（留白手签，系统不代替签字）");
      L.push("- 交付方（编制：" + (d.ownerName || "未记录") + "）　签字：____________　日期：____________");
      L.push("- 接收方（" + audience(d) + "）　签字：____________　日期：____________");
    }
    if (idx.support) {
      heading("support", "支持与联系");
      L.push("- 交付对象：" + audience(d));
      L.push("- 支持联系人：" + (txt(d.supportContact) || "未填写"));
      L.push("- 编制：" + (d.ownerName || "未记录"));
    }
    if (idx.internal) {
      heading("internal", "内部备注（不对外）");
      L.push(narrative(d, "internal") || "（未填写）");
    }
    if (idx.note) {
      heading("note", "补充说明");
      L.push(narrative(d, "note") || "");
    }
    heading("evidence", "证据与附件");
    visibleEvidence(d).forEach(function (x) { L.push("- " + x.name + "：" + evidenceMeta(x) + (x.missing ? "（缺失）" : "")); });
    if (arr(d.missing).length) {
      L.push("");
      L.push("**系统内确实没有记录的部分**");
      arr(d.missing).forEach(function (t) { L.push("- " + t); });
    }
    if (idx.caliber) {
      heading("caliber", "附录 · 统计口径");
      L.push("");
      L.push("| 指标 | 定义与分母 | 数据来源 |");
      L.push("| --- | --- | --- |");
      arr(d.calibers).forEach(function (x) { L.push("| " + x.name + " | " + x.definition + " | " + x.source + " |"); });
    }
    if (idx.revisions) {
      heading("revisions", "附录 · 修订记录");
      arr(d.revisions).forEach(function (x) {
        L.push("- " + x.docNo + "　" + timeText(x.createdAt) + "　" + (x.createdByName || "") + "　" + toneName(x.tone)
          + (x.shared ? "　已分享" : "") + "　校验值 " + String(x.contentHash || "").slice(0, 12));
      });
    }
    L.push("");
    L.push("---");
    L.push("本说明由沙漏根据系统记录自动生成，实际交付以发布记录为准；不替代部署执行、流水线验证或客户验收签认。");
    return L.join("\n");
  }

  /* 独立 HTML：调用方把 tokens.css + delivery.css 的文本传进来，保持样式单一来源 */
  function htmlDocument(d, css) {
    return "<!DOCTYPE html>\n<html lang=\"zh-CN\">\n<head>\n<meta charset=\"UTF-8\" />\n"
      + '<meta name="viewport" content="width=device-width, initial-scale=1" />\n'
      + "<title>交付报告 · " + esc(d.projectName || "") + " · " + esc(d.versionName || "") + "</title>\n"
      + "<style>\n" + (css || "") + "\n"
      + "body{margin:0;padding:24px;background:var(--bg-app);color:var(--text);font-family:var(--font-sans);}\n"
      + ".dl-export-wrap{max-width:900px;margin:0 auto;}\n"
      + "@media print{body{padding:0;}body>*:not(.dl-export-wrap){display:none!important;}}\n"
      + "</style>\n</head>\n<body>\n<div class=\"dl-export-wrap\">\n"
      + sheetMarkup(d, { readonly: true, clean: true })
      + "\n</div>\n</body>\n</html>\n";
  }

  function exportBaseName(d) {
    var raw = (d.projectName || "交付报告") + "-" + (d.versionName || "") + "-" + (d.docNo || dateText(d.generatedAt));
    return raw.replace(/[\\/:*?"<>|\s]+/g, "-").replace(/^-+|-+$/g, "");
  }

  /* 压到一页：只调生成控制，不改任何事实 */
  function leanPatch() {
    return {
      verbosity: 0, density: "compact", groupBy: "type", evidence: 0,
      showEffort: false, showRelease: false, showSupport: false, showCaliber: false, showRevisions: false
    };
  }

  var DD = {
    DEFAULTS: DEFAULTS,
    TONES: TONES,
    GROUPS: GROUPS,
    EVIDENCE_NAMES: EVIDENCE_NAMES,
    VERBOSITY_NAMES: VERBOSITY_NAMES,
    options: options,
    toneName: toneName,
    locked: locked,
    blocked: blocked,
    gates: gates,
    audience: audience,
    showEffort: showEffort,
    sectionList: sectionList,
    pendingFields: pendingFields,
    pendingSection: pendingSection,
    visibleEvidence: visibleEvidence,
    evidenceMeta: evidenceMeta,
    autoText: autoText,
    releaseNotesText: releaseNotesText,
    narrative: narrative,
    confirmed: confirmed,
    sheetHTML: sheetHTML,
    sheetClass: sheetClass,
    sheetMarkup: sheetMarkup,
    sourceInfo: sourceInfo,
    sourcesOverview: sourcesOverview,
    markdown: markdown,
    htmlDocument: htmlDocument,
    exportBaseName: exportBaseName,
    leanPatch: leanPatch,
    dateText: dateText,
    timeText: timeText,
    hours: hours,
    mark: HOURGLASS,
    esc: esc
  };

export { DD };