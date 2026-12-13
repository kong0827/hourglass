/* 每日沙签 · 模型单测（不依赖浏览器）
   用法：node tools/e2e/fortune-model-unit.mjs
   覆盖：节日形态命中与次日恢复、宜忌按天稳定、个人句严重程度、标签上限、选签确定性与新鲜度降权。 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../frontend/js/core/", import.meta.url));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "fortune-unit-"));

let pass = 0;
const fails = [];
function ok(cond, msg){
  if(cond) pass++;
  else fails.push(msg);
}
function eq(actual, expected, msg){
  ok(actual === expected, msg + " → 期望 " + JSON.stringify(expected) + "，实际 " + JSON.stringify(actual));
}

fs.writeFileSync(path.join(TMP, "holidays.mjs"), fs.readFileSync(path.join(ROOT, "holidays.js"), "utf8"));
const modelSrc = fs.readFileSync(path.join(ROOT, "fortune-model.js"), "utf8")
  .replace(/from "\.\/holidays\.js"/, 'from "./holidays.mjs"');
fs.writeFileSync(path.join(TMP, "fortune-model.mjs"), modelSrc);

const M = await import(pathToFileURL(path.join(TMP, "fortune-model.mjs")).href);

/* ---------- 节日形态：节前预热窗口 ---------- */
eq(M.festivalOn("2026-02-16")?.key, "spring", "春节假期中点命中福气沙漏");
eq(M.festivalOn("2026-02-08")?.key, "spring", "春节前 7 天开始换上福气沙漏");
eq(M.festivalOn("2026-02-07"), null, "春节前 8 天还不换");
eq(M.festivalOn("2026-06-16")?.key, "dragon", "端午前 3 天换上粽叶沙漏");
eq(M.festivalOn("2026-06-15"), null, "端午前 4 天还不换");
eq(M.festivalOn("2026-09-22")?.key, "moon", "中秋前 3 天换上月满沙漏");
eq(M.festivalOn("2026-09-21"), null, "中秋前 4 天还不换");
eq(M.festivalOn("2026-09-25")?.key, "moon", "中秋当天命中月满沙漏");
eq(M.festivalOn("2026-09-27")?.key, "moon", "中秋假期最后一天仍显示");
eq(M.festivalOn("2026-09-28"), null, "中秋假期后恢复");
eq(M.festivalOn("2026-12-29")?.key, "newyear", "跨年前 3 天换上烟花沙漏");
eq(M.festivalOn("2026-12-28"), null, "跨年前 4 天还不换");
eq(M.festivalOn("2026-12-31")?.key, "newyear", "跨年夜命中烟花沙漏");
eq(M.festivalOn("2027-01-01")?.key, "newyear", "元旦当天命中烟花沙漏");
eq(M.festivalOn("2027-01-02"), null, "元旦第二天已恢复（跨年只到当天）");
eq(M.festivalOn("2026-10-28")?.key, "halloween", "万圣前 3 天换上南瓜沙漏");
eq(M.festivalOn("2026-10-27"), null, "万圣前 4 天还不换");
eq(M.festivalOn("2026-12-22")?.key, "xmas", "圣诞前 3 天换上雪花沙漏");
eq(M.festivalOn("2026-12-21"), null, "圣诞前 4 天还不换");
eq(M.festivalOn("2026-11-23"), null, "普通日子不换形态");

const nx = M.nextFestival("2026-11-23");
eq(nx?.skin.key, "xmas", "11-23 的下一个形态是圣诞");
eq(nx?.date, "2026-12-25", "下一个形态落在 12-25");
eq(nx?.start, "2026-12-22", "圣诞窗口从 12-22 开始");
eq(nx?.days, 32, "距下一个形态 32 天");

/* ---------- 宜忌 ---------- */
const p1 = M.pairOfDate("2026-11-23");
eq(p1.length, 2, "宜忌各一条");
ok(p1[0] && p1[1] && p1[0] !== p1[1], "宜与忌不同");
const p2 = M.pairOfDate("2026-11-23");
eq(p1[0] + "|" + p1[1], p2[0] + "|" + p2[1], "同一天宜忌稳定");
let diff = 0;
for(let d = 1; d <= 10; d++){
  const q = M.pairOfDate("2026-11-" + (d < 10 ? "0" + d : d));
  if(q[0] !== p1[0]) diff++;
}
ok(diff > 0, "不同日期宜忌会轮换");
eq(M.PAIRS.length, 30, "宜忌池 30 组");

/* ---------- 愚人节反转 ---------- */
eq(M.isFoolDay("2026-04-01"), true, "4 月 1 日是愚人节");
eq(M.isFoolDay("2026-04-02"), false, "4 月 2 日不是愚人节");
const foolPair = M.pairOfDate("2026-04-01");
ok(!M.PAIRS.some(p => p[0] === foolPair[0] && p[1] === foolPair[1]), "愚人节的宜忌不是池里的原样");
ok(M.PAIRS.some(p => p[0] === foolPair[1] && p[1] === foolPair[0]), "愚人节把同一组签的宜忌对调");
const april2 = M.pairOfDate("2026-04-02");
ok(M.PAIRS.some(p => p[0] === april2[0] && p[1] === april2[1]), "愚人节次日恢复原样");
const deckSeen = new Set();
let deckDup = false;
for(let i = 0; i < 30; i++){
  const d = new Date(Date.UTC(2026, 0, 1 + i));
  const ds = d.toISOString().slice(0, 10);
  const key = M.pairOfDate(ds).join("|");
  if(deckSeen.has(key)) deckDup = true;
  deckSeen.add(key);
}
ok(!deckDup, "连续 30 天不出现同一支签");
eq(M.pairOfDate("2026-01-31").join("|"), M.pairOfDate("2026-01-01").join("|"), "第 31 天回到同一支签");
ok(M.pairOfDate("2027-01-01").join("|") !== M.pairOfDate("2026-12-31").join("|"), "跨年第一支不与年末重复");

