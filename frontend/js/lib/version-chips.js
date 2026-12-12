/* lib/version-chips · 版本候选的集级身份与覆盖项目展示（P2-6/P2-7 共用）
   集级版本在需求/排期/发布向导的候选里与单项目版本长得一样，
   而把需求排进集级版本 = 承诺跨项目交付，选择时必须能看出覆盖面。
   coverageProjects 由后端按查看者过滤：看不到的项目不进名单，N 即「可见覆盖数」。
   旧版单项目版本没有覆盖行（回落实腹到宿主项目），不算集级。 */

import { esc } from "../core/ui.js";

export function isSetLevelVersion(v){
  var cov = (v && v.coverageProjects) || [];
  if(cov.length > 1) return true;
  /* 宿主是容器项目、覆盖行只剩一个交付项目：仍是集级，只是其余成员不可见 */
  if(cov.length === 1) return cov[0].projectId !== v.reqId;
  return false;
}

/* 「集级 · 覆盖 N 项目」chip：title 给可见覆盖项目名单。
   reqId 传当前项目时，宿主 ≠ 当前项目（覆盖进来的集级版本）也会标出，
   即使覆盖名单被可见性过滤到只剩本项目。 */
export function versionSetChipHTML(v, reqId){
  if(!v) return "";
  var cov = (v.coverageProjects || []).slice();
  var covering = !!(reqId && v.reqId && v.reqId !== reqId);
  var set = isSetLevelVersion(v);
  if(!covering && !set) return "";
  if(covering && !cov.length){
    /* 看不到任何覆盖行：至少知道宿主（容器）不是当前项目 */
    cov = [{ projectId: v.reqId, projectName: v.projectName || "" }];
  }
  var names = cov.map(function(c){ return c.projectName || c.projectId; }).filter(Boolean);
  var n = cov.length;
  var label = covering && !set ? "集级版本" : "集级 · 覆盖 " + n + " 项目";
  return '<span class="tag tag-info ver-set-chip" title="集级版本，覆盖项目：'
    + esc(names.join("、") || "按项目权限过滤") + '">' + esc(label) + '</span>';
}

/* 纯文本版：给只能放文字的触发器/选项行用（排期抽屉的目标版本触发器等） */
export function versionSetTextSuffix(v, reqId){
  if(!v) return "";
  var cov = (v.coverageProjects || []).slice();
  var covering = !!(reqId && v.reqId && v.reqId !== reqId);
  if(!covering && !isSetLevelVersion(v)) return "";
  return " · 集级覆盖 " + Math.max(cov.length, 1) + " 项目";
}
