/* lib/release-units · 发布单元只读聚合
   发布单元 = 同一代码仓库、同一上线节奏的一组项目。这里只做展示推导，
   不改表、不改后端校验：成员来自 /api/repos 的绑定（一仓一项目；若安装里
   有同仓多项目绑定，自然合并）。sql/106 拆分把版本与仓库都留在容器项目上，
   因此同项目集内未绑定仓库的项目视为与容器共用仓库，避免把一条版本线拆散。 */

import { API } from "../core/api.js";

var repoCache = null, repoPending = null, repoWs = "";

function currentWsId(){
  return (window.CURRENT_WORKSPACE || "") + "";
}

export function loadRepos(force){
  var ws = currentWsId();
  if(force){ repoCache = null; repoPending = null; }
  if(repoCache && repoWs === ws) return Promise.resolve(repoCache);
  if(repoPending && repoWs === ws) return repoPending;
  repoWs = ws;
  repoPending = API.get("/api/repos").then(function(list){
    /* 请求期间切换了空间：旧空间的响应不能写进新空间的缓存 */
    if(repoWs === ws) repoCache = list || [];
    repoPending = null;
    return repoCache || list || [];
  }).catch(function(){
    /* 仓库接口失败不阻断版本 / 项目列表：按「没有发布单元」降级 */
    repoPending = null;
    return repoCache || [];
  });
  return repoPending;
}

export function repoKey(repo){
  if(!repo) return "";
  var host = String(repo.repoUrl || "").trim().toLowerCase().replace(/\/+$/, "");
  var path = String(repo.projectRef || "").trim().replace(/^\/+|\/+$/g, "").toLowerCase();
  /* 两者都空时不能返回 "git||"：非空串会把所有无地址仓库聚成一个假发布单元 */
  if(!host && !path) return "";
  return (repo.provider || "git") + "|" + host + "|" + path;
}

export function repoLabel(repo){
  if(!repo) return "";
  return repo.name || repo.projectRef || repo.repoUrl || "";
}

export function emptyUnitIndex(){
  return { units: [], unitByReq: {}, reposByReq: {} };
}

export function buildUnitIndex(projects, repos){
  var list = (projects || []).filter(function(p){ return p && p.id && !p.archivedAt; });
  var known = {};
  list.forEach(function(p){ known[p.id] = p; });

  var reposByReq = {}, groups = {}, groupOrder = [];
  (repos || []).forEach(function(r){
    if(!r || !r.reqId || !known[r.reqId]) return;
    (reposByReq[r.reqId] = reposByReq[r.reqId] || []).push(r);
    var k = repoKey(r);
    if(!k) return;
    var g = groups[k];
    if(!g){ g = groups[k] = { key: k, repo: r, reqIds: [] }; groupOrder.push(k); }
    if(g.reqIds.indexOf(r.reqId) === -1) g.reqIds.push(r.reqId);
  });

  /* 拆分容器：仅当容器只挂一个仓库时，把同集内未绑定仓库的项目并入该单元 */
  list.forEach(function(p){
    if(p.containerKind !== "split_container" || !p.setId) return;
    var keys = {};
    (reposByReq[p.id] || []).forEach(function(r){ var k = repoKey(r); if(k) keys[k] = true; });
    var own = Object.keys(keys);
    if(own.length !== 1) return;
    var g = groups[own[0]];
    if(!g) return;
    list.forEach(function(q){
      if(q.id === p.id || q.setId !== p.setId) return;
      if((reposByReq[q.id] || []).length) return;
      if(g.reqIds.indexOf(q.id) === -1) g.reqIds.push(q.id);
    });
  });

  var units = [], unitByReq = {};
  groupOrder.forEach(function(k){
    var g = groups[k];
    if(g.reqIds.length < 2) return;
    var mainReqId = "", i;
    for(i = 0; i < g.reqIds.length; i++){
      var p = known[g.reqIds[i]];
      if(p && p.containerKind === "split_container"){ mainReqId = p.id; break; }
    }
    if(!mainReqId && g.repo && g.repo.reqId && g.reqIds.indexOf(g.repo.reqId) !== -1) mainReqId = g.repo.reqId;
    if(!mainReqId) mainReqId = g.reqIds[0];
    var members = g.reqIds.map(function(id){
      var proj = known[id] || {};
      return { id: id, name: proj.name || id, main: id === mainReqId, container: !!proj.containerKind };
    });
    members.sort(function(a, b){
      return (b.main ? 1 : 0) - (a.main ? 1 : 0) || (b.container ? 1 : 0) - (a.container ? 1 : 0);
    });
    var unit = {
      key: k,
      label: repoLabel(g.repo),
      repo: g.repo,
      mainReqId: mainReqId,
      mainName: (known[mainReqId] || {}).name || mainReqId,
      memberReqIds: g.reqIds.slice(),
      members: members
    };
    units.push(unit);
    g.reqIds.forEach(function(id){
      /* 一个项目绑了多个仓库时取成员最多的单元，避免被后出现的单项目仓库覆盖 */
      var prev = unitByReq[id];
      if(!prev || prev.memberReqIds.length < unit.memberReqIds.length) unitByReq[id] = unit;
    });
  });

  return { units: units, unitByReq: unitByReq, reposByReq: reposByReq };
}
