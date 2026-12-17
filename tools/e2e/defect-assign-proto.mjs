/* 转缺陷 · AI 推荐负责人 原型截图与交互断言：Node 24 + CDP 驱动本机 Chrome
   用法：node tools/e2e/defect-assign-proto.mjs
   输出：docs/preview/转缺陷推荐负责人-*.png + 断言结果 */
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const HTML = join(ROOT, 'docs/preview/转缺陷推荐负责人-原型-2026-12-17.html')
const OUT = join(ROOT, 'docs/preview')
const PORT = 9371
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const log = (ok, name, extra = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  => ' + extra : '')); ok ? pass++ : fail++ }

const profile = mkdtempSync(join(tmpdir(), 'hg-dasg-proto-'))
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--hide-scrollbars', '--allow-file-access-from-files',
  '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
  '--window-size=1600,960', 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'], detached: true })
let chromeErr = ''
chrome.stderr.on('data', d => { chromeErr += d.toString() })

async function waitDevtools() {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) return } catch {}
    await sleep(200)
  }
  throw new Error('DevTools 未就绪：' + chromeErr.slice(-400))
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = []
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data)
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id)
        m.error ? rej(new Error(m.error.message)) : res(m.result)
      } else if (m.method) this.handlers.forEach(h => h(m))
    })
  }
  static async connect(url) {
    const ws = new WebSocket(url)
    await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }) })
    return new CDP(ws)
  }
  send(method, params = {}) {
    const id = ++this.id
    return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })) })
  }
  on(h) { this.handlers.push(h) }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error('页面异常：' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text))
    return r.result?.value
  }
  async waitFor(expression, timeoutMs = 6000) {
    const t0 = Date.now()
    for (;;) {
      let v = false
      try { v = await this.eval(expression) } catch {}
      if (v) return true
      if (Date.now() - t0 > timeoutMs) throw new Error('等待超时：' + expression)
      await sleep(100)
    }
  }
  async shot(name) {
    const r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    writeFileSync(join(OUT, name + '.png'), Buffer.from(r.data, 'base64'))
  }
}

const errors = []
let cdp