/* ---------- 个人句 ---------- */
const sig = { pending:9, overdue:2, today:3, blocked:1, review:2, plans:1, milestones:1, projectCount:3, ready:true };
eq(M.statFor(sig, { date:"2026-11-23" }), "1 项被阻塞，先处理最卡的那条。", "阻塞优先于其它信号");
eq(M.statFor({ blocked:0, review:2, overdue:1 }, { date:"2026-11-23" }), "2 个需求等你评审。", "没有阻塞时先说评审");
eq(M.statFor({ overdue:2, today:1 }, { date:"2026-11-23" }), "2 项已逾期，先收一个尾。", "逾期先于今天到期");
eq(M.statFor({ today:1 }, { date:"2026-11-23" }), "1 项今天到期。", "只有今天到期");
eq(M.statFor({ pending:4 }, { date:"2026-11-23" }), "今天有 4 项待处理。", "只有待处理");
eq(M.statFor({ projectCount:0 }, { date:"2026-11-23" }), "还没有项目，先把今天的活记下来。", "空空间提示先建项目");
eq(M.statFor({}, { date:"2026-11-23" }), "今天也给自己留 25 分钟。", "没有信号时给专注建议");
eq(M.statFor({ pending:3 }, { date:"2026-09-25", today:M.FEST_SKINS.moon, activeKey:"moon" }),
  "今天中秋，沙漏也换上了限时形态。", "中秋且形态已换上");
eq(M.statFor({ pending:3 }, { date:"2026-09-22", today:M.FEST_SKINS.moon, activeKey:"moon", daysTo:3 }),
  "还有 3 天到中秋，沙漏也换上了限时形态。", "节前预热说还有几天");
eq(M.statFor({ pending:3 }, { date:"2026-09-26", today:M.FEST_SKINS.moon, activeKey:"moon", daysTo:-1 }),
  "中秋假期，沙漏也换上了限时形态。", "假期中说假期");

/* ---------- 标签 ---------- */
const chips = M.chipsFor(sig, { date:"2026-11-23" });
eq(chips.slice(0, 2).map(c => c.text).join("|"), "被阻塞 1|待评审 2", "最多两个数据标签，按严重程度");
ok(chips.every(c => c.text.indexOf("元旦") < 0), "假期超过 14 天时不占标签");
const chipsHoliday = M.chipsFor({ pending:1 }, { date:"2026-12-20" });
ok(chipsHoliday.some(c => c.text === "距元旦 12 天"), "14 天内带下一个假期");
const chipsFest = M.chipsFor({ pending:1 }, { date:"2026-09-25", today:M.FEST_SKINS.moon });
ok(chipsFest.some(c => c.text === "今天中秋" && c.tone === "fest"), "节日标签用节日色");
const chipsPre = M.chipsFor({ pending:1 }, { date:"2026-09-22", today:M.FEST_SKINS.moon, daysTo:3, anchor:"2026-09-25" });
ok(chipsPre.some(c => c.text === "中秋 3 天后" && c.tone === "fest"), "节前标签说还有几天");
eq(chips[0].key, "blocked", "阻塞标签带跳转键");
eq(chips[1].key, "review", "待评审标签带跳转键");
eq(M.chipsFor({ overdue:4 }, { date:"2026-11-23" })[0].key, "overdue", "逾期标签带跳转键");
eq(chipsPre[chipsPre.length - 1].key, "", "节日标签不带跳转键");
ok(!chipsPre.some(c => c.text.indexOf("距中秋") >= 0), "窗口期内不重复假期倒计时标签");
ok(M.chipsFor({}, { date:"2026-09-26", today:M.FEST_SKINS.moon, daysTo:-1, anchor:"2026-09-25" })
  .some(c => c.text === "中秋假期"), "假期中的标签说假期");
eq(M.chipsFor({}, { date:"2026-11-23" }).length, 0, "无数据且假期还远时没有标签");

/* ---------- 行动 ---------- */
eq(M.actionFor("blocked").view, "mine", "阻塞去我的工作");
eq(M.actionFor("plans").view, "testcases", "测试计划去测试");
eq(M.actionFor("generic").act, "focus", "普通签给 25 分钟专注");

/* ---------- 选签 ---------- */
const base = { pending:9, overdue:2, today:3, blocked:1, review:2, plans:1, milestones:1, projectCount:3, ready:true };
const pick1 = M.pickFortune("2026-11-23", base, [], { userId:"u1" });
const pick2 = M.pickFortune("2026-11-23", base, [], { userId:"u1" });
eq(pick1.id, pick2.id, "同一用户同一天选签稳定");
eq(pick1.cat, "blocked", "有阻塞先选阻塞");
const served = [{ id:"blocked", cat:"blocked", date:"2026-11-23" }];
const pick3 = M.pickFortune("2026-11-24", base, served, { userId:"u1" });
ok(pick3.id !== "blocked", "刚说过的阻塞让位一天");
const onlyGeneric = { ready:true, projectCount:2 };
const g1 = M.pickFortune("2026-11-23", onlyGeneric, [], { userId:"u1" });
const g2 = M.pickFortune("2026-11-23", onlyGeneric, [], { userId:"u2" });
eq(g1.cat, "monday", "周一至少选到周一提示");
ok(g1.id !== "" && g2.id !== "", "不同用户也有签");

console.log("fortune-model-unit: " + pass + " passed, " + fails.length + " failed");
fails.forEach(f => console.log("  FAIL " + f));
process.exit(fails.length ? 1 : 0);
