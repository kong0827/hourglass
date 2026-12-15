import { icon } from "./icons.js";
/* ==========================================================================
   ui.js · 通用交互组件（ui-redesign-spec §4.8–4.13）
   Toast / Modal / Confirm / Popover / Tooltip / 焦点陷阱 / 单例浮层管理
   ========================================================================== */

  function esc2(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  /* ==================== Toast（§4.9） ==================== */
  var DURATION = { "": 3000, fs: 3000, warn: 4000, bad: 6000 };
  var TICON = { "": "infoCircle", fs: "checkCircle", warn: "alert", bad: "alertCircle" };

  function buildToast(msg, kind, actionLabel, onAction, timeout) {
    var wrap = document.getElementById("toastWrap");
    if (!wrap) return null;
    var el = document.createElement("div");
    el.className = "toast" + (kind ? " " + kind : "");

    var ic = document.createElement("span");
    ic.className = "tic";
    ic.innerHTML = icon(TICON[kind] || TICON[""], 16);
    el.appendChild(ic);

    var txt = document.createElement("span");
    txt.className = "tmsg";
    txt.textContent = msg;
    el.appendChild(txt);

    var timer = null;
    function close() {
      if (timer) { clearTimeout(timer); timer = null; }
      el.classList.add("out");
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 240);
    }

    if (actionLabel) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tact";
      btn.textContent = actionLabel;
      btn.addEventListener("click", function () { close(); if (onAction) onAction(); });
      el.appendChild(btn);
    }

    var x = document.createElement("button");
    x.type = "button";
    x.className = "tclose";
    x.setAttribute("aria-label", "关闭提示");
    x.innerHTML = icon("close", 12);
    x.addEventListener("click", close);
    el.appendChild(x);

    var bar = document.createElement("span");
    bar.className = "tbar";
    el.appendChild(bar);

    wrap.appendChild(el);
    /* 同一文案不叠第二张；可撤销提示不按文案合并——每条撤销对应不同对象，合并会丢撤销入口 */
    Array.prototype.slice.call(wrap.children).forEach(function(node){
      if(node === el) return;
      if(node.querySelector(".tact")) return;
      var m = node.querySelector(".tmsg");
      if(m && m.textContent === msg) wrap.removeChild(node);
    });
    /* 普通提示最多 2 张，撤销提示单独保留最多 2 张且不被普通提示挤掉；
       两种并存时总量放宽到 3 张，超过先淘汰最早的普通提示 */
    var plain = [], act = [];
    Array.prototype.slice.call(wrap.children).forEach(function(node){
      (node.querySelector(".tact") ? act : plain).push(node);
    });
    while(plain.length > 2) wrap.removeChild(plain.shift());
    while(act.length > 2) wrap.removeChild(act.shift());
    while(plain.length + act.length > 3){
      wrap.removeChild((plain.length ? plain : act).shift());
    }

    var ms = timeout || DURATION[kind] || 3000;
    bar.style.transition = "width " + ms + "ms linear";
    bar.style.width = "100%";
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { bar.style.width = "0%"; });
    });
    timer = setTimeout(close, ms);
    return close;
  }

  function toast(msg, kind) { return buildToast(msg, kind, null, null, 0); }
  /* 撤销窗口统一 8 秒（O-17：单删与批量撤销此前 6s/8s 不一致） */
  function toastAction(msg, label, fn, kind, timeout) {
    return buildToast(msg, kind, label, fn, timeout || 8000);
  }

  /* ==================== 弹窗基础设施（§4.8） ==================== */
  /* 每层记录打开前的焦点：嵌套弹层逐层关闭时，焦点回到下一层自己的触发点 */
  var lastFocus = null;

  /* 不再维护 ID 白名单：页面里所有 .modal-layer 都是弹窗（含运行时新建的提示框） */
  function modalEls() {
    return Array.prototype.slice.call(document.querySelectorAll(".modal-layer"));
  }
  function anyModalOpen() {
    var open = modalEls().some(function (m) { return m.classList.contains("open"); });
    if (open) return true;
    var d = document.getElementById("taskDrawer");
    return !!(d && d.classList.contains("on"));
  }
  function anyDialogOpen() { return modalEls().some(function (m) { return m.classList.contains("open"); }); }

  function focusables(root) {
    return Array.prototype.slice.call(
      root.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')
    ).filter(function (el) { return el.offsetParent !== null || el === document.activeElement; });
  }

  /* 弹窗统一 z-index 200，同层时按 DOM 顺序叠放；运行时 append 的弹窗排在 #dlgConfirm
     之后，会把确认框压在下面（表现为"点了没反应"）。这里让每个新弹窗压在当前最上层之上。 */
  function topModalZ() {
    var z = 200;
    modalEls().forEach(function (m) {
      if (!m.classList.contains("open")) return;
      var v = parseInt(m.style.zIndex, 10);
      if (v > z) z = v;
    });
    return z;
  }
  /* 抽屉可作为弹层的子层（如需求详情里新建工作项）：此时它被抬到弹层之上，
     后续弹窗（确认框、提示框）要再压回抽屉之上，不能只看弹窗的层级 */
  function topOverlayZ() {
    var z = topModalZ();
    var drawers = document.querySelectorAll(".drawer-layer.on");
    for (var i = 0; i < drawers.length; i++) {
      var v = parseInt(drawers[i].style.zIndex, 10);
      if (v > z) z = v;
    }
    return z;
  }

  /* 默认焦点只给屏幕上真实可见的控件：hidden/折叠区里的 select 也能被 focus，
     会把长弹窗直接滚到底部（需求详情打开即错位就是这个原因） */
  function firstVisibleField(m, focusSel) {
    if (focusSel) {
      var wanted = m.querySelector(focusSel);
      if (wanted && !wanted.disabled) return wanted;
    }
    var list = m.querySelectorAll("input:not([type=hidden]),textarea,select,button");
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el.disabled || el.hidden || el.closest("[hidden]")) continue;
      if (!el.offsetParent) continue;
      return el;
    }
    return focusables(m)[0];
  }
  /* 抽屉放大全屏：头部 [data-drawer-full] 按钮统一接线，每类抽屉的本机偏好独立记忆。
     目标默认取按钮最近的 .drawer/.sheet，也可用 data-drawer-target 指定。 */
  var DRAWER_FULL_NS = "hg.drawerFull.v1.";
  function drawerFullTarget(btn){
    var sel = btn.getAttribute("data-drawer-target");
    return sel ? document.querySelector(sel) : btn.closest(".drawer, .sheet");
  }
  function syncDrawerFullBtn(btn){
    var t = drawerFullTarget(btn);
    if(!t) return;
    var on = false;
    try{ on = localStorage.getItem(DRAWER_FULL_NS + btn.getAttribute("data-drawer-full")) === "1"; }catch(e){}
    t.classList.toggle("on-full", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.setAttribute("aria-label", on ? "还原宽度" : "放大为全屏");
    btn.title = on ? "还原宽度" : "放大为全屏";
  }
  /* 打开抽屉/弹窗时按本机偏好还原宽度；root 传抽屉层或弹窗层 */
  function syncDrawerFull(root){
    var scope = root && root.querySelectorAll ? root : document;
    var btns = scope.querySelectorAll ? scope.querySelectorAll("[data-drawer-full]") : [];
    for (var i = 0; i < btns.length; i++) syncDrawerFullBtn(btns[i]);
  }
  document.addEventListener("click", function(e){
    var btn = e.target.closest("[data-drawer-full]");
    if(!btn) return;
    var t = drawerFullTarget(btn);
    if(!t) return;
    var on = !t.classList.contains("on-full");
    t.classList.toggle("on-full", on);
    try{ localStorage.setItem(DRAWER_FULL_NS + btn.getAttribute("data-drawer-full"), on ? "1" : "0"); }catch(err){}
    /* 同一抽屉的多个头部按钮（阅读态/编辑态）一起刷 */
    syncDrawerFull(document);
  });
  function openModal(m, focusSel) {
    if (!m) return;
    /* 静态弹窗写在某个 .view 里时只在该视图激活时可见。从别的视图打开（版本详情 → 编辑版本、
       项目列表 → 新建文档）会挂在 display:none 的视图下，表现为「点了没反应」；打开时挪到 body。 */
    var ownerView = m.closest ? m.closest(".view") : null;
    if (ownerView && !ownerView.classList.contains("on") && m.parentNode !== document.body) {
      document.body.appendChild(m);
    }
    /* 静态弹窗的按钮接线可能在覆盖层注入前就跑过一次：开弹窗时补接，见 wire() */
    wire();
    /* 所有弹窗共用同一套：焦点陷阱、遮罩关闭、焦点恢复；不再依赖手工在白名单里登记 */
    if (!m.__uiWired) { m.__uiWired = true; wireModal(m, function () { requestCloseModal(m); }); }
    lastFocus = document.activeElement;
    m.__prevFocus = lastFocus;
    m.style.zIndex = String(topOverlayZ() + 1);
    m.classList.add("open");
    syncDrawerFull(m);
    /* 打开位置固定在顶部：上一次滚到哪里都不能带进来（项目抽屉的表单区自带内部滚动层） */
    m.scrollTop = 0;
    var scrollers = m.querySelectorAll(".sheet-body, .sheet-body .proj-form-grid");
    for (var i = 0; i < scrollers.length; i++) scrollers[i].scrollTop = 0;
    var target = firstVisibleField(m, focusSel);
    setTimeout(function () { try { if (target) target.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 40);
  }
  function closeModal(m) {
    if (!m) return;
    m.classList.remove("open");
    m.style.zIndex = "";
    var back = m.__prevFocus || lastFocus;
    m.__prevFocus = null;
    if (back && back.focus) { try { back.focus(); } catch (e) { /* noop */ } }
    lastFocus = null;
    /* showPrompt 等"等待用户输入"的弹窗靠这个回调把 Promise 收口 */
    var done = m.__uiOnClose;
    if (done) { m.__uiOnClose = null; try { done(); } catch (e) { /* noop */ } }
  }
  /* 关闭最上层弹窗，返回是否关闭了东西。
     层级以打开时写入的 z-index 为准：静态弹窗在 DOM 里靠前、动态弹层 append 在后，
     只按 DOM 顺序挑会把下层先关掉（如详情之上叠着排期弹窗时，Esc 关掉详情）。 */
  function closeTopModal() {
    var m = topOpenModal();
    if (!m) return false;
    requestCloseModal(m);
    return true;
  }
  /* 表单弹窗可注册关闭守卫：X/取消/Esc/遮罩都先经过它，由它决定是否确认与何时关闭 */
  function setModalCloseGuard(m, fn) {
    if (m) m.__closeGuard = typeof fn === "function" ? fn : null;
  }
  /* Cmd/Ctrl+Enter 的统一提交入口，非 <form> 弹窗也能加入 */
  function setModalSubmit(m, fn) {
    if (m) m.__submitFn = typeof fn === "function" ? fn : null;
  }
  function topOpenModal() {
    var els = modalEls(), top = null, topZ = -Infinity;
    for (var i = 0; i < els.length; i++) {
      if (!els[i].classList.contains("open")) continue;
      var z = parseInt(els[i].style.zIndex, 10);
      if (isNaN(z)) z = 0;
      /* 同层时后来的（DOM 靠后）压在上面，与 openModal 的叠放一致 */
      if (!top || z >= topZ) { top = els[i]; topZ = z; }
    }
    return top;
  }
  function requestCloseModal(m) {
    if (!m) return;
    if (m.__closeGuard) {
      try { m.__closeGuard(); } catch (e) { closeModal(m); }
      return;
    }
    closeModal(m);
  }

  /* 焦点陷阱 + 遮罩关闭（仅当 pointerdown 起点就在遮罩上，避免拖选文本误关） */
  function wireModal(m, onClose) {
    if (!m) return;
    var downOnBackdrop = false;
    m.addEventListener("pointerdown", function (e) { downOnBackdrop = (e.target === m); });
    m.addEventListener("click", function (e) { if (e.target === m && downOnBackdrop) onClose(); });
    m.addEventListener("keydown", function (e) {
      /* Esc 在弹窗内（焦点位于弹窗）直接经关闭守卫收起：不依赖全局快捷键，
         防止弹窗内编辑器/组合框等 stopPropagation 后 Esc 失效，也避免冒泡再关掉下一层 */
      if (e.key === "Escape" && !e.isComposing && !e.defaultPrevented && !e.__dsEscHandled) {
        if (topOpenModal() !== m) return; /* 同层叠放时只关最上层 */
        e.__dsEscHandled = true;
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      var f = focusables(m.querySelector(".sheet") || m);
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  /* ---- 统一确认框 ---- */
  var confirmResolve = null;
  function showConfirm(opts) {
    var dlg = document.getElementById("dlgConfirm");
    if (!dlg) return Promise.resolve(false);
    if (dlg.classList.contains("open")) return Promise.resolve(false);
    opts = opts || {};
    var danger = opts.danger !== false;
    document.getElementById("dlgConfirmTitle").textContent = opts.title || "确认操作";
    document.getElementById("dlgConfirmMsg").innerHTML = opts.msg || "";
    var ic = document.getElementById("dlgConfirmIc");
    if (ic) ic.className = "confirm-ic " + (danger ? "danger" : "info");
    var ok = document.getElementById("dlgConfirmOk");
    ok.textContent = opts.okText || "确定";
    ok.className = danger ? "btn danger-solid" : "btn primary";
    var cancel = document.getElementById("dlgConfirmCancel");
    if (cancel) cancel.textContent = opts.cancelText || "取消";
    openModal(dlg);
    return new Promise(function (resolve) { confirmResolve = resolve; });
  }
  function settleConfirm(v) {
    var dlg = document.getElementById("dlgConfirm");
    if (dlg && dlg.classList.contains("open")) closeModal(dlg);
    var r = confirmResolve; confirmResolve = null;
    if (r) r(v);
  }
  function confirmOpen() {
    var dlg = document.getElementById("dlgConfirm");
    return !!(dlg && dlg.classList.contains("open"));
  }

  /**
   * 统一输入提示框（替代 window.prompt）。
   * 返回 Promise：确认得到去空格后的字符串，取消/关闭得到 null。
   * opts: {title, desc, label, value, placeholder, maxLength, required, multiline, presets, okText, cancelText}
   * presets：常用值芯片，点击填入输入框。
   */
  function showPrompt(opts) {
    opts = typeof opts === "string" ? { title: opts } : (opts || {});
    var layer = document.createElement("div");
    layer.className = "modal-layer";
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    var titleId = "promptTitle" + Date.now();
    layer.innerHTML =
      '<form class="sheet xs" novalidate>' +
        '<div class="sheet-head"><div style="flex:1 1 auto;min-width:0">' +
          '<h2 id="' + titleId + '">' + esc2(opts.title || "请输入") + '</h2>' +
          (opts.desc ? '<div class="desc">' + esc2(opts.desc) + '</div>' : '') +
        '</div><button class="icon-btn sm" type="button" data-prompt-x aria-label="关闭">' +
          icon("close", 15) + '</button></div>' +
        '<div class="sheet-body"><div class="field">' +
          (opts.label ? '<label for="' + titleId + 'Input">' + esc2(opts.label) + '</label>' : '') +
          (opts.multiline
            ? '<textarea id="' + titleId + 'Input" rows="4" placeholder="' + esc2(opts.placeholder || "") + '"></textarea>'
            : '<input id="' + titleId + 'Input" type="text" autocomplete="off" placeholder="' + esc2(opts.placeholder || "") + '" />') +
          (opts.presets && opts.presets.length
            ? '<div class="prompt-presets">' + opts.presets.map(function (p, i) {
                return '<button class="chip" type="button" data-prompt-preset="' + i + '">' + esc2(p) + '</button>';
              }).join("") + '</div>'
            : '') +
        '</div></div>' +
        '<div class="sheet-foot"><span class="hint"></span>' +
          '<button class="btn" type="button" data-prompt-cancel>' + esc2(opts.cancelText || "取消") + '</button>' +
          '<button class="btn primary" type="submit">' + esc2(opts.okText || "确定") + '</button>' +
        '</div>' +
      '</form>';
    layer.setAttribute("aria-labelledby", titleId);
    document.body.appendChild(layer);
    var form = layer.querySelector("form");
    var input = layer.querySelector("input,textarea");
    if (opts.maxLength) input.setAttribute("maxlength", String(opts.maxLength));
    input.value = opts.value == null ? "" : String(opts.value);

    return new Promise(function (resolve) {
      var settled = false;
      function done(v) {
        if (settled) return;
        settled = true;
        layer.__uiOnClose = null;
        closeModal(layer);
        setTimeout(function () { if (layer.parentNode) layer.parentNode.removeChild(layer); }, 220);
        resolve(v);
      }
      layer.__uiOnClose = function () { done(null); };
      layer.querySelector("[data-prompt-x]").addEventListener("click", function () { done(null); });
      layer.querySelector("[data-prompt-cancel]").addEventListener("click", function () { done(null); });
      layer.addEventListener("click", function (ev) {
        var chip = ev.target.closest("[data-prompt-preset]");
        if (!chip) return;
        var v = opts.presets[parseInt(chip.dataset.promptPreset, 10)];
        if (v == null) return;
        input.value = v;
        try { input.focus(); } catch (err) { /* noop */ }
      });
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var v = (input.value || "").trim();
        if (opts.required !== false && !v) {
          toast("请填写内容", "warn");
          try { input.focus(); } catch (err) { /* noop */ }
          return;
        }
        done(v);
      });
      openModal(layer, "input,textarea");
    });
  }

  /* ==================== Popover / DropdownMenu（§4.10） ==================== */
  var openPops = [];
  function closeAllPops() {
    while (openPops.length) {
      var p = openPops.pop();
      try { p.close(true); } catch (e) { /* noop */ }
    }
  }
  /**
   * 展开一个浮层。
   * 注意「是否已展开」用内部标记 __popOpen 判断，不能用 el.hidden：
   * 动态新建的元素 hidden 本来就是 false，用它判断会导致浮层永远打不开。
   * @param {HTMLElement} el     浮层元素（.menu / .ws-menu）
   * @param {HTMLElement} anchor 触发按钮
   * @param {{onClose:Function, align:string, width:number, keep:boolean}} [opts]
   *   keep=true 表示嵌套在已有浮层里（如通知行的⋯菜单）：不收起父面板，
   *   否则锚点随面板一起消失，菜单会飘到视口中间，看不出是从哪一行点出来的。
   */
  function openPop(el, anchor, opts) {
    if (!el || !anchor) return;
    opts = opts || {};
    if (el.__popOpen) { return; } // 已展开
    if (!opts.keep) closeAllPops();
    el.__popOpen = true;
    el.hidden = false;
    anchor.setAttribute("aria-expanded", "true");

    if (opts.width) el.style.width = opts.width + "px";
    if (el.parentNode !== document.body) document.body.appendChild(el);
    el.style.position = "fixed";
    el.style.visibility = "hidden";
    /* 浮层挂在 body 上，弹窗（.modal-layer）层级更高会把它整个盖住，
       表现为"点了按钮没反应"；有弹窗时抬到最上层弹窗之上 */
    var raised = anyModalOpen();
    if (raised) el.style.zIndex = String(Math.max(260, topModalZ() + 1));
    /* opt-in 移动端底部浮层：opts.sheet 为真且窄屏时，浮层贴底 + 遮罩，盖住所在弹窗 */
    var sheetScrim = null;
    function sheetActive() { return opts.sheet && window.matchMedia("(max-width:700px)").matches; }

    /* 遮罩上的这一下点击只负责收起浮层：不吞掉，紧接着的 click 会再关掉抽屉/弹窗，
       变成「关浮层 → 整个抽屉也没了」 */
    function swallowNextClick() {
      function stop(ev) { ev.stopPropagation(); ev.preventDefault(); }
      document.addEventListener("click", stop, true);
      setTimeout(function () { document.removeEventListener("click", stop, true); }, 0);
    }
    function backdropOf(t) {
      return !!(t && t.classList && (t.classList.contains("drawer-scrim") || t.classList.contains("modal-layer")));
    }

    function place() {
      if (sheetActive()) {
        if (!sheetScrim) {
          sheetScrim = document.createElement("div");
          sheetScrim.className = "pop-scrim";
          document.body.appendChild(sheetScrim);
          sheetScrim.addEventListener("pointerdown", function () {
            close(true);
            /* 遮罩被移除后 click 可能落到下层控件上，同样只让它收起浮层 */
            swallowNextClick();
          });
        }
        var sz = Math.max(260, topModalZ() + 1);
        sheetScrim.style.zIndex = String(sz);
        el.style.zIndex = String(sz + 1);
        el.classList.add("as-sheet");
        el.style.left = "12px"; el.style.right = "12px";
        el.style.top = "auto"; el.style.bottom = "12px"; el.style.width = "auto";
        el.style.visibility = "";
        return;
      }
      if (sheetScrim) { sheetScrim.remove(); sheetScrim = null; }
      el.classList.remove("as-sheet");
      if (opts.width) el.style.width = opts.width + "px";
      var r = anchor.getBoundingClientRect();
      var w = el.offsetWidth, h = el.offsetHeight;
      /* 锚点被隐藏 / 已卸载时 rect 全为零，按原公式会把浮层贴到左上角压住侧栏。
         首排时改为视口居中并在控制台点名锚点；已展开中途锚点消失则保持原位 */
      var blind = !r.width && !r.height;
      if (blind && el.__popPlaced) return;
      var left, top;
      if (blind) {
        if (!el.__popBlindWarned) {
          el.__popBlindWarned = true;
          console.warn("[pop] 锚点不可见，浮层改为视口居中：", anchor.id || anchor.className || anchor);
        }
        left = (window.innerWidth - w) / 2;
        top = (window.innerHeight - h) / 2;
      } else {
        left = (opts.align === "left") ? r.left : r.right - w;
        top = r.bottom + 6;
        if (top + h > window.innerHeight - 8) {
          top = Math.max(8, r.top - h - 6);
        }
      }
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      if (blind) top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
      el.style.left = left + "px";
      el.style.top = top + "px";
      el.style.right = "auto";
      el.style.bottom = "auto";
      el.style.visibility = "";
      el.__popPlaced = true;
    }
    place();

    function onDown(e) {
      /* 只有最上层浮层响应外部点击：嵌套菜单打开时，点菜单不该把父面板一起带走 */
      if (openPops.length && openPops[openPops.length - 1] !== rec) return;
      if (el.contains(e.target) || anchor.contains(e.target)) return;
      var onBackdrop = backdropOf(e.target);
      close();
      if (onBackdrop) swallowNextClick();
    }
    function onKey(e) { if (e.key === "Escape") { e.stopPropagation(); close(true); } }
    function onScroll() { if (el.__popOpen) place(); }
    var bindTimer = null;
    function close(restoreFocus) {
      if (!el.__popOpen) return;
      /* 键盘操作把焦点带进浮层后，关闭时若焦点随之丢掉，读屏和 Tab 都会从页首重新开始 */
      var hadFocus = !!restoreFocus && el.contains(document.activeElement);
      el.__popOpen = false;
      if (bindTimer !== null) { clearTimeout(bindTimer); bindTimer = null; }
      el.hidden = true;
      el.__popPlaced = false;
      anchor.setAttribute("aria-expanded", "false");
      el.style.left = el.style.top = el.style.width = el.style.right = el.style.bottom = "";
      if (raised || sheetScrim) el.style.zIndex = "";
      if (sheetScrim) { sheetScrim.remove(); sheetScrim = null; }
      el.classList.remove("as-sheet");
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
      var i = openPops.indexOf(rec);
      if (i >= 0) openPops.splice(i, 1);
      if (opts.onClose) opts.onClose();
      if (hadFocus && document.contains(anchor)) {
        try { anchor.focus({ preventScroll: true }); } catch (e) { /* noop */ }
      }
    }
    var rec = { close: close, el: el, anchor: anchor };
    openPops.push(rec);

    bindTimer = setTimeout(function () {
      bindTimer = null;
      if (!el.__popOpen) return;
      document.addEventListener("pointerdown", onDown, true);
      document.addEventListener("keydown", onKey, true);
      window.addEventListener("scroll", onScroll, true);
      window.addEventListener("resize", onScroll);
    }, 0);
    return close;
  }
  function popOpen(el) { return !!(el && el.__popOpen); }

  /* ==================== Tooltip（§4.13） ==================== */
  var tipEl = null, tipTimer = null;
  function showTip(anchor, text) {
    hideTip();
    tipEl = document.createElement("div");
    tipEl.className = "tip";
    tipEl.textContent = text;
    document.body.appendChild(tipEl);
    var r = anchor.getBoundingClientRect();
    var tr = tipEl.getBoundingClientRect();
    var left = Math.max(8, Math.min(r.left + r.width / 2 - tr.width / 2, window.innerWidth - tr.width - 8));
    var top = r.bottom + 6;
    if (top + tr.height > window.innerHeight - 8) top = r.top - tr.height - 6;
    tipEl.style.left = left + "px";
    tipEl.style.top = top + "px";
  }
  function hideTip() {
    if (tipTimer) { clearTimeout(tipTimer); tipTimer = null; }
    if (tipEl && tipEl.parentNode) tipEl.parentNode.removeChild(tipEl);
    tipEl = null;
  }
  function wireTooltips(root) {
    (root || document).querySelectorAll("[data-tip]").forEach(function (el) {
      if (el.__tipWired) return;
      el.__tipWired = true;
      el.addEventListener("pointerenter", function () {
        var t = el.getAttribute("data-tip");
        if (!t) return;
        if (tipTimer) clearTimeout(tipTimer);
        tipTimer = setTimeout(function () { showTip(el, t); }, 400);
      });
      el.addEventListener("pointerleave", hideTip);
      el.addEventListener("focus", function () {
        var t = el.getAttribute("data-tip");
        if (t) showTip(el, t);
      });
      el.addEventListener("blur", hideTip);
      el.addEventListener("click", hideTip);
    });
  }

  /* ==================== 空态 / 骨架（§4.11 §4.12） ==================== */
  function emptyState(opts) {
    opts = opts || {};
    var ic = opts.icon || "inbox";
    var h = '<div class="empty-state' + (opts.compact ? " compact" : "") + '">' +
      '<span class="es-ic">' + icon(ic, 48) + '</span>' +
      '<h3>' + esc2(opts.title || "暂无数据") + '</h3>' +
      /* text 一律转义；需要富文本的调用方用 textHtml 显式声明，只允许静态字面量 */
      (opts.textHtml ? '<p>' + opts.textHtml + '</p>' : (opts.text ? '<p>' + esc2(opts.text) + '</p>' : ""));
    if (opts.actionLabel) {
      /* actionCmd：把动作交给视图自己的处理器（不走 data-empty-action，避免被 bindRetry 当成重试） */
      var actAttr = opts.actionCmd
        ? ' data-empty-cmd="' + esc2(opts.actionCmd) + '"'
        : ' data-empty-action="1"';
      h += '<button class="btn ' + (opts.actionKind || "") + '" type="button"' + actAttr + '>' + esc2(opts.actionLabel) + '</button>';
    }
    return h + '</div>';
  }
  /* 空态里的命令按钮：渲染完调用一次，按 cmd 名绑到视图处理器 */
  function bindEmptyCmd(root, handlers) {
    if (!root || !handlers) return;
    root.querySelectorAll("[data-empty-cmd]").forEach(function (b) {
      var fn = handlers[b.getAttribute("data-empty-cmd")];
      if (fn) b.addEventListener("click", fn);
    });
  }
  function errorState(msg) {
    return '<div class="empty-state">' +
      '<span class="es-ic">' + icon("alertCircle", 48) + '</span>' +
      '<h3>加载失败</h3>' +
      '<p>' + esc2(msg || "网络异常，请稍后重试") + '</p>' +
      '<button class="btn" type="button" data-empty-action="1">重试</button>' +
      '</div>';
  }
  function noPermState(opts) {
    opts = opts || {};
    var h = '<div class="empty-state no-perm">' +
      '<span class="es-ic es-ic-block">' + icon("shield", 48) + '</span>' +
      '<h3>' + esc2(opts.title || "当前账号无权查看") + '</h3>' +
      '<p>' + esc2(opts.desc || "该数据仅对空间管理员开放，请联系空间主调整成员的空间角色。") + '</p>';
    if (opts.actionLabel) {
      h += '<button class="btn" type="button" data-empty-action="1">' + esc2(opts.actionLabel) + '</button>';
    }
    if (opts.adminName) {
      h += '<p class="no-perm-admin">管理员：' + esc2(opts.adminName) + '</p>';
    }
    return h + '</div>';
  }
  /* 列内空态：短标题走 <b>，可选补充说明走 <p>（复用 .col-empty p 样式槽），
     避免把长指引整句塞进加粗标题里显得笨重。 */
  function colEmpty(text, iconName, hint) {
    var ic = iconName ? '<span class="ce-ic">' + icon(iconName, 18) + '</span>' : "";
    var h = hint ? '<p>' + esc2(hint) + '</p>' : "";
    return '<div class="col-empty">' + ic + '<b>' + esc2(text || "暂无数据") + '</b>' + h + '</div>';
  }
  function skeletonCards(n) {
    var h = "";
    for (var i = 0; i < (n || 3); i++) h += '<div class="skel skel-card"></div>';
    return h;
  }
  function skeletonRows(n) {
    var h = "";
    for (var i = 0; i < (n || 8); i++) h += '<div class="skel skel-row"></div>';
    return h;
  }

  /* ==================== 首屏引导卡 ====================
     数据稀少（<3 条）的新空间首屏：把「下一步该做什么」直接递到手里。
     按钮走 data-guide 委托，由宿主视图接线（新建工作项/新建项目/提需求）。 */
  function guideCard() {
    return '<div class="guide-card">' +
      '<span class="gc-ic">' + icon("star", 18) + '</span>' +
      '<div class="gc-tx"><b>开始使用沙漏</b></div>' +
      '<div class="gc-acts">' +
      '<button class="btn sm primary" type="button" data-guide="task">新建工作项</button>' +
      '<button class="btn sm" type="button" data-guide="project">新建项目</button>' +
      '<button class="btn sm" type="button" data-guide="demand">需求池新建需求</button>' +
      '</div></div>';
  }

  /* ==================== 刷新进度条 ==================== */
  var syncCount = 0;
  var chunkCount = 0;
  function syncBarSync() {
    var bar = document.getElementById("syncBar");
    if (bar) bar.classList.toggle("on", syncCount + chunkCount > 0);
  }
  function syncBusy(on) {
    syncCount = Math.max(0, syncCount + (on ? 1 : -1));
    syncBarSync();
  }
  /* 视图 chunk 懒加载期间的全局指示：慢网下点侧栏不再"像没反应" */
  function chunkBusy(on) {
    chunkCount = Math.max(0, chunkCount + (on ? 1 : -1));
    syncBarSync();
  }

  /* ==================== 筛选生效态 ====================
     值偏离默认才高亮（与顶栏筛选 chip 同一组令牌）；默认值与禁用态都不发光。 */
  function markFiltered(el, isDefault) {
    if (!el) return;
    el.classList.toggle("is-filtered", !el.disabled && !isDefault);
  }

  /* ==================== 剪贴板 ==================== */
  function copyText(text, okMsg, failMsg, action) {
    function announce(ok) {
      if (ok && action && action.label && typeof action.run === "function") {
        toastAction(okMsg || "已复制到剪贴板", action.label, action.run, "fs", 12000);
      } else {
        toast(ok ? (okMsg || "已复制到剪贴板") : (failMsg || "复制失败，请手动复制"), ok ? "fs" : "bad");
      }
    }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); announce(true); }
      catch (e) { announce(false); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { announce(true); }, fallback);
    } else { fallback(); }
  }

  /* ==================== 弹窗按钮接线 ==================== */
  var staticWired = false;
  function wire() {
    var dlgConfirm = document.getElementById("dlgConfirm");
    /* 覆盖层由 templates/index.js 注入，可能晚于本模块求值：那时先不接，
       等第一次 openModal 再补一次，否则确认框/X 会点了没反应 */
    if (!dlgConfirm || staticWired) return;
    staticWired = true;
    document.getElementById("dlgConfirmOk").addEventListener("click", function () { settleConfirm(true); });
    document.getElementById("dlgConfirmCancel").addEventListener("click", function () { settleConfirm(false); });
    document.getElementById("dlgConfirmX").addEventListener("click", function () { settleConfirm(false); });
    wireModal(dlgConfirm, function () { settleConfirm(false); });
    dlgConfirm.__uiWired = true;
    [["dlgWsCreate", ["dlgWsCreateX", "dlgWsCreateCancel"]],
     ["dlgViewName", ["dlgViewNameX", "dlgViewNameCancel"]],
     ["dlgWsDelete", ["dlgWsDeleteX", "dlgWsDeleteCancel"]],
     ["dlgUserPwd", ["dlgUserPwdX", "dlgUserPwdCancel"]],
     ["dlgUserEdit", ["dlgUserEditX", "dlgUserEditCancel"]],
     ["dlgGanttShare", ["ganttShareClose"]]].forEach(function (pair) {
      var m = document.getElementById(pair[0]);
      if (!m) return;
      pair[1].forEach(function (id) {
        var b = document.getElementById(id);
        if (b) b.addEventListener("click", function () { closeModal(m); });
      });
      wireModal(m, function () { closeModal(m); });
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", wire);
  } else { wire(); }

  function clockNow() {
    var d = new Date();
    function p(n) { return n < 10 ? "0" + n : String(n); }
    return p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function saveStateHTML(id) {
    return '<span class="hg-save-state" id="' + esc2(id) + '" data-save-state role="status" aria-live="polite"></span>';
  }
  function setSaveState(el, kind, text) {
    if (typeof el === "string") el = document.getElementById(el);
    if (!el) return;
    if (el.classList) el.classList.add("hg-save-state");
    if (kind) el.setAttribute("data-kind", kind);
    else el.removeAttribute("data-kind");
    el.textContent = text || "";
  }

  const UI = {
    clockNow: clockNow,
    saveStateHTML: saveStateHTML,
    setSaveState: setSaveState,
    esc: esc2,
    toast: toast,
    toastAction: toastAction,
    showConfirm: showConfirm,
    showPrompt: showPrompt,
    settleConfirm: settleConfirm,
    confirmOpen: confirmOpen,
    openModal: openModal,
    closeModal: closeModal,
    closeTopModal: closeTopModal,
    setModalCloseGuard: setModalCloseGuard,
    setModalSubmit: setModalSubmit,
    topOpenModal: topOpenModal,
    requestCloseModal: requestCloseModal,
    anyModalOpen: anyModalOpen,
    anyDialogOpen: anyDialogOpen,
    topModalZ: topModalZ,
    topOverlayZ: topOverlayZ,
    openPop: openPop,
    closeAllPops: closeAllPops,
    popOpen: popOpen,
    hideTip: hideTip,
    wireTooltips: wireTooltips,
    emptyState: emptyState,
    bindEmptyCmd: bindEmptyCmd,
    guideCard: guideCard,
    errorState: errorState,
    noPermState: noPermState,
    colEmpty: colEmpty,
    skeletonCards: skeletonCards,
    skeletonRows: skeletonRows,
    syncBusy: syncBusy,
    chunkBusy: chunkBusy,
    syncDrawerFull: syncDrawerFull,
    markFiltered: markFiltered,
    copyText: copyText
};

export { UI, esc2 as esc, toast, toastAction, copyText as copyToClipboard };
