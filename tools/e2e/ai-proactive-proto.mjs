/* AI 主动推荐 / 主动关联 / 下一步 原型验证与截图：无外部依赖，Node 24 + CDP 驱动本机 Chrome
   用法：node tools/e2e/ai-proactive-proto.mjs
   输出：docs/preview/AI主动推荐与下一步-*.png + 断言结果 */
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const HTML = join(ROOT, 'docs/preview/AI主动推荐与下一步-原型-2026-12-17.html')
const OUT = join(ROOT, 'docs/preview')
const PORT = 9365
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const log = (ok, name, extra = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  => ' + extra : '')); ok ? pass++ : fail++ }

const profile = mkdtempSync(join(tmpdir(), 'hg-ai-proto-'))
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
  await sleep(260)
}
const overflow = () => cdp.eval('(() => ({ iw: innerWidth, sw: document.documentElement.scrollWidth, cw: document.getElementById("content").clientWidth, ch: document.getElementById("content").scrollHeight }))()')
const click = sel => cdp.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if(!el) return false; el.click(); return true; })()`)
const bodyText = () => cdp.eval('document.getElementById("content").innerText + "\\n" + (document.getElementById("aiCol").classList.contains("hidden") ? "" : document.getElementById("aiBody").innerText)')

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

  /* ---------- 01 对象页建议条 ---------- */
  await load('sbar')
  let m = await overflow()
  log(m.sw <= m.iw, '01 无横向溢出', JSON.stringify(m))
  let t = await bodyText()
  log(t.includes('2 条建议') && t.includes('关联 3 个相关对象') && t.includes('查看并关联'), '01 建议条列出 2 条建议与依据')
  log(t.includes('关联 3 个相关对象：2 个工作项、1 份文档'), '01 建议条带对象与数量依据')
  await cdp.shot('AI主动推荐与下一步-01-对象页建议条-2026-12-17')
  await click('[data-act="sbar-ignore"][data-item="dup"]')
  await sleep(80)
  log((await bodyText()).includes('1 条建议'), '01 忽略单条后只剩 1 条')
  await click('[data-act="sbar-adopt"]')
  await sleep(80)
  t = await bodyText()
  log(t.includes('已关联') && t.includes('撤销'), '01 采纳后显示已关联并可撤销')
  await cdp.shot('AI主动推荐与下一步-01b-建议条已采纳-2026-12-17')
  await click('[data-act="sbar-undo"]')
  await sleep(60)
  log((await bodyText()).includes('条建议'), '01 撤销后回到建议列表')

  /* ---------- 02 统一推荐关联条 ---------- */
  await load('linkbar')
  m = await overflow()
  log(m.sw <= m.iw, '02 无横向溢出', JSON.stringify(m))
  t = await bodyText()
  log(t.includes('推荐关联') && t.includes('建议核对') && t.includes('订单审批接口说明'), '02 推荐关联条列出 4 项且有弱匹配标')
  log(t.includes('关联所选（0）') && await cdp.eval('document.querySelector("[data-act=link-apply]").disabled === true'), '02 默认不勾选、确认按钮禁用')
  await cdp.shot('AI主动推荐与下一步-02-统一推荐关联条-2026-12-17')
  await cdp.eval('document.querySelector(\'input[data-cb="link"][data-id="doc"]\').click()')
  await sleep(80)
  log((await bodyText()).includes('关联所选（1）') && await cdp.eval('document.querySelector("[data-act=link-apply]").disabled === false'), '02 勾选后按钮可用并计数')
  await click('[data-act="link-apply"]')
  await sleep(80)
  t = await bodyText()
  log(t.includes('已关联 1 项') && t.includes('订单审批接口说明'), '02 采纳后显示已关联对象与撤销')
  await cdp.shot('AI主动推荐与下一步-02b-关联条已采纳-2026-12-17')
  await click('[data-act="link-undo"]')
  await sleep(60)
  await click('[data-act="link-ignore-all"]')
  await sleep(60)
  log((await bodyText()).includes('已忽略推荐关联') && (await bodyText()).includes('恢复推荐'), '02 全部忽略后可恢复')

  /* ---------- 03 / 04 下一步上下文化 ---------- */
  await load('next')
  m = await overflow()
  log(m.sw <= m.iw, '03 无横向溢出', JSON.stringify(m))
  t = await bodyText()
  log(t.includes('下一步') && t.includes('AI 拆解任务') && t.includes('加入版本 V2.4') && t.includes('更多'), '03 结果卡按需求上下文给出主按钮与更多')
  await cdp.shot('AI主动推荐与下一步-03-下一步-结果卡-2026-12-17')
  log(await cdp.eval('(() => { const b = document.querySelector("[data-act=next-more]"); b && b.click(); return true; })()'), '可展开更多')
  await sleep(80)
  m = await overflow()
  log(m.sw <= m.iw, '03 更多展开后无横向溢出', JSON.stringify(m))
  log((await bodyText()).includes('发起评审') && (await bodyText()).includes('生成测试用例初稿'), '03 更多里收起次要动作')
  await cdp.shot('AI主动推荐与下一步-03b-下一步-更多菜单-2026-12-17')
  await cdp.eval('document.querySelector("[data-act=next-more]").click()')
  await sleep(60)
  await click('[data-act="next-draft"]')
  await sleep(120)
  t = await bodyText()
  log(t.includes('任务拆解草稿') && t.includes('确认创建 5 条任务') && t.includes('确认前不写库'), '04 点 AI 拆解后出草稿并更新下一步')
  await cdp.shot('AI主动推荐与下一步-04-下一步-连续拆解-2026-12-17')
  await click('[data-act="next-confirm"]')
  await sleep(120)
  t = await bodyText()
  log(t.includes('已创建 5 条工作项') && t.includes('生成测试用例初稿'), '04 确认后回执并继续推荐下一步')

  /* ---------- 05 保存后下一步链路 ---------- */
  await load('after')
  m = await overflow()
  log(m.sw <= m.iw, '05 无横向溢出', JSON.stringify(m))
  t = await bodyText()
  log(t.includes('需求已保存') && t.includes('AI 拆解任务') && t.includes('加入版本 V2.4') && t.includes('发起评审'), '05 保存后下一步条出现三项')
  await click('[data-act="after-split"]')
  await sleep(120)
  t = await bodyText()
  log(t.includes('任务拆解草稿') && t.includes('确认创建 5 条任务'), '05 点 AI 拆解后草稿进面板、下一步变为确认')
  await cdp.shot('AI主动推荐与下一步-05-保存后-下一步与草稿-2026-12-17')
  await click('[data-act="after-confirm"]')
  await sleep(120)
  t = await bodyText()
  log(t.includes('已创建 5 条工作项') && t.includes('下一步'), '05 确认后回执且下一步继续可用')
  await cdp.shot('AI主动推荐与下一步-05b-保存后-已创建继续下一步-2026-12-17')
  await click('[data-act="after-collapse"]')
  await sleep(60)
  log((await bodyText()).includes('下一步已收起'), '05 下一步条可收起并能重新展开')

  /* ---------- 06 测试失败转缺陷 ---------- */
  await load('fail')
  m = await overflow()
  log(m.sw <= m.iw, '06 无横向溢出', JSON.stringify(m))
  t = await bodyText()
  log(t.includes('已记录失败') && t.includes('转缺陷并带入失败信息') && t.includes('相似失败（2）'), '06 失败后下一步条与相似失败')
  log(t.includes('转缺陷') && t.includes('来自执行记录') && t.includes('环境与附件'), '06 转缺陷草稿带入步骤 / 环境 / 截图')
  await cdp.shot('AI主动推荐与下一步-06-测试失败-转缺陷带入-2026-12-17')
  await click('[data-act="fail-create"]')
  await sleep(120)
  t = await bodyText()
  log(t.includes('已创建缺陷 DEF-2052') && t.includes('下一步'), '06 创建缺陷后回执并推荐下一步')
  log(!t.includes('转缺陷 · 确认后写入'), '06 创建后不再显示草稿表单')
  await cdp.shot('AI主动推荐与下一步-06b-测试失败-缺陷已创建-2026-12-17')

  /* ---------- 07 缺陷修复后回归 ---------- */
  await load('fix')
  m = await overflow()
  log(m.sw <= m.iw, '07 无横向溢出', JSON.stringify(m))
  t = await bodyText()
  log(t.includes('建议回归这 4 条用例') && t.includes('上次失败') && t.includes('从未执行'), '07 修复后建议回归用例带上次结果')
  log(t.includes('可能与 DEF-1023') && t.includes('建验证任务并关联（4）'), '07 同时给重复缺陷建议与一键建验证任务')
  await cdp.shot('AI主动推荐与下一步-07-缺陷修复-回归建议-2026-12-17')
  await click('[data-act="fix-create"]')
  await sleep(100)
  t = await bodyText()
  log(t.includes('已创建验证任务 WI-1290') && t.includes('撤销'), '07 建验证任务后可撤销')
  await cdp.shot('AI主动推荐与下一步-07b-缺陷修复-已验证任务-2026-12-17')
  await click('[data-act="fix-undo"]')
  await sleep(60)
  log((await bodyText()).includes('建议回归这 4 条用例'), '07 撤销后恢复建议')

  /* ---------- 08 版本页预检 ---------- */
  await load('version')
  m = await overflow()
  log(m.sw <= m.iw, '08 无横向溢出', JSON.stringify(m))
  t = await bodyText()
  log(t.includes('提测 / 发布前预检') && t.includes('5 项可处理') && t.includes('不阻断提测与发布'), '08 预检卡 5 项与不阻断说明')
  log(t.includes('未关联工作项 2 项') && t.includes('相关用例 6 条未执行') && t.includes('阻塞 1 项') && t.includes('未关闭严重缺陷 1 个') && t.includes('文档变更 1 份'), '08 五类预检项齐全')
  await cdp.shot('AI主动推荐与下一步-08-版本页-提测发布前预检-2026-12-17')
  await click('[data-act="pre-ignore"][data-key="scope"]')
  await sleep(80)
  t = await bodyText()
  log(t.includes('4 项可处理') && t.includes('恢复忽略（1）'), '08 忽略后计数与恢复入口同步')
  await click('[data-act="pre-restore"]')
  await sleep(80)
  log((await bodyText()).includes('5 项可处理'), '08 恢复忽略后回到 5 项')
  await click('[data-act="pre-collapse"]')
  await sleep(60)
  log(!(await bodyText()).includes('未关联工作项 2 项'), '08 预检可收起')
  await click('[data-act="pre-collapse"]')
  await sleep(60)

  /* ---------- 09 状态与降级 ---------- */
  await load('states')
  m = await overflow()
  log(m.sw <= m.iw, '09 无横向溢出', JSON.stringify(m))
  t = await bodyText()
  log(t.includes('忽略后降频') && t.includes('采纳后可撤销') && t.includes('弱匹配不默认选中') && t.includes('无建议 / 加载失败不占位'), '09 四种状态齐全')
  await cdp.shot('AI主动推荐与下一步-09-状态与降级-2026-12-17')

  /* ---------- 10 / 11 深色 ---------- */
  await load('sbar', '&theme=dark')
  log(await cdp.eval('document.documentElement.getAttribute("data-theme") === "dark"'), '10 深色主题生效')
  await cdp.shot('AI主动推荐与下一步-10-深色-对象页建议条-2026-12-17')
  await load('version', '&theme=dark')
  await cdp.shot('AI主动推荐与下一步-11-深色-版本页预检-2026-12-17')
  await load('fail', '&theme=dark')
  log((await bodyText()).includes('转缺陷并带入失败信息'), '11 深色下转缺陷场景可渲染')
  await cdp.shot('AI主动推荐与下一步-12-深色-测试失败转缺陷-2026-12-17')

  log(errors.length === 0, '零控制台/页面错误', errors.slice(0, 4).join(' | '))
} catch (e) {
  console.error('ERROR', e)
  fail++
} finally {
  try { chrome.kill('SIGTERM') } catch {}
  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}
