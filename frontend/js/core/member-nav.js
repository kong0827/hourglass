/* core/member-nav · 成员头像跳转成员工作台（发起的任务 / 负责的任务 / 参与项目）
   全站头像带 data-member-avatar 即可点。
   本人永远能打开自己的工作台；他人的工作台只对当前空间 owner/admin（或平台管理员）放开。 */
import { rt } from "./state.js";

export function canOpenMemberWorkbench(userId){
  var me = rt.currentUser && rt.currentUser.id;
  if(userId && me && userId === me) return true;   // 看自己：任何角色都可以
  var role = rt.currentWs && rt.currentWs.myRole;
  if(role === "owner" || role === "admin") return true;
  return !!(rt.currentUser && rt.currentUser.role === "admin");
}

export function memberWorkbenchHref(userId){
  return "#/workload?member=" + encodeURIComponent(userId);
}

export function openMemberWorkbench(userId){
  if(!userId || !canOpenMemberWorkbench(userId)) return false;
  window.location.hash = memberWorkbenchHref(userId);
  window.dispatchEvent(new CustomEvent("ds:route-go", { detail:{ view:"workload" } }));
  return true;
}

/* 捕获阶段处理，避免被外层可点行（项目花名册等）的点击吞掉 */
export function bindMemberAvatarNav(){
  if(bindMemberAvatarNav._bound) return;
  bindMemberAvatarNav._bound = true;
  document.addEventListener("click", function(e){
    var el = e.target.closest("[data-member-avatar]");
    if(!el) return;
    var uid = el.getAttribute("data-member-avatar");
    if(!uid || !canOpenMemberWorkbench(uid)) return;
    e.preventDefault();
    e.stopPropagation();
    openMemberWorkbench(uid);
  }, true);
}
