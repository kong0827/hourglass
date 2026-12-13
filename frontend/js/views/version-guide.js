/* views/version-guide · 版本与发布引导（#/version-guide）
   面向「项目多、版本杂、不知道该先做哪个」的团队：先给结论，再给可照着做的步骤。 */

import { showView } from "../core/router.js";
import { rt } from "../core/state.js";

var host = null;

function firstSetId(){
  var sets = (rt.projectSets || []).filter(function(s){ return !s.archivedAt; });
  var withProjects = sets.filter(function(s){
    return (rt.reqList || []).some(function(r){ return r.setId === s.id && !r.archivedAt; });
  });
  return (withProjects[0] || sets[0] || {}).id || "";
}
function go(view){
  var hash = view === "set-versions"
    ? "#/set-versions" + (firstSetId() ? "?set=" + encodeURIComponent(firstSetId()) : "")
    : "#/" + view;
  try{ history.pushState(null, "", hash); }
  catch(e){ window.location.hash = hash; }
  showView(view);
}

function bullets(rows){
  return '<ul class="vg-list">' + rows.map(function(r){ return '<li>' + r + '</li>'; }).join("") + '</ul>';
}

function render(){
  if(!host) host = document.getElementById("versionGuideBody");
  if(!host) return;
  var hasSet = !!firstSetId();
  host.innerHTML = '<div class="vg-page">'

    + '<section class="vg-hero">'
    +   '<div class="vg-hero-main">'
    +     '<span class="tag tag-primary">版本与发布引导</span>'
    +     '<h2>20 个项目同时交付，不用建 20 条版本</h2>'
    +     '<p>把一次上线看成一个发布单元：建 <b>1 条项目集版本</b>覆盖参与本次发布的项目，排 <b>1 个发布窗口</b>，上线后记 <b>1 条发布记录</b>。'
    +     '项目版本仍然保留，用来处理单个项目的热修或独立发版。</p>'
    +     '<div class="vg-hero-acts">'
    +       '<button class="btn primary" type="button" data-vg-go="set-versions"' + (hasSet ? '' : ' disabled title="先在「项目」里建立项目集"') + '>打开项目集版本</button>'
    +       '<button class="btn" type="button" data-vg-go="phase">看现有版本列表</button>'
    +       '<button class="btn" type="button" data-vg-go="release">打开发布计划</button>'
    +     '</div>'
    +   '</div>'
    +   '<div class="vg-hero-compare" aria-hidden="true">'
    +     '<div class="vg-hero-box old"><div class="k">以前 · 每项目各建</div><div class="v">20</div><div class="s">条版本 · 20 条发布记录</div></div>'
    +     '<div class="vg-arrow">→</div>'
    +     '<div class="vg-hero-box new"><div class="k">现在 · 一条项目集版本</div><div class="v">1</div><div class="s">条版本 · 1 条记录 · 覆盖 20 个项目</div></div>'
    +   '</div>'
    + '</section>'

    + '<nav class="vg-toc" aria-label="引导目录">'
    +   '<a href="#vg-types">① 先分清两种版本</a>'
    +   '<a href="#vg-flow">② 三步完成一次发布</a>'
    +   '<a href="#vg-order">③ 怎么决定先后</a>'
    +   '<a href="#vg-plan">④ 发布计划怎么选</a>'
    +   '<a href="#vg-push">⑤ 怎么推动进展</a>'
    +   '<a href="#vg-faq">常见问题</a>'
    + '</nav>'

    + '<section class="vg-card" id="vg-types">'
    +   '<header class="vg-card-head"><h2>① 先分清两种版本</h2><p>同样是「版本」，适用场景不同；选错了就会在 20 个项目之间来回搬。</p></header>'
    +   '<div class="vg-type-grid">'
    +     '<div class="vg-type">'
    +       '<div class="vg-type-head"><b>项目集版本（推荐）</b><span class="tag tag-success">跨项目</span></div>'
    +       '<p>一条版本覆盖集内多个项目，工作项与需求从各项目挂入同一版本。</p>'
    +       bullets([
              '适合一次上线一起交付的多个项目',
              '一个发布窗口、一条生产发布记录',
              '按覆盖项目分别看就绪与被阻塞'
          ])
    +       '<button class="link-btn" type="button" data-vg-go="set-versions">去项目集版本 →</button>'
    +     '</div>'
    +     '<div class="vg-type">'
    +       '<div class="vg-type-head"><b>项目版本</b><span class="tag tag-ghost">单项目</span></div>'
    +       '<p>只属于一个项目的版本，适合独立发版、热修，或项目单独安排节奏。</p>'
    +       bullets([
              '热修与紧急补丁走这里，不占用联合发布窗口',
              '项目版本仍会出现在版本列表与项目驾驶舱',
              '不要为「凑齐一次发布」逐个项目各建一条'
          ])
    +       '<button class="link-btn" type="button" data-vg-go="phase">去版本列表 →</button>'
    +     '</div>'
    +   '</div>'
    + '</section>'

    + '<section class="vg-card" id="vg-flow">'
    +   '<header class="vg-card-head"><h2>② 三步完成一次发布</h2><p>计划只描述「打算什么时候、交付哪些内容」；实际结果以发布记录为准。</p></header>'
    +   '<div class="vg-steps">'
    +     '<div class="vg-step"><div class="vg-step-no">1</div><div class="vg-step-body">'
    +       '<b>建一条项目集版本</b>'
    +       '<p>打开项目集版本页点「+ 新建版本」，勾选本次要一起发布的覆盖项目。默认全选，可取消不参与本次发布的项目；主项目自动包含，版本归属也自动落在公共容器或主项目上，无需另选。</p>'
    +       '<div class="vg-step-foot"><span class="sv-sub">产物：1 条版本，状态「计划中」</span>'
    +       '<button class="link-btn" type="button" data-vg-go="set-versions">去新建 →</button></div>'
    +     '</div></div>'
    +     '<div class="vg-step"><div class="vg-step-no">2</div><div class="vg-step-body">'
    +       '<b>排发布计划与窗口</b>'
    +       '<p>一个窗口只留一条计划，写明计划时间、环境与覆盖范围。计划开始前可在版本详情看各项目就绪情况。</p>'
    +       '<div class="vg-step-foot"><span class="sv-sub">产物：发布计划（草稿 / 就绪）</span>'
    +       '<button class="link-btn" type="button" data-vg-go="release">去排计划 →</button></div>'
    +     '</div></div>'
    +     '<div class="vg-step"><div class="vg-step-no">3</div><div class="vg-step-body">'
    +       '<b>上线后记录发布</b>'
    +       '<p>只勾选实际发布的项目。与计划不符时填写偏差理由；没赶上的项目留在版本内「补记发布」，不另建版本。</p>'
    +       '<div class="vg-step-foot"><span class="sv-sub">产物：1 条不可变发布记录</span>'
    +       '<button class="link-btn" type="button" data-vg-go="set-versions">去记录 →</button></div>'
    +     '</div></div>'
    +   '</div>'
    + '</section>'

    + '<section class="vg-card" id="vg-order">'
    +   '<header class="vg-card-head"><h2>③ 怎么决定先后</h2><p>不要平均用力：先看还有什么事没处理，再按时间与被阻塞排序。</p></header>'
    +   '<ol class="vg-rules">'
    +     '<li><b>先点「只看待处理」。</b>只看还没收口、且有被阻塞、已过期或项目未就绪的版本，已发布与已关闭的不占视线。</li>'
    +     '<li><b>再按计划发布日排序。</b>最近的窗口排最前；同日期的看被阻塞数。</li>'
    +     '<li><b>一个窗口只排一条计划。</b>多条计划会重复检查、重复通知，尽量合并到同一发布单元。</li>'
    +     '<li><b>逐项目处理被阻塞。</b>打开版本详情的覆盖项目，先清被阻塞工作项，再补未挂入的工作项；全部就绪后再记录发布。</li>'
    +     '<li><b>部分发布要补。</b>首次成功生产发布后会冻结覆盖范围，没发的项目在版本内补记，不拆分新版本。</li>'
    +   '</ol>'
    +   '<div class="vg-example"><b>例子：</b>12 月联合发布覆盖 20 个项目。先看「只看待处理」，发现支付网关有 2 个被阻塞、商户门户还有 8 项未完成；'
    +   '把这两个项目排在本周清障，其余 18 个项目按计划窗口合入同一条发布记录。</div>'
    + '</section>'

    + '<section class="vg-card" id="vg-plan">'
    +   '<header class="vg-card-head"><h2>④ 发布计划怎么选</h2><p>优先用已有计划，不要为同一窗口重复新建。</p></header>'
    +   '<div class="vg-tbl-wrap"><table class="vg-table">'
    +     '<thead><tr><th>情况</th><th>选哪条计划</th><th>为什么</th></tr></thead><tbody>'
    +     '<tr><td>项目已就绪，本周就要发</td><td>就绪待执行的那条</td><td>检查已通过，直接进入记录发布</td></tr>'
    +     '<tr><td>计划 30 天内上线</td><td>最近窗口的计划</td><td>时间确定，便于提前清障</td></tr>'
    +     '<tr><td>还没定时间</td><td>草稿计划</td><td>先占窗口，不影响他人排期</td></tr>'
    +     '<tr><td>同一时间已有多条</td><td>合并为一条发布单元计划</td><td>避免重复检查与重复通知</td></tr>'
    +     '</tbody></table></div>'
    +   '<p class="vg-note">计划状态表示准备程度，不代表已经发布；是否上线只看发布记录。</p>'
    + '</section>'

    + '<section class="vg-card" id="vg-push">'
    +   '<header class="vg-card-head"><h2>⑤ 怎么推动进展</h2><p>把「催」变成可执行的动作：谁卡住、卡在哪、下一步是什么。</p></header>'
    +   '<div class="vg-push-grid">'
    +     '<div class="vg-push"><b>覆盖项目抽屉</b><p>在项目集版本点版本名，逐个看覆盖项目的完成数、被阻塞数与发布状态。</p></div>'
    +     '<div class="vg-push"><b>版本详情「下一步」</b><p>系统自动汇总待办：未挂工作项、未完成、被阻塞、待记录发布；处理完自动消失。</p></div>'
    +     '<div class="vg-push"><b>AI 总结（只出草稿）</b><p>项目集版本右上角「✦ AI 总结」汇总进展与风险，由你确认后再使用。</p></div>'
    +   '</div>'
    + '</section>'

    + '<section class="vg-card" id="vg-faq">'
    +   '<header class="vg-card-head"><h2>常见问题</h2></header>'
    +   '<div class="vg-faq">'
    +     '<details><summary>有项目没赶上发布窗口怎么办？</summary><p>记录发布时只勾实际发布的项目并填偏差理由；其余项目留在版本内「补记发布」。首次成功生产发布后覆盖范围冻结，避免统计口径漂移。</p></details>'
    +     '<details><summary>单个项目要紧急热修？</summary><p>建项目版本作为例外，不占用联合发布窗口；热修记录仍按该项目的版本统计。</p></details>'
    +     '<details><summary>版本建好后还能改覆盖项目吗？</summary><p>首次成功生产发布前，可以在版本详情调整覆盖项目；发布后冻结，需要补发时在版本内补记，不再拆新版本。</p></details>'
    +     '<details><summary>统计为什么只算一次？</summary><p>项目集版本在项目集与版本页只统计一次；项目页看本项目对这次发布的贡献，不重复累计整条版本的工作项。</p></details>'
    +     '<details><summary>项目版本和项目集版本会重复吗？</summary><p>不会。同一项目可以有多个项目版本（热修、独立发版），项目集版本是跨项目的发布单元；两者在版本列表都能看到，但发布记录各自独立。</p></details>'
    +   '</div>'
    + '</section>'

    + '<div class="vg-foot"><span class="sv-sub">看完还想看具体操作？</span>'
    +   '<button class="btn sm" type="button" data-vg-guide-help>打开帮助中心</button>'
    + '</div>'

    + '</div>';
}

export function enterVersionGuideView(isCurrent){
  host = document.getElementById("versionGuideBody");
  if(!host) return Promise.resolve();
  if(isCurrent && !isCurrent()) return Promise.resolve();
  render();
  return Promise.resolve();
}

if(typeof document !== "undefined"){
  document.addEventListener("click", function(e){
    if(document.body.dataset.view !== "version-guide") return;
    var goBtn = e.target.closest("[data-vg-go]");
    if(goBtn && !goBtn.disabled){ go(goBtn.getAttribute("data-vg-go")); return; }
    if(e.target.closest("[data-vg-guide-help]")){
      window.open("help.html", "_blank", "noopener");
      return;
    }
    var a = e.target.closest('.vg-toc a[href^="#"]');
    if(a){
      var target = document.getElementById(a.getAttribute("href").slice(1));
      if(target){ e.preventDefault(); target.scrollIntoView({behavior:"smooth", block:"start"}); }
    }
  });
}
