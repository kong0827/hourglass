/* 沙漏 · API 封装：统一处理返回结构、CSRF 头与登录态 */

  function readCookie(name) {
    var m = document.cookie.match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  }
  /* 裸 fetch（文件上传、导入等）绕过 request()，需自行取 CSRF 头 */
  function csrfCookie() {
    return readCookie("XSRF-TOKEN");
  }

  /* 运行时配置见 frontend/config.js；未加载时回退到同源 /hourglass */
  var CFG = window.__APP_CONFIG__ || {};
  function stripSlash(v) {
    return String(v == null ? "" : v).replace(/\/+$/, "");
  }
  var APP_BASE = stripSlash(CFG.appBase != null ? CFG.appBase : "/hourglass");
  var API_BASE = stripSlash(CFG.apiBase != null ? CFG.apiBase : APP_BASE);
  var LOGIN_URL = CFG.loginPath || (APP_BASE + "/login.html");

  function hasBase(url, base) {
    if (!base) return true;
    return url === base || url.indexOf(base + "/") === 0;
  }

  function resolveRoot(url) {
    if (!url || /^(?:[a-z]+:)?\/\//i.test(url)) return url;
    if (url.charAt(0) === "/" && !hasBase(url, API_BASE)) return API_BASE + url;
    return url;
  }

  /* 当前空间由 app.js 维护，所有请求自动携带 */
  function withWorkspace(url) {
    var ws = window.CURRENT_WORKSPACE;
    if (!ws) return url;
    return url + (url.indexOf("?") === -1 ? "?" : "&") + "workspace=" + encodeURIComponent(ws);
  }

  function buildQuery(params) {
    if (!params) return "";
    var parts = [];
    for (var k in params) {
      if (!Object.prototype.hasOwnProperty.call(params, k)) continue;
      var v = params[k];
      if (v === null || v === undefined || v === "") continue;
      if (Object.prototype.toString.call(v) === "[object Array]") {
        if (!v.length) continue;
        v = v.join(",");
      }
      parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
    }
    return parts.length ? ("?" + parts.join("&")) : "";
  }

  /* 每个标签页一个客户端 ID：服务端把它带回 SSE 载荷，发起者据此忽略自己的回声 */
  var CLIENT_ID = (function () {
    try {
      if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    } catch (e) { /* 非安全上下文 */ }
    return "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  })();
  window.DS_CLIENT_ID = CLIENT_ID;

  /* GET 的 ETag 缓存：304 时直接复用上次解析好的数据 */
  var etagCache = {};
  var etagOrder = [];
  var ETAG_MAX = 80;

  function request(method, url, body, isForm, skipWorkspace, externalSignal) {
    url = resolveRoot(url);
    if (!skipWorkspace) url = withWorkspace(url);
    var opts = { method: method, credentials: "same-origin", headers: {} };
    if (method === "GET" && etagCache[url]) {
      opts.headers["If-None-Match"] = etagCache[url].etag;
    }
    if (method !== "GET") {
      opts.headers["X-XSRF-TOKEN"] = readCookie("XSRF-TOKEN");
      opts.headers["X-Client-Id"] = CLIENT_ID;
    }
    if (body !== undefined && body !== null) {
      if (isForm) {
        opts.headers["Content-Type"] = "application/x-www-form-urlencoded;charset=UTF-8";
        opts.body = body;
      } else {
        opts.headers["Content-Type"] = "application/json;charset=UTF-8";
        opts.body = JSON.stringify(body);
      }
    }
    /* 默认 20s 超时；AI / 导入导出 / 归因建议给 180s，避免慢模型或大备份被误杀 */
    var path = url.split("?")[0];
    var timeout = /\/api\/(ai|import|export)(\/|$)|\/api\/governance\/suggest$/.test(path) ? 180000 : 20000;
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = null;
    var timedOut = false;
    if (ctrl) {
      /* 外部可取消的请求（AI 生成）与内部超时共用同一个 controller：
         用户取消时 timedOut 仍为 false，调用方据此区分“取消”和“超时” */
      if (externalSignal) {
        if (externalSignal.aborted) {
          try { ctrl.abort(); } catch (e) { /* noop */ }
        } else {
          externalSignal.addEventListener("abort", function () {
            try { ctrl.abort(); } catch (e) { /* noop */ }
          }, { once: true });
        }
      }
      opts.signal = ctrl.signal;
      timer = setTimeout(function () {
        timedOut = true;
        try { ctrl.abort(); } catch (e) { /* noop */ }
      }, timeout);
    }
    return fetch(url, opts).catch(function (err) {
      if (timer) { clearTimeout(timer); timer = null; }
      if (err && err.name === "AbortError") {
        var e = new Error(timedOut ? "请求超时，请稍后重试" : "已取消");
        e.silent = true;
        e.aborted = !timedOut;
        throw e;
      }
      /* fetch 只在断网 / DNS / 连接被拒时抛 TypeError，统一转成可读中文，别把英文原文丢到界面 */
      if (err && err.name === "TypeError") {
        var netErr = new Error("网络异常，请检查网络连接后重试");
        netErr.network = true;
        throw netErr;
      }
      throw err;
    }).then(function (res) {
      if (timer) { clearTimeout(timer); timer = null; }
      if (res.status === 401 && window.location.pathname.indexOf("login") === -1) {
        var next = window.location.pathname + window.location.search + window.location.hash;
        window.location.href = LOGIN_URL + (LOGIN_URL.indexOf("?") === -1 ? "?" : "&")
          + "next=" + encodeURIComponent(next);
        throw new Error("未登录或登录已过期");
      }
      if (res.status === 304 && etagCache[url]) {
        return etagCache[url].data;
      }
      var etag = res.headers.get("ETag");
      return res.text().then(function (text) {
        var json = null;
        try { json = text ? JSON.parse(text) : null; } catch (e) { /* 非 JSON */ }
        if (json === null) {
          throw new Error("请求失败（HTTP " + res.status + "）");
        }
        if (json.code === 0) {
          if (etag && method === "GET") {
            if (!etagCache[url]) etagOrder.push(url);
            etagCache[url] = { etag: etag, data: json.data };
            while (etagOrder.length > ETAG_MAX) {
              var old = etagOrder.shift();
              delete etagCache[old];
            }
          }
          return json.data;
        }
        var err = new Error(json.message || "请求失败");
        err.code = json.code;
        throw err;
      });
    });
  }

  /*
   * 跨空间接口（通知中心 / 我的任务）：显式跳过自动附加的 workspace 参数。
   * 这类接口的语义是"我的全部"，若被当前空间过滤，别的空间的未读就会永远看不到。
   * withWorkspace 在 request() 内是同步读取 CURRENT_WORKSPACE 的，
   * 因此这里同步置空、同步恢复是安全的。
   */
  function withoutWorkspace(fn) {
    var saved = window.CURRENT_WORKSPACE;
    window.CURRENT_WORKSPACE = null;
    try {
      return fn();
    } finally {
      window.CURRENT_WORKSPACE = saved;
    }
  }

  /* 显式指定空间：跨空间行内操作（我的任务）不能依赖当前空间 */
  function withWs(url, wsId) {
    if (!wsId) return url;
    return url + (url.indexOf("?") === -1 ? "?" : "&") + "workspace=" + encodeURIComponent(wsId);
  }

  const API = {
    /** 前端静态资源根路径：直链、分享链接与 Service Worker 注册必须走这里 */
    appBase: APP_BASE,
    /** 后端 API 根路径：所有 /api 请求自动加上它 */
    base: API_BASE,
    loginUrl: LOGIN_URL,
    url: resolveRoot,
    get: function (path, params) {
      return request("GET", path + buildQuery(params));
    },
    getAllPages: function (path, params, opts) {
      /* opts.parallel：总数已知时剩余页并发取（每次 4 页一批）。
         目录树这类"必须拿全量"的列表不用串行等 N 个往返 */
      var parallel = !!(opts && opts.parallel);
      var items = [];
      function next() {
        var query = Object.assign({}, params, { offset: items.length, limit: 100 });
        return API.get(path, query).then(function (page) {
          var rows = (page && page.items) || [];
          items = items.concat(rows);
          if (!rows.length || !page.hasMore) return items;
          var total = page.total;
          if (!parallel || typeof total !== "number" || total <= items.length) return next();
          var offsets = [];
          for (var off = items.length; off < total; off += 100) offsets.push(off);
          var rest = [];
          function batch(){
            if (!offsets.length) return Promise.resolve();
            var take = offsets.splice(0, 4);
            return Promise.all(take.map(function (o) {
              return API.get(path, Object.assign({}, params, { offset: o, limit: 100 }));
            })).then(function (list) {
              list.forEach(function (p) { rest = rest.concat((p && p.items) || []); });
              return batch();
            });
          }
          return batch().then(function () { return items.concat(rest); });
        });
      }
      return next();
    },
    /* 组合型接口（{tokens,total,hasMore} / {bindings,bindingsTotal,bindingsHasMore} 等）逐页拉全 */
    getAllPagesOf: function (path, params, key) {
      var keyName = key || "items";
      var items = [];
      function next() {
        var query = Object.assign({}, params, { offset: items.length, limit: 100 });
        return API.get(path, query).then(function (page) {
          var rows = (page && page[keyName]) || [];
          items = items.concat(rows);
          var hasMore = page ? (page.hasMore !== undefined ? page.hasMore : page[keyName + "HasMore"]) : false;
          if (!rows.length || !hasMore) return items;
          return next();
        });
      }
      return next();
    },
    /* 多数组同步分页的组合接口（如版本相关人员 {manual,owners,testers,*HasMore}）逐页拉全并合并 */
    getAllPagedGroups: function (path, params, keys) {
      var out = {};
      keys.forEach(function (k) { out[k] = []; });
      var offset = 0;
      var limit = 100;
      function next() {
        return API.get(path, Object.assign({}, params, { offset: offset, limit: limit })).then(function (page) {
          page = page || {};
          var more = false;
          keys.forEach(function (k) {
            out[k] = out[k].concat(page[k] || []);
            if (page[k + "HasMore"]) more = true;
            if (page[k + "Total"] !== undefined && page[k + "Total"] !== null) out[k + "Total"] = page[k + "Total"];
          });
          ["totalCount", "canManage"].forEach(function (k) {
            if (page[k] !== undefined && page[k] !== null) out[k] = page[k];
          });
          offset = (typeof page.offset === "number" ? page.offset : offset)
            + (typeof page.limit === "number" && page.limit > 0 ? page.limit : limit);
          if (!more) return out;
          return next();
        });
      }
      return next();
    },
    getGlobal: function (path, params) {
      return withoutWorkspace(function () { return request("GET", path + buildQuery(params)); });
    },
    getWs: function (wsId, path, params) {
      return request("GET", withWs(path + buildQuery(params), wsId), null, false, true);
    },
    postGlobal: function (path, body) {
      return withoutWorkspace(function () { return request("POST", path, body); });
    },
    /* 这些方法接受空间 ID，用于「我的任务」等跨空间场景 */
    postWs: function (wsId, path, body) {
      return request("POST", withWs(path, wsId), body, false, true);
    },
    putWs: function (wsId, path, body) {
      return request("PUT", withWs(path, wsId), body, false, true);
    },
    delWs: function (wsId, path) {
      return request("DELETE", withWs(path, wsId), null, false, true);
    },
    post: function (path, body) {
      return request("POST", path, body);
    },
    /* AI 长请求可取消：signal 由调用方传入，超时仍由 request() 统一兜底 */
    postWithSignal: function (path, body, signal) {
      return request("POST", path, body, false, false, signal);
    },
    put: function (path, body) {
      return request("PUT", path, body);
    },
    patch: function (path, body) {
      return request("PATCH", path, body);
    },
    del: function (path, params) {
      return request("DELETE", path + buildQuery(params));
    },
    postForm: function (path, urlencoded) {
      return request("POST", path, urlencoded, true);
    },
    /* 下载类接口（CSV 等）直接走 fetch，避免 JSON 解析；自动带当前空间与登录态 */
    download: function (path, params, fallbackName) {
      var url = resolveRoot(path + buildQuery(params));
      if (window.CURRENT_WORKSPACE) {
        url += (url.indexOf("?") === -1 ? "?" : "&") + "workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE);
      }
      return fetch(url, { credentials: "same-origin" }).then(function (res) {
        if (!res.ok) throw new Error("导出失败（HTTP " + res.status + "）");
        var cd = res.headers.get("Content-Disposition") || "";
        var hit = /filename="?([^";]+)"?/.exec(cd);
        return res.blob().then(function (blob) {
          var a = document.createElement("a");
          var obj = URL.createObjectURL(blob);
          a.href = obj;
          a.download = fallbackName || (hit && hit[1]) || "export.csv";
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(obj); }, 5000);
          return true;
        });
      });
    }
};

export { API, csrfCookie };
