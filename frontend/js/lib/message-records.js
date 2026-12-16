/* 设置 → 消息记录：企业微信应用消息与事件邮件合并分页查看 */
import { API } from "../core/api.js";
import { $ } from "../core/dom.js";
import { esc, toast } from "../core/ui.js";

var mrState = { channel: "", offset: 0, limit: 20, seq: 0 };

function cutText(value, max) {
  var s = String(value == null ? "" : value);
  return s.length > max ? s.slice(0, max) + "…" : s;
}

function statusInfo(m) {
  if (m.channel === "email") {
    if (m.status === "sent") return { tone: "full", label: "已送达" };
    if (m.status === "failed") return { tone: "over", label: "失败" };
    if (m.status === "unknown") return { tone: "today", label: "疑似已发出" };
    if (m.status === "sending") return { tone: "today", label: "发送中" };
    return { tone: "", label: "排队中" };
  }
  if (m.status === "success") return { tone: "full", label: "已送达" };
  if (m.status === "partial") return { tone: "today", label: "部分失败" };
  if (m.status === "failed") return { tone: "over", label: "失败" };
  return { tone: "", label: "排队中" };
}

function emptyText() {
  if (mrState.channel === "wecom") return "还没有企业微信发送记录。绑定成员收到指派、测试计划指派或发布准备提醒后会出现在这里。";
  if (mrState.channel === "email") return "还没有邮件发送记录。开启 SMTP 并触发事件通知或定时报告后会出现在这里。";
  return "还没有发送记录。企业微信应用消息与事件邮件会出现在这里。";
}

function rowHtml(m) {
  var isWecom = m.channel === "wecom";
  var time = esc(String(m.createdAt || "").replace("T", " ").slice(0, 16));
  var channel = '<span class="meta">' + (isWecom ? "企业微信" : "邮件") + "</span>";
  if (isWecom && m.corpId) channel += '<br><code class="tiny">' + esc(m.corpId) + "</code>";
  var si = statusInfo(m);
  var err = m.errorMessage
    ? '<div class="tiny" title="' + esc(m.errorMessage) + '">' + esc(cutText(m.errorMessage, 80)) + "</div>"
    : "";
  var recipient = isWecom
    ? '<code>' + esc(m.recipient || "—") + "</code>"
    : esc(m.recipient || "—");
  var act = isWecom
    ? '<button class="btn link" type="button" data-mr-retry="' + esc(m.id) + '">重发</button>'
    : '<span class="tiny">—</span>';
  return "<tr><td>" + time + "</td><td>" + channel + "</td><td>" + esc(m.title || "—") + "</td>"
    + "<td>" + recipient + "</td>"
    + '<td><span class="meta ' + si.tone + '">' + esc(si.label) + "</span>" + err + "</td>"
    + "<td>" + (m.attempts == null ? 0 : m.attempts) + "</td>"
    + '<td class="row-actions">' + act + "</td></tr>";
}

function pagerHtml(total) {
  var pages = Math.max(1, Math.ceil(total / mrState.limit));
  var page = Math.floor(mrState.offset / mrState.limit) + 1;
  return '<div class="gov-pager"><span>共 ' + total + " 条 · 第 " + page + " / " + pages + " 页</span>"
    + '<div class="gov-pager-acts">'
    + '<button class="btn xs" type="button" data-mr-page="prev"' + (page <= 1 ? " disabled" : "") + ">上一页</button>"
    + '<button class="btn xs" type="button" data-mr-page="next"' + (page >= pages ? " disabled" : "") + ">下一页</button>"
    + "</div></div>";
}

function wire() {
  var panel = $("set-records");
  if (!panel || panel.__mrWired) return;
  panel.__mrWired = true;
  panel.addEventListener("click", function (e) {
    var chBtn = e.target.closest("[data-mr-channel]");
    if (chBtn) {
      var ch = chBtn.getAttribute("data-mr-channel") || "";
      if (ch === mrState.channel) return;
      mrState.channel = ch;
      mrState.offset = 0;
      panel.querySelectorAll("[data-mr-channel]").forEach(function (b) {
        b.setAttribute("aria-pressed", (b.getAttribute("data-mr-channel") || "") === ch ? "true" : "false");
      });
      load();
      return;
    }
    var pageBtn = e.target.closest("[data-mr-page]");
    if (pageBtn) {
      if (pageBtn.disabled) return;
      var dir = pageBtn.getAttribute("data-mr-page");
      if (dir === "prev" && mrState.offset >= mrState.limit) mrState.offset -= mrState.limit;
      else if (dir === "next") mrState.offset += mrState.limit;
      else return;
      load();
      return;
    }
    var retryBtn = e.target.closest("[data-mr-retry]");
    if (retryBtn) {
      if (retryBtn.disabled) return;
      retryBtn.disabled = true;
      API.post("/api/wecom/workspace/messages/" + encodeURIComponent(retryBtn.getAttribute("data-mr-retry")) + "/retry", {})
        .then(function () { toast("已重新排队", "fs"); load(); })
        .catch(function (ex) { retryBtn.disabled = false; toast(ex.message || "重发失败", "warn"); });
    }
  });
}

function load() {
  var box = $("mrBody");
  var countEl = $("mrCount");
  if (!box) return;
  wire();
  var seq = ++mrState.seq;
  box.innerHTML = '<p class="tiny">加载中…</p>';
  if (countEl) countEl.textContent = "";
  API.get("/api/message-records", { channel: mrState.channel, offset: mrState.offset, limit: mrState.limit })
    .then(function (page) {
      if (seq !== mrState.seq) return;
      var rows = (page && page.items) || [];
      var total = page && typeof page.total === "number" ? page.total : rows.length;
      if (!rows.length && total > 0 && mrState.offset > 0) {
        mrState.offset = 0;
        load();
        return;
      }
      if (countEl) countEl.textContent = total ? "共 " + total + " 条" : "";
      if (!rows.length) {
        box.innerHTML = '<p class="set-hint">' + esc(emptyText()) + "</p>";
        return;
      }
      box.innerHTML = '<div class="tbl-wrap"><table class="manager-tbl"><thead><tr>'
        + "<th>时间</th><th>渠道</th><th>标题</th><th>接收人</th><th>状态</th><th>次数</th><th></th></tr></thead><tbody>"
        + rows.map(rowHtml).join("") + "</tbody></table></div>" + pagerHtml(total);
    }).catch(function (ex) {
      if (seq !== mrState.seq) return;
      box.innerHTML = '<p class="set-hint">' + esc(ex.message || "加载失败") + "</p>";
    });
}

export function renderMessageRecords() {
  load();
}
