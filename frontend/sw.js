/* 沙漏 Service Worker：API 永不缓存，静态资源缓存优先 + 后台更新，离线兜底
   离线策略 = 只读：壳与静态资源可离线打开，任何 /api/ 请求都不缓存、断网即失败（前端显示「离线（只读）」）。
   SHELL 用相对路径，资源挂在任意上下文路径下都能正常工作。
   静态资源走 stale-while-revalidate：命中缓存立即返回，同时后台回源更新；
   页面导航（index.html）仍网络优先，发布换版后第一次导航就能拿到新外壳。
   发布换版的三道防线（用户不需要清缓存）：
   1) 发布时 tools/stamp-sw.js 按 SHELL 内容哈希改写 CACHE_NAME，前端一改 sw.js 就变；
   2) 页面每次打开主动 registration.update()，不等浏览器最多约 24 小时的自动检查；
   3) 安装与后台回源一律 cache:"no-cache"，不吃 HTTP 缓存里的旧副本。
   慢链路适配：安装阶段限制并发，给首屏自己的请求留连接；运行期静态资源
   在新鲜期内直接命中、不逐文件回源（换版仍由 CACHE_NAME 统一兜底）。 */
var CACHE_NAME = "hourglass-shell-v340";
/* 安装预缓存并发数：慢链路上与首屏抢连接，最多占一半（浏览器每域 6 条） */
var PRECACHE_PARALLEL = 3;
/* 运行期命中缓存的新鲜期：期间不再回源校验，避免每次加载把上百个文件重新请求一遍 */
var FRESH_MS = 10 * 60 * 1000;
/* 只预缓存首屏必需：页面 + 样式 + 静态 import 闭包 + 默认视图。
   低频视图模块不进 SHELL，首次打开时由 fetch 的运行时缓存落盘；
   离线只能打开「已访问过」的视图，这是 10.5MB → 约 3MB 的取舍。 */
var SHELL = [
  "./",
  "index.html",
  "login.html",
  "join.html",
  "share.html",
  "manifest.webmanifest",
  "icons/favicon-32.png",
  "favicon.ico",
  "icons/icon-1024.png",
  "images/login-background.webp",
  "css/ai-tour.css",
  "css/assistant.css",
  "css/auth.css",
  "css/base.css",
  "css/catchup.css",
  "css/chain-health.css",
  "css/components.css",
  "css/delivery.css",
  "css/gantt.css",
  "css/investment.css",
  "css/layout.css",
  "css/manager.css",
  "css/mobile.css",
  "css/my-work.css",
  "css/ornament.css",
  "css/plan-wizard.css",
  "css/release-feed.css",
  "css/reminders.css",
  "css/sand-say.css",
  "css/set-versions.css",
  "css/share.css",
  "css/smart-table.css",
  "css/stage-hours.css",
  "css/tokens.css",
  "css/tour.css",
  "css/version-guide.css",
  "css/version.css",
  "css/views-analysis-branches.css",
  "css/views-drawer-blocks.css",
  "css/views-phase-demands.css",
  "css/views-projects-settings.css",
  "css/views-req-docs.css",
  "css/views-review.css",
  "css/views-testcases.css",
  "css/views-workitems.css",
  "css/workcolumn.css",
  "config.js",
  "js/core/ai-actions.js",
  "js/core/ai-doc-compose.js",
  "js/core/ai-progress.js",
  "js/core/api.js",
  "js/core/app-limits.js",
  "js/core/app.js",
  "js/core/att-preview.js",
  "js/core/attach-kit.js",
  "js/core/code-view.js",
  "js/core/combo.js",
  "js/core/comment-ai.js",
  "js/core/date-picker.js",
  "js/core/deep-link.js",
  "js/core/delete-task-dialog.js",
  "js/core/demand-link-hint.js",
  "js/core/desc-image.js",
  "js/core/desktop-entry.js",
  "js/core/doc-editor.js",
  "js/core/doc-table-ops.js",
  "js/core/dom.js",
  "js/core/emoji-kit.js",
  "js/core/env-dict.js",
  "js/core/filters-ui.js",
  "js/core/filters.js",
  "js/core/fullscreen.js",
  "js/core/gestures.js",
  "js/core/governance.js",
  "js/core/group-dims.js",
  "js/core/html-import.js",
  "js/core/icons.js",
  "js/core/img-fit.js",
  "js/core/layout.js",
  "js/core/list-density.js",
  "js/core/list-preferences.js",
  "js/core/member-nav.js",
  "js/core/mention-picker.js",
  "js/core/mobile-rules.js",
  "js/core/nav-telemetry.js",
  "js/core/nl-edit.js",
  "js/core/no-autofill.js",
  "js/core/notifications.js",
  "js/core/option-dict.js",
  "js/core/priorities.js",
  "js/core/project-scope-selector.js",
  "js/core/realtime.js",
  "js/core/recent-visits.js",
  "js/core/reminders.js",
  "js/core/router.js",
  "js/core/scope-chip-bar.js",
  "js/core/search-palette.js",
  "js/core/select-picker.js",
  "js/core/sheet-editor.js",
  "js/core/sheet-mention.js",
  "js/core/shell.js",
  "js/core/shortcuts.js",
  "js/core/state.js",
  "js/core/sun-editor.js",
  "js/core/task-actions.js",
  "js/core/task-drawer.js",
  "js/core/templates/index.js",
  "js/core/templates/overlays.js",
  "js/core/templates/task-drawer.js",
  "js/core/theme.js",
  "js/core/transitions.js",
  "js/core/ui.js",
  "js/core/univer-doc-io.js",
  "js/core/univer-ui-patch.js",
  "js/core/utils.js",
  "js/core/view-loader.js",
  "js/core/view-params.js",
  "js/lib/caliber-help.js",
  "js/lib/company.js",
  "js/lib/delivery-doc.js",
  "js/lib/dem-log-prefs.js",
  "js/lib/download.js",
  "js/lib/format.js",
  "js/lib/gantt-shared.js",
  "js/lib/member-labels.js",
  "js/lib/people-picker.js",
  "js/lib/people-prefs.js",
  "js/lib/pinyin.js",
  "js/lib/plan-doc.js",
  "js/lib/version-name.js",
  "js/main.js",
  "js/share.js",
  "js/views/board.js",
  "js/views/calendar.js",
  "js/views/list.js",
  "js/views/manager-shared.js",
  "js/views/mine.js"
];

