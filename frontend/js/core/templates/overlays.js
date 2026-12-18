/* core/templates/overlays · 弹窗层与全局浮层的结构模板（从 index.html 拆出）
   包含空间/视图/成员/确认/搜索等弹窗，以及通知气泡、退出全屏与 toast 容器。
   纯 HTML 字符串；由 core/templates/index.js 在 core/dom.js 求值前注入。 */

export var OVERLAYS_HTML = `<!-- ==================== 弹窗层 ==================== -->

<!-- 新建共享空间 -->
<div class="modal-layer" id="dlgWsCreate" role="dialog" aria-modal="true" aria-labelledby="dlgWsCreateTitle">
  <form class="sheet xs" id="dlgWsCreateForm" novalidate>
    <div class="sheet-head">
      <div style="flex:1 1 auto;min-width:0">
        <h2 id="dlgWsCreateTitle">新建共享空间</h2>
        <div class="desc">创建后生成邀请链接发给同事，对方确认后即可一起维护</div>
      </div>
      <button class="icon-btn sm" type="button" id="dlgWsCreateX" aria-label="关闭">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
      </button>
    </div>
    <div class="sheet-body">
      <div class="field" id="fDlgWsName">
        <label for="dlgWsName">空间名称 <span class="req">*</span></label>
        <input id="dlgWsName" type="text" maxlength="20" placeholder="例如：项目组看板" autocomplete="off" />
        <span class="err">请填写空间名称</span>
      </div>
    </div>
    <div class="sheet-foot">
      <span class="hint"></span>
      <button class="btn" type="button" id="dlgWsCreateCancel">取消</button>
      <button class="btn primary" type="submit" id="dlgWsCreateOk">新建空间</button>
    </div>
  </form>
</div>

<!-- 保存视图命名 -->
<div class="modal-layer" id="dlgViewName" role="dialog" aria-modal="true" aria-labelledby="dlgViewNameTitle">
  <form class="sheet xs" id="dlgViewNameForm" novalidate>
    <div class="sheet-head">
      <div style="flex:1 1 auto;min-width:0">
        <h2 id="dlgViewNameTitle">保存为视图</h2>
        <div class="desc">保存当前全部筛选条件，可跨设备应用</div>
      </div>
      <button class="icon-btn sm" type="button" id="dlgViewNameX" aria-label="关闭">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
      </button>
    </div>
    <div class="sheet-body">
      <div class="field" id="fDlgViewName">
        <label for="dlgViewInput">视图名称 <span class="req">*</span></label>
        <input id="dlgViewInput" type="text" maxlength="20" placeholder="例如：我的 P0、本周待交付" autocomplete="off" />
        <span class="err">请填写视图名称</span>
      </div>
    </div>
    <div class="sheet-foot">
      <span class="hint"></span>
      <button class="btn" type="button" id="dlgViewNameCancel">取消</button>
      <button class="btn primary" type="submit" id="dlgViewNameOk">保存视图</button>
    </div>
  </form>
</div>

<!-- 删除空间（输入名称确认） -->
<div class="modal-layer" id="dlgWsDelete" role="dialog" aria-modal="true" aria-labelledby="dlgWsDeleteTitle">
  <form class="sheet xs" id="dlgWsDeleteForm" novalidate>
    <div class="sheet-head">
      <div style="flex:1 1 auto;min-width:0">
        <h2 id="dlgWsDeleteTitle">删除空间</h2>
        <div class="desc danger">空间内的全部工作项、项目、附件将一并删除，不可恢复</div>
      </div>
      <button class="icon-btn sm" type="button" id="dlgWsDeleteX" aria-label="关闭">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
      </button>
    </div>
    <div class="sheet-body">
      <div class="field" id="fDlgWsDelete">
        <label for="dlgWsDeleteInput">请输入空间名称 <b id="dlgWsDeleteName" style="color:var(--danger-fg)"></b> 以确认</label>
        <input id="dlgWsDeleteInput" type="text" maxlength="20" autocomplete="off" />
        <span class="err">名称不一致</span>
      </div>
    </div>
    <div class="sheet-foot">
      <span class="hint"></span>
      <button class="btn" type="button" id="dlgWsDeleteCancel">取消</button>
      <button class="btn danger-solid" type="submit" id="dlgWsDeleteOk" disabled>彻底删除</button>
    </div>
  </form>
</div>

<!-- 生成邀请链接：先选项目权限（未选即加入后不可见，后续可调） -->
<div class="modal-layer" id="dlgInviteCreate" role="dialog" aria-modal="true" aria-labelledby="dlgInviteCreateTitle">
  <div class="sheet sm grant-sheet">
    <div class="sheet-head">
      <div style="flex:1 1 auto;min-width:0">
        <h2 id="dlgInviteCreateTitle">添加成员</h2>
        <div class="desc">生成链接后发给同事，对方确认即可加入。填写受邀邮箱可定向邀请，无账号同事可自助注册。</div>
      </div>
      <button class="icon-btn sm" type="button" id="dlgInviteCreateX" aria-label="关闭">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
      </button>
    </div>
    <div class="sheet-body">
      <div class="field" id="fInviteTargetEmail">
        <label for="inviteTargetEmail">受邀邮箱 <span class="hint">（选填）</span></label>
        <input id="inviteTargetEmail" type="email" maxlength="254" placeholder="填写后仅该邮箱可使用，无账号可自助注册" autocomplete="off" />
        <span class="err">邮箱格式不正确</span>
      </div>
      <div class="grant-tip">新成员默认不参与任何项目；下面选择「可参与 / 可测试 / 只读」后，对方加入即可看到对应项目。项目角色仅用于展示，可加入后再设置，不影响权限。</div>
      <div class="grant-list" id="inviteGrantList"><div class="foot-note">加载中…</div></div>
      <div class="grant-summary" id="inviteGrantSummary"></div>
    </div>
    <div class="sheet-foot">
      <span class="hint" id="inviteTypeHint">链接 7 天有效，可多人使用，也可随时撤销</span>
      <button class="btn" type="button" id="dlgInviteCreateCancel">取消</button>
      <button class="btn primary" type="button" id="dlgInviteCreateOk">生成并复制链接</button>
    </div>
  </div>
</div>

<!-- 成员行「分配项目」：一次保存该成员在本空间全部项目的权限 -->
<div class="modal-layer" id="dlgMemberGrants" role="dialog" aria-modal="true" aria-labelledby="dlgMemberGrantsTitle">
  <div class="sheet sm grant-sheet">
    <div class="sheet-head">
      <div style="flex:1 1 auto;min-width:0">
        <h2 id="dlgMemberGrantsTitle">分配项目</h2>
        <div class="desc" id="dlgMemberGrantsDesc">未选择「可参与 / 可测试 / 只读」的项目，该成员看不到。</div>
      </div>
      <button class="icon-btn sm" type="button" id="dlgMemberGrantsX" aria-label="关闭">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
      </button>
    </div>
    <div class="sheet-body">
      <div class="grant-list" id="memberGrantList"><div class="foot-note">加载中…</div></div>
      <div class="grant-summary" id="memberGrantSummary"></div>
    </div>
    <div class="sheet-foot">
      <span class="hint">保存后立即生效</span>
      <button class="btn" type="button" id="dlgMemberGrantsCancel">取消</button>
      <button class="btn primary" type="button" id="dlgMemberGrantsOk">保存</button>
    </div>
  </div>
</div>

<!-- 管理员重置密码 -->
<div class="modal-layer" id="dlgUserPwd" role="dialog" aria-modal="true" aria-labelledby="dlgUserPwdTitle">
  <form class="sheet xs" id="dlgUserPwdForm" novalidate>
    <div class="sheet-head">
      <div style="flex:1 1 auto;min-width:0">
        <h2 id="dlgUserPwdTitle">重置密码</h2>
        <div class="desc">为 <b id="dlgUserPwdFor">—</b> 设置新密码（6-64 位）</div>
      </div>
      <button class="icon-btn sm" type="button" id="dlgUserPwdX" aria-label="关闭">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
      </button>
    </div>
    <div class="sheet-body">
      <div class="field" id="fDlgUserPwd">
        <label for="dlgUserPwdInput">新密码 <span class="req">*</span></label>
        <input id="dlgUserPwdInput" type="text" maxlength="64" autocomplete="off" />
        <span class="err">密码至少 6 位</span>
      </div>
    </div>
    <div class="sheet-foot">
      <span class="hint"></span>
      <button class="btn" type="button" id="dlgUserPwdCancel">取消</button>
      <button class="btn primary" type="submit" id="dlgUserPwdOk">重置密码</button>
    </div>
  </form>
</div>

<!-- 管理员编辑账号 -->
<div class="modal-layer" id="dlgUserEdit" role="dialog" aria-modal="true" aria-labelledby="dlgUserEditTitle">
  <form class="sheet xs" id="dlgUserEditForm" novalidate>
    <div class="sheet-head">
      <div style="flex:1 1 auto;min-width:0">
        <h2 id="dlgUserEditTitle">编辑账号</h2>
        <div class="desc">登录名 <b id="dlgUserEditFor">—</b> 创建后不可修改</div>
      </div>
      <button class="icon-btn sm" type="button" id="dlgUserEditX" aria-label="关闭">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
      </button>
    </div>
    <div class="sheet-body">
      <div class="field" id="fDlgUserName">
        <label for="dlgUserName">显示名 <span class="req">*</span></label>
        <input id="dlgUserName" type="text" maxlength="32" autocomplete="off" />
        <span class="err">显示名不能为空</span>
      </div>
      <div class="field" id="fDlgUserEmail">
        <label for="dlgUserEmail">邮箱</label>
        <input id="dlgUserEmail" type="email" maxlength="254" autocomplete="off" placeholder="可留空；填写后可用于登录与邮件通知" />
        <span class="err">邮箱格式不正确</span>
      </div>
      <div class="field" id="fDlgUserRole">
        <label for="dlgUserRole">平台角色</label>
        <select id="dlgUserRole">
          <option value="user">普通账号</option>
          <option value="admin">平台管理员</option>
        </select>
        <span class="hint" id="dlgUserRoleHint">普通账号只能管理自己的数据与参与的空间；平台管理员可管理全部账号与系统设置。</span>
      </div>
    </div>
    <div class="sheet-foot">
      <span class="hint"></span>
      <button class="btn" type="button" id="dlgUserEditCancel">取消</button>
      <button class="btn primary" type="submit" id="dlgUserEditOk">保存</button>
    </div>
  </form>
</div>

<!-- 分支详情抽屉：状态切换 + 时间线 + 关联任务 -->
<div class="drawer-layer" id="branchDrawer" role="dialog" aria-modal="true" aria-labelledby="brDrawerTitle">
  <div class="drawer-scrim" id="branchScrim"></div>
  <div class="drawer br-drawer">
    <div class="drawer-head">
      <h2 id="brDrawerTitle">分支</h2>
      <button class="icon-btn drawer-full-btn" type="button" data-drawer-full="branch" aria-pressed="false" aria-label="放大为全屏" title="放大为全屏">
        <svg class="ic-expand" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.6 3.4h5v5"/><path d="M16.6 3.4 11 9"/><path d="M8.4 16.6h-5v-5"/><path d="M3.4 16.6 9 11"/></svg>
        <svg class="ic-contract" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3.4H3.4V9"/><path d="M3.4 3.4 9 9"/><path d="M11 16.6h5.6V11"/><path d="M16.6 16.6 11 11"/></svg>
      </button>
      <button class="icon-btn" type="button" id="brDrawerClose" aria-label="关闭">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
      </button>
    </div>
    <div class="drawer-body" id="brDrawerBody"></div>
  </div>
</div>

<!-- 周回顾统计下钻抽屉：点统计数字看明细，页面不位移 -->
<div class="drawer-layer" id="rvDetailDrawer" role="dialog" aria-modal="true" aria-labelledby="rvDetailTitle">
  <div class="drawer-scrim" id="rvDetailScrim"></div>
  <div class="drawer rv-drawer">
    <div class="drawer-head">
      <h2 id="rvDetailTitle">明细</h2>
      <button class="icon-btn drawer-full-btn" type="button" data-drawer-full="rv" aria-pressed="false" aria-label="放大为全屏" title="放大为全屏">
        <svg class="ic-expand" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.6 3.4h5v5"/><path d="M16.6 3.4 11 9"/><path d="M8.4 16.6h-5v-5"/><path d="M3.4 16.6 9 11"/></svg>
        <svg class="ic-contract" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3.4H3.4V9"/><path d="M3.4 3.4 9 9"/><path d="M11 16.6h5.6V11"/><path d="M16.6 16.6 11 11"/></svg>
      </button>
      <button class="icon-btn" type="button" id="rvDetailClose" aria-label="关闭明细">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
      </button>
    </div>
    <div class="drawer-body" id="rvDetailBody"></div>
  </div>
</div>

<!-- 团队成员周期下钻：本期完成 / 当前在手 / 风险与阻塞 / 工时，四类均分页 -->
<div class="drawer-layer" id="rvMemberDrawer" role="dialog" aria-modal="true" aria-labelledby="rvMemberName">
  <div class="drawer-scrim" id="rvMemberScrim"></div>
  <div class="drawer rv-md-drawer">
    <div class="drawer-head rv-md-head">
      <span class="rv-av rv-av1" id="rvMemberAvatar">?</span>
      <div class="rv-md-id"><h2 id="rvMemberName">成员</h2><p id="rvMemberRole">—</p></div>
      <button class="icon-btn drawer-full-btn" type="button" data-drawer-full="rvMember" aria-pressed="false" aria-label="放大为全屏" title="放大为全屏">
        <svg class="ic-expand" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.6 3.4h5v5"/><path d="M16.6 3.4 11 9"/><path d="M8.4 16.6h-5v-5"/><path d="M3.4 16.6 9 11"/></svg>
        <svg class="ic-contract" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3.4H3.4V9"/><path d="M3.4 3.4 9 9"/><path d="M11 16.6h5.6V11"/><path d="M16.6 16.6 11 11"/></svg>
      </button>
      <button class="icon-btn" type="button" id="rvMemberClose" aria-label="关闭成员明细">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
      </button>
    </div>
    <div class="drawer-body rv-md-body" id="rvMemberBody"></div>
  </div>
</div>

<!-- 统一危险确认框 -->
<div class="modal-layer" id="dlgConfirm" role="dialog" aria-modal="true" aria-labelledby="dlgConfirmTitle">
  <div class="sheet xs confirm-sheet">
    <button class="icon-btn sm confirm-x" type="button" id="dlgConfirmX" aria-label="关闭">
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
    </button>
    <span class="confirm-ic danger" id="dlgConfirmIc" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10" cy="10" r="8"/><path d="M10 5.8v5"/><path d="M10 14h.01"/></svg>
    </span>
    <h3 class="confirm-title" id="dlgConfirmTitle">确认操作</h3>
    <p class="confirm-msg" id="dlgConfirmMsg"></p>
    <div class="confirm-foot">
      <button class="btn" type="button" id="dlgConfirmCancel">取消</button>
      <button class="btn danger-solid" type="button" id="dlgConfirmOk">确定</button>
    </div>
  </div>
</div>

<!-- 甘特图分享：只读链接（默认 30 天，可由部署配置） -->
        <div class="modal-layer" id="dlgGanttShare" role="dialog" aria-modal="true" aria-labelledby="dlgGanttShareTitle">
          <div class="sheet">
            <h3 class="reqdoc-dlg-title" id="dlgGanttShareTitle">分享甘特图</h3>
            <p class="reqdoc-dlg-msg">拿到链接的人无需登录即可查看只读甘特图；不包含对部分成员设为不可见的项目。链接 <span data-share-days>30</span> 天有效，可随时停止分享。</p>
            <div class="reqdoc-dlg-form">
              <label class="reqdoc-dlg-field">
                <span>只读链接</span>
                <input id="ganttShareUrl" type="text" readonly placeholder="点击下方「生成链接」" />
              </label>
            </div>
            <div class="reqdoc-dlg-foot">
              <button class="btn danger" type="button" id="ganttShareRevoke">停止分享</button>
              <button class="btn" type="button" id="ganttShareClose">关闭</button>
              <button class="btn primary" type="button" id="ganttShareCopy">复制链接</button>
            </div>
          </div>
        </div>
<!-- 文档分享：发布 / 链接 / 通知合并在一个面板，需先发布才能生成公开链接 -->
        <div class="modal-layer" id="dlgReqDocShare" role="dialog" aria-modal="true" aria-labelledby="dlgReqDocShareTitle">
          <div class="sheet reqdoc-share-sheet">
            <div class="sheet-head">
              <div style="flex:1 1 auto;min-width:0">
                <h2 id="dlgReqDocShareTitle">分享与发布</h2>
                <div class="desc" id="reqDocShareDocTitle"></div>
              </div>
              <button class="icon-btn sm" type="button" id="reqDocShareClose" aria-label="关闭">
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
              </button>
            </div>
            <div class="reqdoc-share-tabs" id="reqDocShareTabs" role="tablist" aria-label="分享方式">
              <button type="button" role="tab" data-rds-tab="publish" aria-selected="true">发布</button>
              <button type="button" role="tab" data-rds-tab="link" aria-selected="false">链接</button>
              <button type="button" role="tab" data-rds-tab="notify" aria-selected="false">通知</button>
            </div>
            <div class="sheet-body reqdoc-share-body">
              <section data-rds-pane="publish">
                <div class="rds-pubcard">
                  <span class="ic" id="reqDocSharePubIc"></span>
                  <div><b id="reqDocSharePubTitle">草稿</b><small id="reqDocSharePubDesc">仅你与空间管理员可见</small></div>
                </div>
                <div class="rds-pubacts">
                  <button class="btn primary" type="button" id="reqDocPublish" title="发布后按可见范围可查看；发布后仍可继续编辑">立即发布</button>
                  <button class="btn" type="button" id="reqDocUnpublish" title="收回后转为草稿，已生成的分享链接同时失效；不影响继续编辑" hidden>收回发布</button>
                </div>
                <div class="rds-row"><span>可见范围</span><b id="reqDocShareVis">—</b>
                  <button class="link-btn" type="button" id="reqDocShareVisBtn">调整</button></div>
                <p class="rds-tip" id="reqDocShareVisTip">草稿不按可见范围控制；发布后按「团队共享 / 指定成员 / 仅自己」生效。</p>
              </section>
              <section data-rds-pane="link" hidden>
                <div class="rds-locked" id="reqDocShareLinkLocked" hidden></div>
                <div id="reqDocShareLinkForm">
                  <p class="reqdoc-dlg-msg">拿到链接的人无需登录即可查看文档正文（不含评论与历史），可随时停止分享。重新生成会替换旧链接，期限、密码、水印与复制权限均以本次选择为准；密码留空即取消密码。</p>
                  <div class="reqdoc-dlg-form">
                    <label class="reqdoc-dlg-field">
                      <span>有效期</span>
                      <select id="reqDocShareDays">
                        <option value="7">7 天</option>
                        <option value="30" selected>30 天</option>
                        <option value="90">90 天</option>
                      </select>
                    </label>
                    <label class="reqdoc-dlg-check">
                      <input type="checkbox" id="reqDocShareAllowCopy" checked />
                      <span>允许查看者复制与打印</span>
                    </label>
                    <label class="reqdoc-dlg-field">
                      <span>访问密码（可选）</span>
                      <input id="reqDocSharePassword" type="text" maxlength="32" autocomplete="new-password" spellcheck="false" placeholder="留空则免密；6–32 位" />
                    </label>
                    <label class="reqdoc-dlg-field">
                      <span>水印文字（可选）</span>
                      <input id="reqDocShareWatermark" type="text" maxlength="60" placeholder="如：仅限内部评审" />
                    </label>
                    <label class="reqdoc-dlg-field">
                      <span>访问次数上限（可选）</span>
                      <input id="reqDocShareMaxVisits" type="number" min="1" step="1" placeholder="留空则不限" />
                    </label>
                    <p class="reqdoc-dlg-msg" id="reqDocShareStatus" hidden></p>
                    <label class="reqdoc-dlg-field">
                      <span>只读链接</span>
                      <input id="reqDocShareUrl" type="text" readonly placeholder="点击下方「生成链接」" />
                    </label>
                  </div>
                  <div class="reqdoc-dlg-foot">
                    <button class="btn danger" type="button" id="reqDocShareRevoke">停止分享</button>
                    <button class="btn primary" type="button" id="reqDocShareCopy">复制链接</button>
                  </div>
                </div>
              </section>
              <section data-rds-pane="notify" hidden>
                <p class="reqdoc-dlg-msg" id="reqDocNotifyMsg">选择要提醒的成员。通知只发站内消息；对方开启邮件后才会收到邮件。</p>
                <div class="reqdoc-dlg-form">
                  <div id="reqDocNotifyScopes" class="cs-vis" role="radiogroup" aria-label="通知范围"></div>
                  <div class="reqdoc-dlg-field" id="reqDocNotifyWhoField" hidden>
                    <span>选择成员</span>
                    <div id="reqDocNotifyWho" class="cs-who"></div>
                  </div>
                  <label class="reqdoc-dlg-field">
                    <span>附言（选填）</span>
                    <input id="reqDocNotifyNote" type="text" maxlength="100" placeholder="例如：接口字段有调整，请前端确认" />
                    <div class="reqdoc-dlg-count"><span class="counter" id="reqDocNotifyNoteCount">0/100</span></div>
                  </label>
                  <p class="reqdoc-dlg-hint" id="reqDocNotifyHint">同一成员 30 分钟内只会收到一次该文档的通知。</p>
                </div>
                <div class="reqdoc-dlg-foot">
                  <button class="btn" type="button" data-rds-x>取消</button>
                  <button class="btn primary" type="button" id="reqDocNotifySend">发送通知</button>
                </div>
              </section>
            </div>
            <div class="sheet-foot reqdoc-share-foot">
              <span class="hint" id="reqDocShareHint">外部链接只读，不含评论与历史；停止分享后旧链接立即失效。</span>
              <button class="btn" type="button" data-rds-x>关闭</button>
            </div>
          </div>
        </div>
<!-- 快捷键与录入语法帮助（?） -->
        <div class="modal-layer" id="dlgHelp" role="dialog" aria-modal="true" aria-labelledby="dlgHelpTitle">
          <div class="sheet">
            <div class="sheet-head">
              <div style="flex:1 1 auto;min-width:0">
                <h2 id="dlgHelpTitle">快捷键与录入语法</h2>
                <div class="desc">按 <kbd>?</kbd> 随时打开；<kbd>g</kbd> 后接字母跳转视图</div>
              </div>
              <button class="icon-btn sm" type="button" id="dlgHelpX" aria-label="关闭">
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 3l10 10M13 3 3 13"/></svg>
              </button>
            </div>
            <div class="sheet-body"><div id="helpBody"></div></div>
            <div class="sheet-foot">
              <span class="hint">输入框 / 编辑器中不触发单键快捷键</span>
              <button class="btn primary" type="button" id="dlgHelpOk">知道了</button>
            </div>
          </div>
        </div>
<!-- 全局搜索（Cmd/Ctrl+K） -->
<div class="modal-layer search-palette" id="dlgSearch" role="dialog" aria-modal="true" aria-label="全局搜索">
  <div class="sheet palette-sheet">
    <div class="palette-input">
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
        <circle cx="8.8" cy="8.8" r="5.4"/><path d="M12.9 12.9 17 17"/>
      </svg>
      <input id="paletteInput" type="search" name="global-search" placeholder="搜索项目、工作项、文档、需求、用例" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore data-bwignore data-form-type="other" aria-label="全局搜索：支持搜索项目、工作项、文档、需求、用例，或 WI-001、TC-001 等编号" />
      <span class="palette-scope" id="paletteScope">仅当前空间</span>
      <kbd>Esc</kbd>
    </div>
    <div class="palette-modes" id="paletteModes" role="tablist" aria-label="面板模式">
      <button class="palette-mode" type="button" role="tab" data-pmode="capture" aria-selected="false">记一条</button>
      <button class="palette-mode" type="button" role="tab" data-pmode="search" aria-selected="true">搜索</button>
      <span class="pf-foot-sp"></span>
      <button class="palette-ask-ai-sm" type="button" data-ask-ai title="打开问沙漏，带上当前对象上下文">✦ 问问沙漏</button>
      <button class="palette-mode-clear" type="button" id="capClear" hidden>清空</button>
    </div>
    <div class="palette-capture" id="paletteCapture" hidden>
      <div class="cap-target" id="capTarget" role="group" aria-label="记到哪里">
        <button type="button" data-cap-target="reminder" aria-pressed="true">定时提醒</button>
        <button type="button" data-cap-target="lead" aria-pressed="false">业务线索</button>
      </div>
      <div class="parse-bar" id="parseBar"></div>
      <div class="cap-preview" id="capPreview"></div>
      <div class="cap-examples" id="capExamples">
        <span>试试：</span>
        <button class="ex" type="button" data-ex="明天下午三点提醒我问张三要测试报告">提醒我</button>
        <button class="ex" type="button" data-ex="下周一 9 点提醒张三看支付回调文档">提醒同事</button>
        <button class="ex" type="button" data-ex="记一条 把发布检查清单补完">不写时间</button>
      </div>
      <div class="cap-success" id="capSuccess" hidden></div>
    </div>
    <div class="palette-filters" id="paletteFilters" aria-label="搜索范围">
      <div class="pf-row pf-row-main">
        <select id="pfType" aria-label="内容类型">
          <option value="">全部类型</option>
          <option value="project">项目</option>
          <option value="task">工作项</option>
          <option value="doc">文档</option>
          <option value="attachment">附件</option>
          <option value="demand">需求</option>
          <option value="case">用例</option>
        </select>
        <select id="pfProject" aria-label="项目范围"><option value="">全部项目</option></select>
        <select id="pfVersion" aria-label="版本范围" disabled><option value="">全部版本</option></select>
        <select id="pfStatus" aria-label="状态" disabled><option value="">全部状态</option></select>
        <select id="pfOwner" aria-label="负责人"><option value="">全部负责人</option></select>
      </div>
      <div class="pf-row pf-row-quick" id="pfQuick" aria-label="工作项快捷筛选">
        <span class="pf-quick-label">工作项</span>
        <button class="pf-chip" type="button" data-task-scope="mine">我负责</button>
        <button class="pf-chip" type="button" data-task-scope="blocked">仅被阻塞</button>
        <button class="pf-chip" type="button" data-task-scope="overdue">已逾期</button>
      </div>
      <div class="pf-row pf-row-sub">
        <span class="pf-dates">
          <input id="pfFrom" type="date" aria-label="起始日期" title="起始日期" />
          <span aria-hidden="true">–</span>
          <input id="pfTo" type="date" aria-label="结束日期" title="结束日期" />
        </span>
        <span class="pf-actions">
          <button class="pf-btn ghost" type="button" id="pfClear" hidden>清除</button>
          <button class="pf-btn" type="button" id="pfSave">
            <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h10v14l-5-3-5 3z"/></svg>
            保存搜索
          </button>
        </span>
      </div>
    </div>
    <div class="palette-results" id="paletteResults" role="listbox" aria-label="搜索结果"></div>
    <div class="palette-foot" id="paletteFootSearch">
      <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
      <span><kbd>Enter</kbd> 打开</span>
      <span><kbd>Esc</kbd> 关闭</span>
    </div>
    <div class="palette-foot palette-foot-capture" id="paletteFootCapture" hidden>
      <span><kbd>Esc</kbd> 取消</span>
      <span><kbd>Enter</kbd> 保存</span>
      <span><kbd>⌘</kbd><kbd>Enter</kbd> 保存并再记一条</span>
      <span class="pf-foot-sp"></span>
      <button class="btn primary sm" type="button" id="capSave">保存</button>
    </div>
  </div>
</div>
<div class="unread-bubble" id="unreadBubble" hidden>
  <button class="ub-main" type="button" id="unreadBubbleMain" title="打开通知中心">
    <span class="ub-ic" id="unreadBubbleIcon"></span>
    <span class="ub-body">
      <span class="ub-title" id="unreadBubbleTitle"></span>
      <span class="ub-meta" id="unreadBubbleMeta"></span>
    </span>
  </button>
  <button class="ub-x" type="button" id="unreadBubbleX" aria-label="关闭新通知提醒">×</button>
</div>
<button class="fs-exit" id="fsExit" type="button" hidden>退出全屏 <span>Esc</span></button>
<div class="toast-layer" id="toastWrap" aria-live="polite"></div>
`;
