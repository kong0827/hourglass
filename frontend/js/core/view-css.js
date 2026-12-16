/* core/view-css · 首屏外视图样式按需加载
   首屏只同步加载壳层 / 我的工作 / 抽屉 / 助手等公共样式；
   低频视图样式在进入视图（或直接加载该视图模块）时再插入 <head>，
   并按 CSS_ORDER 的原始顺序插到对应位置，避免打乱层叠关系与移动端覆盖顺序。 */

export const CSS_ORDER = [
  "css/tokens.css",
  "css/base.css",
  "css/layout.css",
  "css/components.css",
  "css/views-workitems.css",
  "css/views-projects-settings.css",
  "css/views-drawer-blocks.css",
  "css/views-req-docs.css",
  "css/views-analysis-branches.css",
  "css/views-phase-demands.css",
  "css/views-testcases.css",
  "css/stage-hours.css",
  "css/workcolumn.css",
  "css/version.css",
  "css/set-versions.css",
  "css/release-feed.css",
  "css/version-guide.css",
  "css/tour.css",
  "css/ai-tour.css",
  "css/plan-wizard.css",
  "css/gantt.css",
  "css/manager.css",
  "css/investment.css",
  "css/smart-table.css",
  "css/auth.css",
  "css/my-work.css",
  "css/responsive-base.css",
  "css/mobile.css",
  "css/assistant.css",
  "css/ai-trust.css",
  "css/ai-stage1.css",
  "css/ai-stage2.css",
  "css/ornament.css",
  "css/sand-say.css",
  "css/delivery.css",
  "css/views-review.css",
  "css/catchup.css",
  "css/reminders.css",
  "css/chain-health.css"
];

/* 视图 → 首屏未加载的样式表（按需加载） */
const VIEW_CSS = {
  requirements: ["css/views-req-docs.css"],
  dochistory: ["css/views-req-docs.css"],
  testcases: ["css/views-testcases.css"],
  /* 需求池列表用到 manager-panel/manager-tbl 以及 #demandBody 的勾选列/标题列规则 */
  demands: ["css/views-projects-settings.css", "css/views-phase-demands.css", "css/stage-hours.css", "css/manager.css"],
  phase: ["css/views-phase-demands.css", "css/stage-hours.css"],
  version: ["css/version.css", "css/views-phase-demands.css", "css/delivery.css", "css/stage-hours.css"],
  "set-versions": ["css/set-versions.css", "css/version.css", "css/delivery.css", "css/views-phase-demands.css"],
  "release-feed": ["css/release-feed.css", "css/views-phase-demands.css", "css/delivery.css"],
  "version-guide": ["css/version-guide.css"],
  record: ["css/version.css", "css/views-phase-demands.css", "css/delivery.css"],
  release: ["css/views-phase-demands.css", "css/delivery.css", "css/version.css"],
  "plan-wizard": ["css/plan-wizard.css", "css/views-phase-demands.css"],
  delivery: ["css/delivery.css", "css/views-phase-demands.css", "css/version.css"],
  projects: ["css/views-projects-settings.css"],
  branches: ["css/manager.css"],
  settings: ["css/views-projects-settings.css"],
  profile: ["css/views-projects-settings.css"],
  trash: ["css/views-projects-settings.css"],
  review: ["css/views-projects-settings.css", "css/views-review.css"],
  portfolio: ["css/manager.css"],
  project: ["css/manager.css", "css/stage-hours.css"],
  workload: ["css/manager.css"],
  risks: ["css/manager.css"],
  riskregister: ["css/manager.css"],
  report: ["css/manager.css"],
  investment: ["css/manager.css", "css/investment.css"],
  analysis: ["css/manager.css"]
};

const loaded = Object.create(null);

function findLink(href) {
  return document.querySelector('link[rel="stylesheet"][href="' + href + '"]');
}

function insertOrdered(link, href) {
  const idx = CSS_ORDER.indexOf(href);
  if (idx >= 0) {
    for (let i = idx + 1; i < CSS_ORDER.length; i++) {
      const next = findLink(CSS_ORDER[i]);
      if (next && next !== link) {
        document.head.insertBefore(link, next);
        return;
      }
    }
  }
  document.head.appendChild(link);
}

function ensureOne(href) {
  if (loaded[href]) return loaded[href];
  if (typeof document === "undefined" || (typeof window !== "undefined" && window.__HG_MODULES__)) {
    loaded[href] = Promise.resolve();
    return loaded[href];
  }
  loaded[href] = new Promise(function (resolve) {
    if (findLink(href)) { resolve(); return; }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.setAttribute("data-view-css", "1");
    let done = false;
    function finish() { if (!done) { done = true; resolve(); } }
    link.addEventListener("load", finish);
    link.addEventListener("error", finish);
    insertOrdered(link, href);
    /* 极端情况（离线缓存命中未触发 load）兜底，不让路由一直等 */
    setTimeout(finish, 4000);
  });
  return loaded[href];
}

export function ensureViewCss(name) {
  const list = VIEW_CSS[name];
  if (!list || !list.length) return Promise.resolve();
  return Promise.all(list.map(ensureOne)).then(function () {});
}

export function ensureMobileCss() {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (window.__HG_MODULES__) return;
  if ((window.innerWidth || 0) > 1023) return;
  if (findLink("css/mobile.css")) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "css/mobile.css";
  link.id = "cssMobile";
  insertOrdered(link, "css/mobile.css");
}

if (typeof window !== "undefined") {
  window.addEventListener("resize", ensureMobileCss);
  ensureMobileCss();
}