/* 逐项写入并限制并发，单个文件 404/超时不能让整次安装失败：addAll 一旦 reject，
   新 SW 永远装不上，用户会被钉在旧版本上直到下一次发布修好 */
function precacheAll(cache, urls, parallel) {
  var next = 0;
  function worker() {
    if (next >= urls.length) return Promise.resolve();
    var url = urls[next++];
    return fetch(url, { cache: "no-cache", credentials: "same-origin" }).then(function (response) {
      if (!response || response.status !== 200 || response.type !== "basic") {
        throw new Error("unexpected response: " + url);
      }
      return cache.put(url, response);
    }).catch(function () {}).then(worker);
  }
  var pool = [];
  var width = Math.max(1, Math.min(parallel, urls.length));
  for (var i = 0; i < width; i++) pool.push(worker());
  return Promise.all(pool);
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return precacheAll(cache, SHELL, PRECACHE_PARALLEL);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== CACHE_NAME) return caches.delete(key);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;

  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  /* 接口路径按当前作用域推导（/hourglass/ + api/），不写死部署前缀 */
  var scopePath = new URL(self.registration.scope).pathname;
  if (url.pathname.indexOf(scopePath + "api/") === 0) return;

  /* 下载目录（桌面工具 exe 等）不落缓存：重新发包后要能立刻下到新版本 */
  if (url.pathname.indexOf(scopePath + "download/") === 0) return;

  /* 带查询串的请求多半是导出/下载，不落缓存 */
  var cacheable = !url.search;

  /* 回源时绕开 HTTP 缓存里的旧副本。nginx 没配 Cache-Control 时浏览器会按
     Last-Modified 推算新鲜期直接返回旧文件，后台"更新"就会把旧字节写回 SW 缓存。
     导航请求（mode=navigate）不可用 Request 克隆，退回浏览器默认策略。 */
  function freshFetch(request) {
    try {
      return fetch(new Request(request, { cache: "no-cache" }));
    } catch (e) {
      return fetch(request);
    }
  }

  function putIfOk(response) {
    if (cacheable && response && response.status === 200 && response.type === "basic") {
      var copy = response.clone();
      caches.open(CACHE_NAME).then(function (cache) {
        cache.put(request, copy).catch(function () {});
      });
    }
    return response;
  }

  /* 用响应自带的 Date（即拉取时刻）判断新鲜期，不改写缓存内容：
     SW 拿到的 body 已解码，重建 Response 时保留 content-encoding 会在 gzip 下解码失败。
     没有 Date 的缓存视为过期，回源一次即可。 */
  function freshEnough(hit) {
    var at = Date.parse(hit.headers.get("date") || "");
    return !!at && Date.now() - at < FRESH_MS;
  }

  function offline(request) {
    return caches.match(request).then(function (hit) {
      if (hit) return hit;
      if (request.mode === "navigate") {
        return caches.match(new URL("index.html", self.registration.scope).href);
      }
      return new Response("", { status: 503, statusText: "offline" });
    });
  }

  /* 运行时配置部署后允许手改（不改构建）：走网络优先，避免被旧缓存钉住 */
  if (url.pathname === scopePath + "config.js") {
    event.respondWith(freshFetch(request).then(putIfOk).catch(function () { return offline(request); }));
    return;
  }

  /* 页面导航保持网络优先：部署新版本后不会一直用旧 index.html */
  if (request.mode === "navigate") {
    event.respondWith(freshFetch(request).then(putIfOk).catch(function () { return offline(request); }));
    return;
  }

  /* 其余静态资源：缓存优先立即返回；命中但已过新鲜期才后台回源更新。
     新鲜期内不再逐文件回源，避免每次页面加载都产生上百个校验请求和接口抢连接。 */
  var matched = caches.match(request);
  var refresh = matched.then(function (hit) {
    if (hit && freshEnough(hit)) return null;
    return freshFetch(request).then(putIfOk).catch(function () { return null; });
  });
  event.waitUntil(refresh);
  event.respondWith(Promise.all([matched, refresh]).then(function (result) {
    var hit = result[0];
    if (hit) return hit;
    return result[1] || offline(request);
  }));
});