async function load(scene, extra = '') {
  const url = pathToFileURL(HTML).href + '?scene=' + encodeURIComponent(scene) + extra
  await cdp.send('Page.navigate', { url })
  await cdp.waitFor('!!document.querySelector(".strip [data-scene].on") && !!document.getElementById("content").innerHTML')
  await sleep(240)
}
const overflow = () => cdp.eval('(() => ({ iw: innerWidth, sw: document.documentElement.scrollWidth, cw: document.getElementById("content").clientWidth, ch: document.getElementById("content").scrollHeight }))()')
const click = sel => cdp.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`)
const text = () => cdp.eval('document.getElementById("content").innerText')

try {
  await waitDevtools()
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = targets.find(t => t.type === 'page')
  cdp = await CDP.connect(page.webSocketDebuggerUrl)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Log.enable')
  cdp.on(m => {
    if (m.method === 'Runtime.exceptionThrown') errors.push('exception: ' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text))
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push('log: ' + m.params.entry.text)
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console: ' + m.params.args.map(a => a.value || a.description).join(' '))
  })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 960, deviceScaleFactor: 1, mobile: false })

  /* ---------- 01 转缺陷弹窗 ---------- */
  await load('dialog')
  let m = await overflow()
  log(m.sw <= m.iw, '01 无横向溢出', JSON.stringify(m))
  let t = await text()
  log(t.includes('转出缺陷') && t.includes('负责人') && t.includes('待领取（不指定）'), '01 弹窗含负责人字段且默认待领取')
  log(t.includes('AI 推荐负责人') && t.includes('王强') && t.includes('80%') && t.includes('关联需求评审人'), '01 推荐块给出候选与依据')
  log(t.includes('采用推荐') && t.includes('保持待领取') && t.includes('只提示不自动指派'), '01 有采纳 / 保持待领取且声明不自动指派')
  log(t.includes('当前负责人：待领取'), '01 底栏显示当前负责人为待领取')
  await cdp.shot('转缺陷推荐负责人-01-弹窗-默认待领取与AI推荐-2026-12-17')
  await click('[data-act="rec-adopt"][data-cand="wang"]')
  await sleep(80)
  t = await text()
  log(t.includes('已采用推荐负责人') && t.includes('王强') && t.includes('撤销') && t.includes('当前负责人：王强'), '01 采用推荐后负责人写入表单并可撤销')
  await cdp.shot('转缺陷推荐负责人-01b-弹窗-已采用推荐-2026-12-17')
  await click('[data-act="rec-undo"]')
  await sleep(60)
  t = await text()
  log(t.includes('待领取（不指定）') && !t.includes('已采用推荐负责人'), '01 撤销后回到待领取')
  await click('[data-act="rec-keep"]')
  await sleep(60)
  t = await text()
  log(t.includes('已忽略推荐负责人') && t.includes('恢复推荐') && t.includes('当前负责人：待领取'), '01 保持待领取后收起为可恢复')
  await click('[data-act="rec-restore"]')
  await sleep(60)

  /* ---------- 02 推荐候选 ---------- */
  await load('candidates')
  m = await overflow()
  log(m.sw <= m.iw, '02 无横向溢出', JSON.stringify(m))
  t = await text()
  log(t.includes('王强') && t.includes('李雷') && t.includes('张敏'), '02 展开 3 位候选')
  log(t.includes('建议核对') && t.includes('55%') && t.includes('60%'), '02 低置信候选标「建议核对」')
  log(t.includes('保持待领取（不指定）') && t.includes('关联需求创建人') && t.includes('同模块历史指派'), '02 含保持待领取与多类推荐依据')
  log(t.includes('模型只在候选内复核') && t.includes('模型不可用时规则候选照常可用'), '02 说明模型只复核候选与降级口径')
  await cdp.shot('转缺陷推荐负责人-02-推荐候选与依据-2026-12-17')
  await click('[data-act="rec-adopt"][data-cand="lilei"]')
  await sleep(80)
  t = await text()
  log(t.includes('已采用推荐负责人：李雷') && t.includes('需求创建人'), '02 选择其他候选后负责人切换为李雷')
  await click('[data-act="create-defect"]')
  await sleep(100)

  /* ---------- 03 创建回执 ---------- */
  await load('created')
  m = await overflow()
  log(m.sw <= m.iw, '03 无横向溢出', JSON.stringify(m))
  t = await text()
  log(t.includes('已创建缺陷 DEF-2052') && t.includes('已回填执行记录 EX-2088 · 第 3 步'), '03 创建回执含缺陷与执行回填')
  log(t.includes('王强') && t.includes('来自 AI 推荐') && t.includes('测试负责人：陈璐'), '03 回执写明负责人来源并保留测试负责人')
  log(t.includes('查看相似失败（2）') && t.includes('标记加入回归') && t.includes('来自失败 EX-2088'), '03 下一步推荐相似失败与加入回归')
  log(t.includes('复现步骤') && t.includes('来自执行记录 EX-2088') && t.includes('Chrome 120 · staging'), '03 缺陷详情带入复现步骤与环境')
  await cdp.shot('转缺陷推荐负责人-03-创建回执与下一步-2026-12-17')

  /* ---------- 04 待领取归位 ---------- */
  await load('claim')
  m = await overflow()
  log(m.sw <= m.iw, '04 无横向溢出', JSON.stringify(m))
  t = await text()
  log(t.includes('待领取') && t.includes('领取缺陷'), '04 待领取缺陷详情提供领取入口')
  log(t.includes('AI 推荐负责人') && t.includes('建议由 王强 处理') && t.includes('关联需求评审人') && t.includes('采纳并指派'), '04 详情建议条推荐负责人与依据')
  log(t.includes('待领取缺陷队列') && t.includes('领取缺陷（负责人改为我）'), '04 列出待领取队列与列表行领取菜单')
  await cdp.shot('转缺陷推荐负责人-04-待领取缺陷-AI建议条-2026-12-17')
  await click('[data-act="claim-adopt"]')
  await sleep(80)
  t = await text()
  log(t.includes('已将负责人设为 王强') && t.includes('撤销') && t.includes('AI 建议'), '04 采纳建议后写入负责人并可撤销')
  await cdp.shot('转缺陷推荐负责人-04b-待领取缺陷-已采纳指派-2026-12-17')
  await click('[data-act="claim-undo"]')
  await sleep(60)
  await click('[data-act="claim-self"]')
  await sleep(80)
  t = await text()
  log(t.includes('已领取 DEF-2052') && t.includes('陈璐（我）') && t.includes('已从待领取队列移除'), '04 一键领取后负责人改为当前用户')
  await cdp.shot('转缺陷推荐负责人-04c-待领取缺陷-已领取-2026-12-17')

  /* ---------- 05 状态与降级 ---------- */
  await load('states')
  m = await overflow()
  log(m.sw <= m.iw, '05 无横向溢出', JSON.stringify(m))
  t = await text()
  log(t.includes('加载中（不阻塞填写）') && t.includes('正在按关联性查找候选人'), '05 加载态不阻塞并给骨架')
  log(t.includes('无可靠推荐') && t.includes('保持「待领取」') && t.includes('不硬给「AI 建议」'), '05 无依据不硬推荐')
  log(t.includes('模型不可用（规则降级）') && t.includes('模型暂不可用，已按规则推荐'), '05 模型不可用回落规则候选')
  log(t.includes('只读成员不可采纳') && t.includes('只有查看权限，不能指派负责人'), '05 只读成员动作禁用并写明原因')
  log(t.includes('忽略后可恢复') && t.includes('已采纳可撤销'), '05 忽略与撤销状态齐全')
  await cdp.shot('转缺陷推荐负责人-05-状态与降级-2026-12-17')

  /* ---------- 06 / 07 深色 ---------- */
  await load('dialog', '&theme=dark')
  log(await cdp.eval('document.documentElement.getAttribute("data-theme") === "dark"'), '06 深色主题生效')
  t = await text()
  log(t.includes('AI 推荐负责人') && t.includes('王强') && t.includes('待领取（不指定）'), '06 深色下推荐块可渲染')
  await cdp.shot('转缺陷推荐负责人-06-深色-转缺陷弹窗-2026-12-17')
  await load('claim', '&theme=dark')
  t = await text()
  log(t.includes('AI 推荐负责人') && t.includes('建议由 王强 处理'), '07 深色下待领取建议条可渲染')
  await cdp.shot('转缺陷推荐负责人-07-深色-待领取缺陷-2026-12-17')

  log(errors.length === 0, '零控制台/页面错误', errors.slice(0, 4).join(' | '))
} catch (e) {
  console.error('ERROR', e)
  fail++
} finally {
  try { chrome.kill('SIGTERM') } catch {}
  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}
