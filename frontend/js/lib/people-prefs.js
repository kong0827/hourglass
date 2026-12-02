/* lib/people-prefs · 人员选择浮层的本机展示偏好
   分组只影响浮层展示顺序与副标题，不改变各入口的候选口径与权限。 */

var GROUP_KEY = "ds.peopleGroup";
var MODES = { company: "company", flat: "flat" };

export function peopleGroupMode(){
  var v = null;
  try{ v = localStorage.getItem(GROUP_KEY); }catch(e){ v = null; }
  return v === MODES.flat ? MODES.flat : MODES.company;
}
export function setPeopleGroupMode(mode){
  var next = mode === MODES.flat ? MODES.flat : MODES.company;
  try{ localStorage.setItem(GROUP_KEY, next); }catch(e){ /* 受限环境只改本次会话 */ }
  return next;
}
