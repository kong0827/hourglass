/* lib/version-name · 新建版本时的推荐名称
   约定「主.次.修订-rYYYYMMDD」：r = Release，后缀是该日期交付的最终版本。
   次版本号取现有最高版本 +1；没有可解析的历史名称时不猜，留给用户自己填。 */

import { API } from "../core/api.js";

/* 只认以可选 V 开头的数字版本；四位数主版本多半是年份（如 2026.12 联合版），不参与推算 */
var VERSION_HEAD = /^\s*[Vv]?(\d+)(?:\.(\d+))?(?:\.(\d+))?/;

export function versionNamesOf(versions){
  return (versions || []).map(function(v){ return v && v.name ? String(v.name) : ""; }).filter(Boolean);
}

export function nextVersionBase(names){
  var max = null;
  (names || []).forEach(function(raw){
    var m = VERSION_HEAD.exec(String(raw || ""));
    if(!m) return;
    var major = Number(m[1]);
    if(major > 99) return;
    var cur = [major, Number(m[2] || 0), Number(m[3] || 0)];
    if(!max || cur[0] > max[0]
      || (cur[0] === max[0] && (cur[1] > max[1] || (cur[1] === max[1] && cur[2] > max[2])))) max = cur;
  });
  if(!max) return "";
  return max[0] + "." + (max[1] + 1) + ".0";
}

export function versionDateToken(date){
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || "").trim());
  return m ? m[1] + m[2] + m[3] : "";
}

export function suggestVersionName(names, targetDate){
  var base = nextVersionBase(names);
  if(!base) return "";
  var token = versionDateToken(targetDate);
  return token ? base + "-r" + token : base;
}

export function loadVersionNames(reqId){
  if(!reqId) return Promise.resolve([]);
  return API.getAllPages("/api/versions", { reqId: reqId, includeCovering: 1 })
    .then(function(list){ return versionNamesOf(list); })
    .catch(function(){ return []; });
}

/* 预填推荐名：用户没改过（为空或仍是上次推荐）时才覆盖；
   选定目标发布日期后自动补 -rYYYYMMDD，清空日期则回到不带后缀的版本号。 */
export function bindVersionNameSuggestion(nameInput, dateInput, names, opts){
  opts = opts || {};
  var last = "", dirty = false;
  function update(){
    if(dirty) return;
    var next = suggestVersionName(names, dateInput ? dateInput.value : "");
    if(!next) return;
    var cur = String(nameInput.value || "").trim();
    if(cur && cur !== last) return;
    nameInput.value = next;
    last = next;
    if(typeof opts.onApply === "function") opts.onApply(next);
  }
  function setNames(list){ names = list || []; update(); }
  function reset(){ last = ""; dirty = false; names = []; }
  if(!nameInput) return { update: update, setNames: setNames, reset: reset, markDirty: function(){} };
  if(opts.listen !== false){
    if(dateInput){
      dateInput.addEventListener("change", update);
      dateInput.addEventListener("input", update);
    }
    /* 用户自己改过名称后，不再用推荐值覆盖（包括清空后重新选择日期的情况） */
    nameInput.addEventListener("input", function(){ dirty = true; });
  }
  if(opts.auto !== false) update();
  return { update: update, setNames: setNames, reset: reset, markDirty: function(){ dirty = true; } };
}
