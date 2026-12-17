/* core/templates/task-drawer · 任务详情抽屉的结构模板（从 index.html 拆出）
   纯 HTML 字符串；由 core/templates/index.js 在 core/dom.js 求值前注入。 */

export var TASK_DRAWER_HTML = `<!-- ==================== 任务详情抽屉（§7.1） ==================== -->
<div class="drawer-layer" id="taskDrawer" role="dialog" aria-modal="true" aria-labelledby="taskDrawerTitle">
  <div class="drawer-scrim" id="taskScrim"></div>
  <form class="drawer" id="taskForm" novalidate tabindex="-1">
    <div class="sheet-grab" aria-hidden="true"></div>
    <div class="drawer-head">
      <span class="head-icon t-task" id="taskDrawerIcon" aria-hidden="true">
        <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4.4" y="3.8" width="11.2" height="12.8" rx="2"/><path d="M7.6 3.8V2.6h4.8v1.2M7.4 8.2h5.2M7.4 11.2h3.6"/></svg>
      </span>
      <div class="head-txt">
        <div class="head-title-line">
          <h2 id="taskDrawerTitle" title="点击编辑标题">新建工作项</h2>
          <button class="ds-status" type="button" id="drawerStatusPill" hidden aria-haspopup="menu" title="切换工作项状态">
            <i id="drawerStatusDot"></i><span id="drawerStatusName">—</span>
            <svg width="11" height="11" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8l4 4 4-4"/></svg>
          </button>
          <button class="drawer-no" type="button" id="drawerItemNo" hidden title="点击复制编号"></button>
        </div>
        <div class="head-sub" id="taskDrawerSub"></div>
      </div>
      <div class="head-tools">
        <button class="btn sm" type="button" id="btnDrawerBack" hidden title="返回上一个工作项">
          <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.4 4.6 7 10l5.4 5.4"/></svg>
          <span id="drawerBackLabel">返回</span>
        </button>
        <button class="btn sm" type="button" id="btnDrawerAi" data-ai-cap="assistant.chat" hidden title="用一句话修改这个工作项（AI 起草，确认后写入）">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/></svg>
          AI
        </button>
        <button class="btn sm" type="button" id="btnDrawerEdit" hidden title="编辑工作项字段">
          <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12.8 3.6l3.6 3.6M4 16l1-4 9.4-9.4a1.6 1.6 0 0 1 2.3 0l1.7 1.7a1.6 1.6 0 0 1 0 2.3L9 16.2z"/></svg>
          编辑
        </button>
        <button class="btn sm" type="button" id="btnTaskRemind" hidden title="在这个工作项上设个定时提醒">
          <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2.6a5.2 5.2 0 0 0-5.2 5.2c0 3.6-1.4 4.8-1.4 4.8h13.2s-1.4-1.2-1.4-4.8A5.2 5.2 0 0 0 10 2.6Z"/><path d="M8.2 15.4a1.9 1.9 0 0 0 3.6 0"/></svg>
          提醒
        </button>
        <button class="btn sm" type="button" id="btnTaskWatch" hidden aria-pressed="false">
          <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.2a4.6 4.6 0 0 1 4.6 4.6c0 3.4 1.1 4.6 1.1 4.6H4.3s1.1-1.2 1.1-4.6A4.6 4.6 0 0 1 10 3.2z"/><path d="M8.4 15.2a1.8 1.8 0 0 0 3.2 0"/></svg>
          <span id="taskWatchLabel">关注</span>
        </button>
        <div class="head-more-wrap">
          <button class="icon-btn sm" type="button" id="btnTaskMore" aria-label="更多操作" aria-haspopup="true" aria-expanded="false">
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="4.6" cy="10" r="1.1" fill="currentColor" stroke="none"/><circle cx="10" cy="10" r="1.1" fill="currentColor" stroke="none"/><circle cx="15.4" cy="10" r="1.1" fill="currentColor" stroke="none"/></svg>
          </button>
          <div class="menu" id="taskMoreMenu" hidden>
            <button class="menu-item" type="button" data-task-more="copy-link">
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8.4 11.6a3.4 3.4 0 0 0 4.8 0l2.6-2.6a3.4 3.4 0 0 0-4.8-4.8L9.8 5.4"/><path d="M11.6 8.4a3.4 3.4 0 0 0-4.8 0L4.2 11a3.4 3.4 0 0 0 4.8 4.8l1.1-1.1"/></svg>
              复制工作项链接
            </button>
            <button class="menu-item" type="button" data-task-more="clone">
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="7.2" y="7.2" width="9.4" height="9.4" rx="2.2"/><path d="M12.8 4.2H5.4a2 2 0 0 0-2 2v7.4"/></svg>
              复制工作项
            </button>
            <button class="menu-item" type="button" data-task-more="copy-title">
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="7.2" y="7.2" width="9.4" height="9.4" rx="2.2"/><path d="M12.8 4.2H5.4a2 2 0 0 0-2 2v7.4"/></svg>
              复制标题
            </button>
            <button class="menu-item" type="button" data-task-more="save-continue" id="taskMoreSaveContinue" hidden>
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 3.6h9.2L16.4 6.8v9.6H3.6z"/><path d="M7 3.6v4.2h5.4V3.6M7 16.4v-3.6h6v3.6"/></svg>
              保存并继续
            </button>
            <button class="menu-item" type="button" id="btnTaskNew" hidden title="按当前工作项所属项目新建工作项">
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M10 4.4v11.2M4.4 10h11.2"/></svg>
              按当前项目新建工作项
            </button>
            <div class="menu-sep"></div>
            <button class="menu-item danger" type="button" data-task-more="trash" id="taskMoreTrash">
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 5.6h12.8M8.2 5.6V3.8h3.6v1.8M5.4 5.6l.8 10.2h7.6l.8-10.2"/></svg>
              移到回收站
            </button>
          </div>
        </div>
        <button class="icon-btn drawer-full-btn" type="button" data-drawer-full="task" aria-pressed="false" aria-label="放大为全屏" title="放大为全屏">
          <svg class="ic-expand" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.6 3.4h5v5"/><path d="M16.6 3.4 11 9"/><path d="M8.4 16.6h-5v-5"/><path d="M3.4 16.6 9 11"/></svg>
          <svg class="ic-contract" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3.4H3.4V9"/><path d="M3.4 3.4 9 9"/><path d="M11 16.6h5.6V11"/><path d="M16.6 16.6 11 11"/></svg>
        </button>
        <button class="icon-btn" type="button" id="btnCloseTask" aria-label="关闭">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
        </button>
      </div>
    </div>

    <!-- 阅读优先：详情按「概览 / 执行 / 关联 / 动态」分区，避免长表单一次铺满 -->
    <div class="drawer-tabs" id="drawerTabs" role="tablist" hidden>
      <button class="drawer-tab" type="button" role="tab" data-drawer-tab="overview" aria-selected="true">概览</button>
      <button class="drawer-tab" type="button" role="tab" data-drawer-tab="exec" aria-selected="false">执行 <span class="tab-cnt" id="tabExecCount"></span></button>
      <button class="drawer-tab" type="button" role="tab" data-drawer-tab="rel" aria-selected="false">关联</button>
      <button class="drawer-tab" type="button" role="tab" data-drawer-tab="activity" aria-selected="false">动态 <span class="tab-cnt" id="tabActivityCount"></span></button>
    </div>

    <div class="drawer-notice" id="drawerNotice" hidden>
      <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M10 6.2v4.2"/><path d="M10 13.6h.01"/><circle cx="10" cy="10" r="7.6"/></svg>
      <span id="drawerNoticeText"></span>
      <button type="button" id="drawerNoticeReload">点击刷新</button>
    </div>

    <!-- 临期建议：打开快到期/逾期的对象时问一句要不要设提醒；没有建议时整条隐藏 -->
    <div class="remind-suggest" id="taskRemindSuggest" hidden></div>

    <div class="drawer-body" id="drawerBody">
      <!-- ==================== 概览 ==================== -->
      <div class="drawer-pane" data-drawer-pane="overview" id="paneOverview">
        <!-- 阅读态概览：一屏看全状态与进度 -->
        <div class="read-overview" id="drawerReadOverview" hidden>
          <!-- 一句话修改：贴在概览顶部，先生成变更草稿，人确认后才写入 -->
          <section class="nl-cmdbar" id="drawerNlCmd" hidden aria-label="用一句话修改这个工作项">
            <div class="nl-cmdbar-head">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.3 6.2L20.5 10.5l-6.2 2.3L12 19l-2.3-6.2L3.5 10.5l6.2-2.3z"/></svg>
              <b>用一句话修改这个工作项</b>
              <span class="nl-cmdbar-tag">先预览 · 确认后写入</span>
            </div>
            <div class="nl-cmdbar-line">
              <input class="input" id="drawerNlInput" type="text" maxlength="200" autocomplete="off" aria-label="用一句话描述要怎么改" placeholder="关联「登录改造」需求，负责人给李四，下周五截止">
              <button class="btn primary" type="button" id="drawerNlRun">生成变更</button>
            </div>
            <div class="nl-hint" id="drawerNlHint" hidden></div>
            <div class="nl-draft" id="drawerNlDraft" hidden>
              <div class="nl-draft-head">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.3 6.2L20.5 10.5l-6.2 2.3L12 19l-2.3-6.2L3.5 10.5l6.2-2.3z"/></svg>
                <b>AI 变更草稿</b><span class="nl-badge">未写入</span><span class="nl-count" id="drawerNlCount"></span>
              </div>
              <div class="nl-rows" id="drawerNlRows"></div>
              <div class="nl-draft-acts">
                <button class="btn primary sm" type="button" id="drawerNlApply">应用变更</button>
                <button class="btn ghost sm" type="button" id="drawerNlDiscard">放弃</button>
                <span class="nl-note">确认后写入并记入活动记录，5 分钟内可撤销</span>
              </div>
            </div>
            <div class="nl-applied" id="drawerNlApplied" hidden>
              <span id="drawerNlAppliedText"></span>
              <button class="link-btn" type="button" id="drawerNlUndo">撤销</button>
              <span class="nl-note" id="drawerNlUndoNote">5 分钟内可撤销</span>
            </div>
          </section>
          <div class="read-facts wi-facts" id="readFacts" aria-label="工作项概览">
            <!-- 第一层：谁做、多急、何时交，决定要不要马上处理 -->
            <div class="wi-row wi-row-main">
              <div class="rf wi-card rf-edit" data-fact-edit="owner" role="button" tabindex="0" title="点击修改负责人">
                <span class="rf-k">负责人</span>
                <b class="rf-v rf-v-lg" id="rfOwner">—</b>
                <span class="rf-sub rf-owner-sub" id="rfOwnerSub" hidden></span>
              </div>
              <div class="rf wi-card rf-edit" data-fact-edit="pri" role="button" tabindex="0" title="点击修改优先级">
                <span class="rf-k">优先级</span>
                <b class="rf-v rf-v-lg" id="rfPri">—</b>
              </div>
              <div class="rf wi-card rf-edit rf-date" id="rfDateWrap" data-fact-edit="dateRange" role="button" tabindex="0" title="点击修改计划时间">
                <span class="rf-k">计划时间</span>
                <b class="rf-v rf-v-lg" id="rfDateRange">—</b>
                <span class="rf-sub" id="rfDateNote"></span>
              </div>
            </div>

            <!-- 第二层：做到哪了。进度与工时同处一条读数带，横向铺开，不再各占一张大卡 -->
            <div class="wi-card wi-delivery">
              <div class="rf wi-delivery-cell wi-prog-cell" id="rfProgWrap">
                <span class="rf-k">进度</span>
                <div class="rf-v" id="rfProgManual">
                  <b class="rf-stat-num" id="rfProg">0%</b>
                  <input id="rfProgRange" type="range" min="0" max="100" step="5" value="0" aria-label="拖动调整进度" />
                </div>
                <div class="rf-v" id="rfProgStatic" hidden>
                  <b class="rf-stat-num" id="rfProgText">0%</b>
                  <span class="rf-prog"><i id="rfProgBar"></i></span>
                </div>
                <span class="rf-sub rf-prog-note" id="rfProgNote"></span>
              </div>
              <div class="rf wi-delivery-cell wi-hours-cell" id="rfHoursWrap">
                <div class="wi-hours-main">
                  <span class="rf-k">实际工时</span>
                  <b class="rf-v rf-v-lg" id="rfHours">—</b>
                </div>
                <span class="rf-sub rf-hours-meta"><span class="rf-hours-note" id="rfHoursNote"></span><button class="caliber-mark" type="button" data-caliber-help="drawer.actual" aria-label="查看实际工时口径" title="查看实际工时口径">?</button></span>
                <button class="wi-hours-add" type="button" id="rfHoursAdd" title="补记一条实际工时（忘开表、加班等）" aria-label="补记实际工时">
                  <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M10 4.2v11.6M4.2 10h11.6"/></svg>
                </button>
              </div>
            </div>

            <!-- 第三层：归属与证据，安静的一行，图标定性、列对齐 -->
            <div class="wi-card wi-meta-card">
              <div class="rf rf-edit rf-meta" data-fact-edit="project" role="button" tabindex="0" title="点击切换所属项目">
                <span class="rf-k"><span class="rf-meta-ico" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 6A2 2 0 0 1 5.2 4h3.2l1.8 2.2h5.6a2 2 0 0 1 2 2V14a2 2 0 0 1-2 2H5.2a2 2 0 0 1-2-2Z"/></svg></span>项目</span><b class="rf-v" id="rfProject">—</b>
              </div>
              <div class="rf rf-edit rf-meta" data-fact-edit="type" role="button" tabindex="0" title="点击修改工作项类型">
                <span class="rf-k"><span class="rf-meta-ico rf-type-ico" id="rfTypeIco" aria-hidden="true"></span>类型</span><b class="rf-v" id="rfType">—</b>
              </div>
              <div class="rf rf-edit rf-meta" data-fact-edit="category" role="button" tabindex="0" title="点击修改分类">
                <span class="rf-k"><span class="rf-meta-ico" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="3.4" width="5.6" height="5.6" rx="1.4"/><rect x="11" y="3.4" width="5.6" height="5.6" rx="1.4"/><rect x="3.4" y="11" width="5.6" height="5.6" rx="1.4"/><rect x="11" y="11" width="5.6" height="5.6" rx="1.4"/></svg></span>分类</span><b class="rf-v" id="rfCategory">—</b>
              </div>
              <div class="rf rf-edit rf-jump rf-meta" data-fact-jump="version" role="button" tabindex="0" title="点击编辑计划版本">
                <span class="rf-k"><span class="rf-meta-ico" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5.2 3.4v13.2"/><path d="M5.2 4.4h9.4l-2 3.2 2 3.2H5.2z"/></svg></span>计划版本</span><b class="rf-v" id="rfVersion">—</b>
              </div>
              <div class="rf rf-edit rf-jump rf-meta" data-meta="docs" data-fact-goto="doc" role="button" tabindex="0" title="查看关联文档">
                <span class="rf-k"><span class="rf-meta-ico" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3.5h6l4 4v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z"/><path d="M11 3.5v4h4"/></svg></span>文档</span><b class="rf-v" id="rfDoc">—</b>
              </div>
              <div class="rf rf-edit rf-jump rf-meta" data-fact-goto="attach" role="button" tabindex="0" title="查看附件">
                <span class="rf-k"><span class="rf-meta-ico" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12.6 6.4 7.2 11.8a2.2 2.2 0 0 0 3.1 3.1l5.4-5.4a3.8 3.8 0 0 0-5.4-5.4L4.8 9.6a5.4 5.4 0 0 0 7.6 7.6l3.4-3.4"/></svg></span>附件</span><b class="rf-v" id="rfAttach">—</b>
              </div>
              <div class="rf rf-edit rf-meta" data-fact-edit="tags" role="button" tabindex="0" title="点击修改标签">
                <span class="rf-k"><span class="rf-meta-ico" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 8.6V4.4a.8.8 0 0 1 .8-.8h4.2l7.8 7.8-5 5Z"/><circle cx="6.8" cy="6.8" r="1.1" fill="currentColor" stroke="none"/></svg></span>标签</span><b class="rf-v rf-tags" id="rfTags">—</b>
              </div>
              <div class="rf rf-edit rf-meta rf-block" data-fact-edit="blocked" role="button" tabindex="0" title="点击标记阻塞">
                <span class="rf-k"><span class="rf-meta-ico" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.4 17 16H3z"/><path d="M10 8v3.4M10 13.6h.01"/></svg></span>阻塞状态</span><b class="rf-v" id="rfBlocked">未阻塞</b>
              </div>
            </div>
          </div>

          <!-- 缺陷信息（阅读态）：与编辑态 #fDefect 同源字段；新建时填过，打开后必须能看到 -->
          <section class="read-card read-defect" id="readDefectCard" hidden>
            <div class="read-card-head"><h3>缺陷信息</h3></div>
            <dl class="read-evidence read-defect-meta">
              <dt>严重度</dt><dd id="readDefectSeverity">—</dd>
              <dt>发现版本</dt><dd id="readDefectVersion">—</dd>
              <dt>发现环境</dt><dd id="readDefectEnvironment">—</dd>
              <dt>回归状态</dt><dd id="readDefectRegression">—</dd>
            </dl>
            <div class="read-defect-repro">
              <span class="read-defect-k">复现步骤</span>
              <div class="read-defect-text" id="readDefectRepro"></div>
            </div>
          </section>

          <!-- 被阻塞时才出现：卡点原因与解除入口，常规工作项不占位 -->
          <section class="read-card read-blocked" id="readBlockedCard" hidden>
            <div class="read-card-head">
              <h3>阻塞 / 卡点</h3>
              <button class="link-btn" type="button" id="readBlockedClear">解除阻塞</button>
            </div>
            <p class="read-blocked-reason" id="readBlockedReason">—</p>
            <p class="foot-note">被阻塞期间该工作项上的计时已停止；看板卡片显示橙色条纹。</p>
          </section>

          <!-- 关注与协作：产品、运维、设计等需要跟进展的人落在这里；只决定通知与可见性 -->
          <section class="read-card watch-card" id="readWatchCard" hidden>
            <div class="read-card-head">
              <h3>关注与协作</h3>
              <span class="read-cnt" id="readWatchCnt"></span>
              <button class="link-btn" type="button" id="readWatchAdd" hidden>+ 添加关注人</button>
            </div>
            <div class="watch-list" id="readWatchList"></div>
          </section>

          <!-- 测试交接：提测时间 / 测试负责人 / 测试时间窗；未指派时显式提示 -->
          <section class="read-card test-card" id="readTestCard" hidden>
            <div class="read-card-head">
              <h3>测试 <span class="test-phase" id="readTestPhase">—</span></h3>
              <div class="test-head-actions">
                <button class="link-btn tf-hist-toggle" type="button" id="readTestHistBtn" hidden aria-expanded="false" aria-controls="readTestHistory">
                  历史 <span id="readTestHistCnt">0</span> 轮
                  <svg width="11" height="11" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5l5 5-5 5"/></svg>
                </button>
                <button class="link-btn" type="button" id="readTestReassign" hidden>改派</button>
              </div>
            </div>
            <div class="tf-bar">
              <div class="tf-who" id="readTestWhoCell">
                <span class="tf-who-av" id="readTestWhoAv"></span>
                <div class="tf-who-t"><b id="readTestOwner">—</b><span id="readTestOwnerSub"></span></div>
              </div>
              <ol class="tf-steps">
                <li id="readTestStepReq"><i aria-hidden="true"></i><div><span class="tf-k">提测</span><b class="tf-v" id="readTestRequested">—</b><span class="tf-sub" id="readTestRound" hidden></span></div></li>
                <li id="readTestStepStart"><i aria-hidden="true"></i><div><span class="tf-k">开始</span><b class="tf-v" id="readTestStart">—</b></div></li>
                <li id="readTestStepEnd"><i aria-hidden="true"></i><div><span class="tf-k">结束</span><b class="tf-v" id="readTestEnd">—</b></div></li>
              </ol>
              <div class="tf-sum"><b id="readTestDur">—</b><span id="readTestDurSub"></span></div>
            </div>
            <p class="test-policy" id="readTestPolicy" hidden></p>
            <div class="tf-history" id="readTestHistory" hidden>
              <ol class="tf-rounds" id="readTestRounds"></ol>
              <p class="tf-hist-note">历史来自操作记录；更早的测试流转可能缺失。</p>
            </div>
            <div class="test-note" id="readTestNote" hidden></div>
            <div class="test-acts" id="readTestActs" hidden>
              <span class="test-hint" id="readTestHint"></span>
              <button class="btn sm" type="button" id="readTestClaim">开始测试</button>
              <button class="btn sm danger" type="button" id="readTestReject">退回…</button>
              <button class="btn sm primary" type="button" id="readTestPass">通过并完成</button>
            </div>
          </section>

          <section class="read-card">
            <div class="read-card-head">
              <h3>描述</h3>
            </div>
            <div class="read-desc task-copy" id="readDesc" tabindex="0" role="button" aria-label="工作项描述，点击修改" title="点击修改描述；失焦或 Ctrl/⌘ + Enter 保存，Esc 取消"></div>
          </section>

          <div class="read-cols">
            <section class="read-card" id="readChecklistCard">
              <div class="read-card-head">
                <h3>检查清单</h3>
                <span class="read-cnt" id="readSubMeta"></span>
                <button class="link-btn" type="button" data-drawer-goto="exec">管理</button>
              </div>
              <div class="read-progress"><i id="readSubBar"></i></div>
              <ul class="read-check" id="readChecklist"></ul>
            </section>
            <section class="read-card">
              <div class="read-card-head">
                <h3>交付证据</h3>
                <span class="foot-note">计划 ≠ 已发布</span>
              </div>
              <dl class="read-evidence" id="readEvidence"></dl>
            </section>
          </div>

          <section class="read-card">
            <div class="read-card-head">
              <h3>最近动态</h3>
              <button class="link-btn" type="button" data-drawer-goto="activity">查看全部</button>
            </div>
            <ul class="read-activity" id="readActivity"></ul>
          </section>
        </div>

        <!-- 编辑态：保留完整字段，低频项折叠 -->
        <div class="drawer-edit-overview" id="drawerEditOverview">
      <div class="cf-errsum task-errsum" id="taskErrSum" role="alert" hidden>
        <span class="cf-ei" aria-hidden="true">!</span>
        <div>
          <b id="taskErrTitle">还有 1 处需要处理</b>
          <div class="cf-errlinks" id="taskErrLinks"></div>
        </div>
      </div>
      <!-- 标题：最高优先级字段 -->
      <div class="title-wrap" id="fTitle">
        <div class="title-row">
          <label class="sr-only" for="iTitle">工作项标题</label>
          <input class="title-input" id="iTitle" type="text" maxlength="60" placeholder="一句话说清要做什么，例如：重构权限校验中间件" autocomplete="off" />
          <span class="req-chip">必填</span>
        </div>
        <div class="title-foot">
          <span class="title-kbd"><span class="kbd">Enter</span> 保存</span>
          <span class="err">请填写工作项标题</span>
          <span class="counter" id="iTitleCount">0/60</span>
        </div>
      </div>

      <!-- 类型 + 优先级：两个分类动作合成一行 -->
      <div class="classify">
        <span class="seg-label">类型
          <button type="button" class="label-help" id="iItemTypeHelp" aria-label="查看各类型的区别说明" title="各类型的区别"></button>
        </span>
        <div class="type-group" id="typeGroup" role="group" aria-label="工作项类型">
          <button class="type-btn" type="button" data-type="task" aria-pressed="true">
            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4.4" y="3.8" width="11.2" height="12.8" rx="2"/><path d="M7.6 3.8V2.6h4.8v1.2M7.4 8.2h5.2M7.4 11.2h3.6"/></svg>任务
          </button>
          <button class="type-btn" type="button" data-type="story" aria-pressed="false">
            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5.2 3.4h9.6v13.2L10 13.6l-4.8 3z"/></svg>用户故事
          </button>
          <button class="type-btn" type="button" data-type="bug" aria-pressed="false">
            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10.6" r="4.6"/><path d="M10 6V3.4M6.2 7.6 4.4 5.8M13.8 7.6l1.8-1.8M5.4 10.6H2.8M17.2 10.6h-2.6M6.2 13.6l-1.8 1.8M13.8 13.6l1.8 1.8"/></svg>缺陷
          </button>
          <button class="type-btn" type="button" data-type="epic" aria-pressed="false">
            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3 3.6 6.4 10 9.8l6.4-3.4z"/><path d="m3.6 10 6.4 3.4L16.4 10"/><path d="m3.6 13.4 6.4 3.4 6.4-3.4"/></svg>史诗
          </button>
        </div>
        <select id="iItemType" hidden>
          <option value="task">任务</option>
          <option value="story">用户故事</option>
          <option value="bug">缺陷</option>
          <option value="epic">史诗</option>
        </select>
        <span class="vdiv" aria-hidden="true"></span>
        <span class="seg-label">优先级</span>
        <div class="pri-group" id="segPri" role="group" aria-label="优先级"></div>
      </div>

      <!-- 归属与分配：高亮信息条 -->
      <div class="ctx" aria-label="归属与分配">
        <div class="ctx-item">
          <label class="ctx-label" for="iReq">所属项目 <span class="auto" id="autoProject" hidden>自动</span></label>
          <select id="iReq" title="工作项可暂不归属项目；需求文档、测试用例与测试计划必须归属项目"></select>
          <span class="hint" id="iReqHint" hidden></span>
        </div>
        <div class="ctx-item">
          <label class="ctx-label" for="iOwnerBtn">负责人</label>
          <button type="button" class="people-field is-empty" id="iOwnerBtn" aria-haspopup="dialog" aria-expanded="false"></button>
          <select id="iOwner" hidden></select>
        </div>
        <div class="ctx-item">
          <label class="ctx-label" for="iTestOwnerBtn">测试负责人</label>
          <button type="button" class="people-field is-empty" id="iTestOwnerBtn" aria-haspopup="dialog" aria-expanded="false" title="待测试 / 测试中由测试负责人承接；留空表示待领取"></button>
          <select id="iTestOwner" hidden title="待测试 / 测试中由测试负责人承接；留空表示待领取"></select>
        </div>
        <div class="ctx-item" id="ctxColItem">
          <label class="ctx-label" for="iCol" id="ctxColLabel">新建到</label>
          <select id="iCol" aria-label="新建到哪一列"></select>
        </div>
        <!-- 史诗归属：新建时就要能直接挂，不放进「关联」页签 -->
        <div class="ctx-item" id="ctxEpicItem">
          <div class="ctx-label">
            <label for="iEpic">所属史诗</label>
            <button type="button" class="label-help" id="iEpicHelp" aria-label="查看史诗（Epic）的说明" title="史诗（Epic）是什么"></button>
          </div>
          <select id="iEpic" title="先选项目，候选只列出该项目的史诗"></select>
        </div>
        <!-- 分类挂项目：常驻在归属条，随项目切换重算候选 -->
        <div class="ctx-item ctx-item-wide">
          <div class="ctx-label">分类</div>
          <div class="seg" id="segCat" role="group" aria-label="分类"></div>
          <p class="ctx-path" id="catPathLine" hidden></p>
          <p class="ctx-note" id="catNote" hidden>分类是项目内的归类目录，只影响归类；选它不会改变所属项目。</p>
        </div>
      </div>

      <!-- 主体：内容 / 计划 / 缺陷 / 更多 + 关联 -->
      <div class="task-detail-layout">
        <div class="task-detail-main stack">
          <!-- 内容 / 缺陷信息合并卡：普通工作项=描述+标签；缺陷时同一张卡按「严重度 → 版本/环境 → 复现步骤 → 补充说明」填写 -->
          <section class="drawer-card" id="fContentCard">
            <div class="drawer-card-head"><h3 id="fContentTitle">内容</h3></div>
            <!-- 缺陷字段：仅类型=缺陷时显示，与补充说明同卡，不再被计划/依赖隔开 -->
            <div id="fDefect" hidden style="margin-bottom:11px">
              <div class="field" id="fSeverity">
                <div class="field-label">严重度 <span class="req">*</span></div>
                <div class="sev-grid" id="sevGrid" role="group" aria-label="严重度" tabindex="-1">
                  <button class="sev" type="button" data-sev="blocker"><i></i>致命</button>
                  <button class="sev" type="button" data-sev="critical"><i></i>严重</button>
                  <button class="sev" type="button" data-sev="major"><i></i>一般</button>
                  <button class="sev" type="button" data-sev="minor"><i></i>轻微</button>
                </div>
                <select id="iSeverity" hidden>
                  <option value="">请选择</option>
                  <option value="blocker">致命</option>
                  <option value="critical">严重</option>
                  <option value="major">一般</option>
                  <option value="minor">轻微</option>
                </select>
                <span class="err">缺陷必须选择严重度</span>
              </div>
              <div class="form-grid" style="margin-top:11px">
                <div class="field">
                  <label class="field-label" for="iFoundVersion">发现版本</label>
                  <select id="iFoundVersion"></select>
                </div>
                <div class="field">
                  <label class="field-label" for="iEnvironment">发现环境</label>
                  <input id="iEnvironment" type="text" maxlength="120" placeholder="浏览器 / 系统 / 环境" autocomplete="off" />
                </div>
              </div>
              <div class="field" style="margin-top:11px">
                <label class="field-label" for="iReproSteps">复现步骤</label>
                <textarea id="iReproSteps" maxlength="2000" placeholder="1. 进入…&#10;2. 点击…&#10;3. 期望…实际…" style="min-height:76px"></textarea>
              </div>
              <div class="field" id="fRegression" hidden style="margin-top:11px">
                <label class="field-label" for="iRegression">回归状态</label>
                <select id="iRegression">
                  <option value="">未开始</option>
                  <option value="pending">待回归</option>
                  <option value="passed">回归通过</option>
                  <option value="failed">回归失败</option>
                </select>
                <span class="hint">随状态流转自动更新回归结果</span>
              </div>
            </div>
            <div class="field" id="fDescField">
              <label class="field-label" id="fDescLabel">描述</label>
              <div id="iDesc" style="min-height:120px"></div>
              <span class="hint" id="fDescHint" hidden>补充背景、期望结果与影响范围；复现步骤已在上方单独记录</span>
            </div>
            <div class="field" style="margin-top:11px">
              <div class="field-label"><label for="iTags">标签</label></div>
              <div class="tag-input-wrap" id="tagWrap">
                <input id="iTags" type="text" maxlength="16" placeholder="添加标签…" autocomplete="off" list="tagOptions" aria-label="添加标签" />
              </div>
              <datalist id="tagOptions"></datalist>
            </div>
          </section>

          <section class="drawer-card">
            <div class="drawer-card-head"><h3>计划</h3></div>
            <div class="date-row">
              <div class="field">
                <label class="field-label" for="iStart">开始日期</label>
                <input id="iStart" type="date" />
              </div>
              <div class="date-arrow" aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h12M11.6 5.6 16 10l-4.4 4.4"/></svg>
              </div>
              <div class="field">
                <label class="field-label" for="iDue">截止日期</label>
                <input id="iDue" type="date" />
              </div>
            </div>
            <div class="quick-row" id="segStart" role="group" aria-label="开始日期快捷">
              <span class="hint-inline">开始快捷</span>
              <button class="chip" type="button" data-start="0">今天</button>
              <button class="chip ghost" type="button" data-start="">清空</button>
            </div>
            <div class="quick-row" id="segDue" role="group" aria-label="截止日期快捷">
              <span class="hint-inline">截止快捷</span>
              <button class="chip" type="button" data-due="0">今天</button>
              <button class="chip" type="button" data-due="1">明天</button>
              <button class="chip" type="button" data-due="fri">本周五</button>
              <button class="chip" type="button" data-due="mon">下周一</button>
              <button class="chip ghost" type="button" data-due="clear">清空</button>
              <span class="due-note" id="dueNote"></span>
            </div>
            <div class="form-grid" style="margin-top:11px">
              <div class="field">
                <label class="field-label" for="iEstimate">预计耗时 <span class="foot-note">可选</span></label>
                <div class="est-wrap">
                  <input id="iEstimate" type="number" min="0" max="168" step="0.5" placeholder="例如 4" />
                  <span class="est-unit">小时</span>
                </div>
              </div>
              <div class="field">
                <label class="field-label" for="iTestEstimate">测试预估 <span class="foot-note">可选</span></label>
                <div class="est-wrap">
                  <input id="iTestEstimate" type="number" min="0" max="168" step="0.5" placeholder="例如 2" />
                  <span class="est-unit">小时</span>
                </div>
                <span class="hint">不填按 0 计</span>
              </div>
              <div class="field">
                <div class="field-label">节点</div>
                <label class="row row-gap" style="gap:8px;height:32px">
                  <input type="checkbox" class="cbx" id="iMilestone" />
                  <span class="toolbar-meta is-strong">里程碑（单日节点）</span>
                </label>
                <span class="hint">甘特图显示为菱形，不占工期</span>
              </div>
            </div>

            <!-- 进度与投入：编辑已有工作项时展示 -->
            <div class="drawer-edit-block" id="fProgress" hidden>
              <div class="form-grid" style="margin-top:12px">
                <div class="field">
                  <div class="field-label">实际投入<button class="caliber-mark" type="button" data-caliber-help="drawer.actual" aria-label="查看实际投入口径" title="查看实际投入口径">?</button></div>
                  <div class="est-actual" id="iActual">—</div>
                  <div class="work-row" style="gap:8px">
                    <button class="btn sm" type="button" id="btnActualAdd" title="手工补记一条实际工时（忘开表、加班等）">
                      <span data-icon="plus"></span>&nbsp;补记
                    </button>
                  </div>
                </div>
                <div class="field">
                  <label class="field-label" for="iProg">当前进度</label>
                  <div class="progress" id="progWrap">
                    <input id="iProg" type="range" min="0" max="100" step="5" value="0" aria-label="当前进度百分比" />
                    <span class="pv" id="progVal">0%</span>
                  </div>
                  <span class="hint" id="progHint"></span>
                </div>
              </div>
              <div class="seg mini" id="segProg" style="margin-top:8px">
                <button type="button" data-prog="0">0</button>
                <button type="button" data-prog="25">25</button>
                <button type="button" data-prog="50">50</button>
                <button type="button" data-prog="75">75</button>
                <button type="button" data-prog="100">100</button>
              </div>
              <div class="field" style="margin-top:10px">
                <label class="field-label" for="iNote">进度备注</label>
                <input id="iNote" type="text" maxlength="80" placeholder="本次推进到哪一步、卡点在哪里…" autocomplete="off" />
              </div>
            </div>

            <!-- 测试窗口：提测 / 开始 / 结束三个时点自动记录 -->
            <div class="drawer-edit-block" id="fTestWindow" hidden>
              <div class="form-grid test-window-grid" style="margin-top:12px">
                <div class="field">
                  <div class="field-label">提测时间</div>
                  <div class="est-actual" id="iTestRequested">—</div>
                </div>
                <div class="field">
                  <div class="field-label">开始测试</div>
                  <div class="est-actual" id="iTestStart">—</div>
                </div>
                <div class="field">
                  <div class="field-label">结束测试</div>
                  <div class="est-actual" id="iTestEnd">—</div>
                </div>
              </div>
              <span class="hint">状态进入待测试 / 测试中时自动记录，通过或退回时结束窗口</span>
            </div>
          </section>

          <!-- 依赖关系：与甘特图共用同一张依赖表；详情里即时保存 -->
          <section class="drawer-card dep-card" id="fDeps" aria-label="依赖关系">
            <div class="drawer-card-head">
              <h3>依赖关系</h3>
              <span class="dep-count" id="depCount" hidden></span>
              <span class="foot-note" id="depScopeNote">影响甘特连线，不自动改日期</span>
              <button class="btn sm dep-inline-close" type="button" id="btnDepInlineClose" hidden>收起</button>
            </div>
            <div class="dep-body">
              <div class="dep-alert" id="depAlert" hidden>
                <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.4 17 16H3z"/><path d="M10 8v3.4M10 13.9h.01"/></svg>
                <span id="depAlertText"></span>
              </div>

              <div class="dep-group">
                <div class="dep-group-head">
                  <span class="dep-group-title">
                    <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 10H4M8.4 5.6 4 10l4.4 4.4"/></svg>
                    前置任务
                  </span>
                  <span class="dep-group-hint">完成这些后才开始当前工作项</span>
                  <button class="btn sm add dep-add" type="button" id="btnDepAddPred">
                    <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M10 4.4v11.2M4.4 10h11.2"/></svg>
                    添加
                  </button>
                </div>
                <div class="dep-list" id="depPredList"></div>
              </div>

              <div class="dep-group">
                <div class="dep-group-head">
                  <span class="dep-group-title">
                    <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10h12M11.6 5.6 16 10l-4.4 4.4"/></svg>
                    后置任务
                  </span>
                  <span class="dep-group-hint">当前工作项完成后再推进</span>
                  <button class="btn sm add dep-add" type="button" id="btnDepAddSucc">
                    <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M10 4.4v11.2M4.4 10h11.2"/></svg>
                    添加
                  </button>
                </div>
                <div class="dep-list" id="depSuccList"></div>
              </div>

              <div class="dep-picker" id="depPicker" hidden>
                <div class="dep-picker-head">
                  <span id="depPickerTitle">添加前置任务</span>
                  <button class="icon-btn sm" type="button" id="depPickerClose" aria-label="关闭选择">
                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
                  </button>
                </div>
                <input class="input dep-search" id="iDepSearch" type="text" maxlength="60" autocomplete="off" placeholder="搜索工作项标题或所属项目…" aria-label="搜索要添加为依赖的工作项" />
                <div class="dep-picker-list" id="depPickerList" aria-live="polite"></div>
                <div class="dep-create" id="depCreate">
                  <button class="dep-create-trigger" type="button" id="btnDepCreate">
                    <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M10 4.4v11.2M4.4 10h11.2"/></svg>
                    <span id="depCreateTriggerText">新建工作项并关联</span>
                  </button>
                  <div class="dep-create-form" id="depCreateForm" hidden>
                    <div class="dep-field dep-field-wide">
                      <label class="dep-field-k" for="depNewTitle">标题 <span class="req">*</span></label>
                      <input class="input" id="depNewTitle" type="text" maxlength="60" autocomplete="off" placeholder="例如：补充对账异常告警" />
                    </div>
                    <div class="dep-create-grid">
                      <div class="dep-field">
                        <label class="dep-field-k" for="depNewType">类型</label>
                        <select class="input" id="depNewType">
                          <option value="task">任务</option>
                          <option value="story">故事</option>
                          <option value="bug">缺陷</option>
                        </select>
                      </div>
                      <div class="dep-field" id="depNewSeverityField" hidden>
                        <label class="dep-field-k" for="depNewSeverity">严重度 <span class="req">*</span></label>
                        <select class="input" id="depNewSeverity">
                          <option value="blocker">致命</option>
                          <option value="critical">严重</option>
                          <option value="major" selected>一般</option>
                          <option value="minor">轻微</option>
                        </select>
                      </div>
                      <div class="dep-field">
                        <label class="dep-field-k" for="depNewOwnerBtn">负责人</label>
                        <button type="button" class="people-field is-empty" id="depNewOwnerBtn" aria-haspopup="dialog" aria-expanded="false"></button>
                        <select class="input" id="depNewOwner" hidden></select>
                      </div>
                      <div class="dep-field">
                        <label class="dep-field-k" for="depNewDue">截止</label>
                        <input class="input" id="depNewDue" type="date" />
                      </div>
                    </div>
                    <div class="dep-create-foot">
                      <span class="dep-create-hint" id="depCreateHint" aria-live="polite"></span>
                      <button class="btn sm" type="button" id="btnDepCreateCancel">取消</button>
                      <button class="btn sm primary" type="button" id="btnDepCreateOk">创建并关联</button>
                    </div>
                  </div>
                </div>
                <div class="dep-picker-foot">只列出你有权限查看的工作项；只读项目不可选。找不到就先新建一个，建好立即建立依赖。</div>
              </div>

              <div class="dep-foot" id="depFoot"></div>
            </div>
          </section>

          <!-- 新建态没有页签：关联与依赖的同一份 DOM 借住到这里，编辑态再搬回各自页签 -->
          <details class="drawer-more" id="createExtras" hidden>
            <summary>
              <span>关联与依赖</span>
              <span class="foot-note" id="createExtrasSummary">· 未设置</span>
              <span class="caret"><svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8l4 4 4-4"/></svg></span>
            </summary>
            <div class="drawer-more-body" id="createExtrasBody"></div>
          </details>

          <!-- 低频设置收进折叠区 -->
          <details class="drawer-more drawer-settings" id="drawerMore">
            <summary>
              <span>更多设置</span>
              <span class="foot-note" id="drawerMoreSummary">· 未设置</span>
              <span class="caret"><svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8l4 4 4-4"/></svg></span>
            </summary>
            <div class="drawer-more-body drawer-settings-body" id="drawerMoreBody">
              <div class="field">
                <div class="field-label">循环</div>
                <div class="seg grid4" id="segRecur"></div>
              </div>
              <div class="field">
                <label class="field-label" for="iRemindTarget">提醒谁</label>
                <select id="iRemindTarget">
                  <option value="owner">仅负责人</option>
                  <option value="owner+admin">负责人 + 空间主</option>
                </select>
              </div>
              <div class="field">
                <label class="field-label" for="iRemind">提醒时间</label>
                <input id="iRemind" type="datetime-local" />
              </div>
              <div class="field">
                <div class="field-label">阻塞 / 卡点</div>
                <div class="blocked-row">
                  <label class="sw sw-warn"><input type="checkbox" id="iBlocked" /> 被阻塞</label>
                  <input id="iBlockedReason" class="input" type="text" maxlength="120" placeholder="等谁 / 等什么 / 预计何时解除" disabled />
                </div>
              </div>
              <div class="field span2">
                <span class="hint">被阻塞的卡片显示橙色条纹，可在「更多筛选 → 仅看被阻塞」集中查看</span>
              </div>
            </div>
          </details>

          <!-- 检查清单 -->
          <div class="drawer-sect collapsed" id="fSubtasks" hidden>
            <div class="drawer-sect-head" role="button" tabindex="0" aria-expanded="false">
              <h3>检查清单</h3><span class="cnt" id="subCount"></span>
              <span class="caret"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8l4 4 4-4"/></svg></span>
            </div>
            <div class="drawer-sect-body">
              <p class="sub-hint" id="subHint" hidden></p>
              <div class="sub-list" id="subList"></div>
              <p class="sub-live" id="subLive" aria-live="polite"></p>
              <input id="iSubNew" class="input" type="text" maxlength="60" placeholder="添加一项，回车确认" autocomplete="off" style="margin-top:8px" />
            </div>
          </div>

          <!-- 附件 -->
          <div class="drawer-sect collapsed" id="fAttach" hidden>
            <div class="drawer-sect-head" role="button" tabindex="0" aria-expanded="false">
              <h3>附件</h3><span class="cnt" id="attachCount"></span>
              <span class="caret"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8l4 4 4-4"/></svg></span>
            </div>
            <div class="drawer-sect-body">
              <div class="attach-list" id="attachList"></div>
              <div class="att-chips" id="attachPendingChips" hidden></div>
              <div class="row row-gap" style="margin-top:8px">
                <button class="btn sm" type="button" id="btnAttach">上传文件（可多选 / 拖入 / 粘贴截图）</button>
                <span class="foot-note">支持 <span data-file-types>jpg/png/gif/webp/pdf/txt/md/html/zip/7z/rar/xlsx/xls/doc/docx/ppt/pptx</span> · 单个 ≤<span data-file-max>50MB</span></span>
                <input type="file" id="iAttachFile" hidden multiple />
              </div>
              <p class="sub-hint">复现步骤 / 环境 / 备注等输入框里粘贴截图，也会作为附件上传。</p>
            </div>
          </div>

          <!-- 工时 -->
          <div class="drawer-sect collapsed" id="fWork" hidden>
            <div class="drawer-sect-head" role="button" tabindex="0" aria-expanded="false">
              <h3>工时</h3>
              <span class="caret"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8l4 4 4-4"/></svg></span>
            </div>
            <div class="drawer-sect-body">
              <div class="work-row">
                <span class="work-val" id="workVal">—</span>
                <button class="btn sm" type="button" id="btnTimer">开始计时</button>
                <button class="btn sm ghost" type="button" id="btnTimerAdd" title="手工补记一条实际工时（忘开表、加班等）">
                  <span data-icon="plus"></span>&nbsp;补记
                </button>
              </div>
              <!-- 补记在工时区内联展开：不再在任务抽屉上再叠一层弹框 -->
              <div class="wl-add" id="dlgTimeAdd" hidden>
                <div class="wl-add-head">
                  <b>补记工时</b>
                  <span class="wl-add-hint">补记不经过工作时段裁剪，直接计入工作项与报表；可在下方记录列表删除或作废。</span>
                  <button class="icon-btn sm" type="button" id="dlgTimeAddCancel" aria-label="收起补记工时">
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
                  </button>
                </div>
                <div class="wl-add-grid">
                  <div class="field span2">
                    <span class="field-label">计入项目</span>
                    <div class="time-attr" id="iTimeProject"></div>
                  </div>
                  <label class="field"><span class="field-label">成员</span><select id="iTimeUser"></select></label>
                  <label class="field"><span class="field-label">日期</span><input id="iTimeDate" type="date" /></label>
                  <label class="field"><span class="field-label">时长（小时）</span><input id="iTimeHours" type="number" min="0.5" max="24" step="0.5" placeholder="例如 1.5" /></label>
                  <label class="field"><span class="field-label">备注（选填）</span><input id="iTimeNote" type="text" maxlength="200" placeholder="例如 联调支持" /></label>
                </div>
                <div class="wl-add-foot">
                  <span class="grow"></span>
                  <button class="btn sm" type="button" data-time-add-cancel>取消</button>
                  <button class="btn sm primary" type="button" id="dlgTimeAddOk">保存</button>
                </div>
              </div>
              <div class="work-log" id="workLogList"></div>
            </div>
          </div>

          <!-- 时间线 -->
          <div class="drawer-sect collapsed" id="fTimeline" hidden>
            <div class="drawer-sect-head" role="button" tabindex="0" aria-expanded="false">
              <h3>操作时间线</h3>
              <span class="caret"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8l4 4 4-4"/></svg></span>
            </div>
            <div class="drawer-sect-body">
              <div class="tl-tools"><button class="link-btn" type="button" id="tlExportBtn">导出 CSV</button></div>
              <div class="timeline" id="timelineBox"></div>
            </div>
          </div>
        </div>

        <aside class="task-detail-side">
          <section class="source-card" id="drawerSource" hidden aria-live="polite">
            <div class="source-head">
              <span class="source-badge">来自需求池</span>
              <button class="link-btn" type="button" id="drawerSourceRemove">移除关联</button>
            </div>
            <h4 id="drawerSourceTitle"></h4>
            <div class="source-meta" id="drawerSourceMeta"></div>
            <div class="source-auto">
              <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.2v13.6M3.2 10h13.6"/></svg>
              <span>已自动带出：所属项目</span>
            </div>
          </section>

          <section class="drawer-card" id="assocEditBox">
            <div class="drawer-card-head"><h3>关联</h3></div>
            <div class="field">
              <div class="field-label">
                <label for="iVersionTrigger">计划版本</label>
                <button type="button" class="label-help" id="iVersionHelp" aria-label="查看版本与首版/迭代的区分逻辑" title="版本与首版/迭代怎么区分"></button>
              </div>
              <button class="version-multi-trigger" type="button" id="iVersionTrigger" aria-haspopup="dialog" aria-disabled="true" disabled>
                <span class="version-multi-txt is-empty" id="iVersionTxt">计划版本加载中…</span>
              </button>
              <select id="iVersion" multiple hidden aria-hidden="true" tabindex="-1"></select>
              <span class="hint" id="iVersionHint">全部取消即「待规划」；关联不代表实际交付</span>
              <span class="hint" id="iDemandTarget" aria-live="polite"></span>
            </div>
            <div class="field" id="fVersionChangeReason" hidden>
              <label class="field-label" for="iVersionChangeReason">版本调整理由 <span class="req">*</span></label>
              <textarea id="iVersionChangeReason" class="textarea" rows="2" maxlength="500" placeholder="说明移出、替换版本或偏离需求目标的原因"></textarea>
            </div>
            <div class="field">
              <div class="field-label">
                <label for="iDemand">关联需求</label>
                <button type="button" class="label-link" id="iDemandView" hidden>查看</button>
              </div>
              <select id="iDemand"></select>
              <span class="hint" id="iDemandHint">先选项目；未选项目时会自动带出需求所属项目。已关闭、已完成需求不作为新关联候选。</span>
            </div>
            <details class="assoc-more" id="assocMore">
              <summary>
                <span>更多关联</span>
                <span class="foot-note" id="assocMoreSummary">分支 / 文档</span>
                <span class="caret"><svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8l4 4 4-4"/></svg></span>
              </summary>
              <div class="assoc-more-body">
                <div class="field">
                  <div class="field-label">
                    <label for="iBranch">所属分支</label>
                    <button type="button" class="label-link" id="iBranchNew" hidden>新建分支</button>
                  </div>
                  <select id="iBranch"></select>
                  <span class="hint" id="iBranchHint">找不到合适的分支？点「新建分支」就地创建，建好自动选中，保存后生效。</span>
                </div>
                <div class="field">
                  <div class="field-label">
                    <label for="iReqDocPicker">关联文档</label>
                    <button type="button" class="label-link" id="iReqDocView" hidden>查看</button>
                  </div>
                  <button type="button" class="search-trigger" id="iReqDocPicker" aria-haspopup="dialog" aria-expanded="false">
                    <span class="search-trigger-text placeholder" id="iReqDocPickerText">搜索并选择文档</span>
                    <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8l4 4 4-4"/></svg>
                  </button>
                  <select id="iReqDoc" hidden tabindex="-1" aria-hidden="true"></select>
                  <span class="hint" id="iReqDocHint">可搜索全部可见文档。</span>
                </div>
              </div>
            </details>
          </section>

          <!-- 生产发布事实：有正式记录或人工标记时才出现，避免占用首屏 -->
          <section class="drawer-card" id="taskPublication" hidden>
            <div class="drawer-card-head"><h3>生产发布事实</h3><span id="taskPublishedBadge"></span></div>
            <p class="hint" id="taskPublicationInfo"></p>
            <div id="taskReleaseRecords" aria-live="polite"></div>
          </section>

          <!-- 评论 / 讨论（N-6） -->
          <div class="drawer-sect" id="fComments" hidden>
            <div class="drawer-sect-head" role="button" tabindex="0" aria-expanded="true">
              <h3>评论</h3><span class="cnt" id="commentCount"></span>
              <button class="cmtai-summary-btn" type="button" id="taskCommentAiBtn" data-ca-act="summary" data-tip="AI 总结评论" aria-label="AI 总结评论" hidden><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/></svg></button>
              <span class="caret"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8l4 4 4-4"/></svg></span>
            </div>
            <div class="drawer-sect-body">
              <div class="cmtai-slot" id="taskCommentAiCard" hidden></div>
              <div class="comment-list" id="commentList"></div>
              <div class="comment-form">
                <div class="comment-compose">
                  <textarea id="iComment" maxlength="2000" placeholder="写下讨论、结论或卡点…（@ 提及成员，@AI助手 可让它设提醒；Ctrl/⌘ + Enter 发送）"></textarea>
                  <div class="comment-note-hint" id="commentNoteHint" hidden>
                    <span class="cnh-text" id="commentNoteHintText"></span>
                    <button type="button" class="cnh-x" id="commentNoteHintCancel">取消</button>
                  </div>
                  <div class="comment-attach-chips" id="commentAttachChips" hidden></div>
                  <div class="comment-compose-actions">
                    <button class="btn sm soft" type="button" id="btnCommentAttach" data-file-max-title="添加附件（图片、PDF、Office、txt、md、压缩包，单个 ≤{size}）" title="添加附件（图片、PDF、Office、txt、md、压缩包，单个 ≤50MB）">
                      <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12.6 6.4 7.2 11.8a2.2 2.2 0 0 0 3.1 3.1l5.4-5.4a3.8 3.8 0 0 0-5.4-5.4L4.8 9.6a5.4 5.4 0 0 0 7.6 7.6l3.4-3.4"/></svg>
                      附件
                    </button>
                    <span class="comment-attach-tip" id="commentAttachTip"></span>
                    <input type="file" id="iCommentFiles" multiple hidden
                           accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.md,.html,.htm,.zip,.7z,.rar,.doc,.docx,.xls,.xlsx,.ppt,.pptx" data-attach-accept>
                    <span class="spacer"></span>
                    <button class="btn primary" type="button" id="btnCommentSend">发送</button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="after-create" id="afterCreateNote">
            <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="7.4"/><path d="M10 9.2v4M10 6.6h.01"/></svg>
            <div><b>新建后可继续补充</b><span>检查项、附件、工时、评论与操作时间线在详情里，不再占用创建流程。</span></div>
          </div>
        </aside>
      </div>
        </div>
      </div>

      <!-- 执行 / 关联 / 动态由脚本把既有区块搬入，保证控件与事件绑定不变 -->
      <div class="drawer-pane" data-drawer-pane="exec" hidden id="paneExec"></div>
      <div class="drawer-pane" data-drawer-pane="rel" hidden id="paneRel">
        <div class="stack">
          <!-- 阅读态：归属与关联摘要 -->
          <section class="read-card" id="readAssocCard">
            <div class="read-card-head">
              <h3>计划与归属</h3>
              <span class="foot-note">关联需求或文档会同步项目</span>
            </div>
            <dl class="read-evidence" id="readAssoc"></dl>
          </section>
        </div>
      </div>
      <div class="drawer-pane" data-drawer-pane="activity" hidden id="paneActivity"></div>
    </div>

    <div class="drawer-foot">
      <button class="ds-status foot-status" type="button" id="btnFootStatus" hidden aria-haspopup="menu" title="切换工作项状态">
        <i id="footStatusDot"></i><span id="footStatusName">—</span>
        <svg width="11" height="11" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8l4 4 4-4"/></svg>
      </button>
      <button class="btn sm" type="button" id="btnFootWatch" hidden aria-pressed="false">
        <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.2a4.6 4.6 0 0 1 4.6 4.6c0 3.4 1.1 4.6 1.1 4.6H4.3s1.1-1.2 1.1-4.6A4.6 4.6 0 0 1 10 3.2z"/><path d="M8.4 15.2a1.8 1.8 0 0 0 3.2 0"/></svg>
        <span id="footWatchLabel">关注</span>
      </button>
      <span class="foot-sp" aria-hidden="true"></span>
      <span class="hint" id="taskFormHint">保存后可拖动卡片调整状态与顺序</span>
      <button class="btn" type="button" id="btnCancelItem" hidden>取消工作项…</button>
      <button class="btn" type="button" id="btnRestoreItem" hidden>恢复工作项…</button>
      <button class="btn danger" type="button" id="btnDeleteTask" hidden>删除</button>
      <button class="btn" type="button" id="btnCancelTask">取消</button>
      <button class="btn" type="submit" id="btnSaveTaskAgain" hidden>保存并再建一条</button>
      <button class="btn" type="submit" id="btnSaveTaskContinue" hidden title="保存后留在当前工作项，继续补充评论、检查项或时间">保存并继续</button>
      <button class="btn primary" type="submit" id="btnSaveTask">保存</button>
    </div>
  </form>
</div>
`;
