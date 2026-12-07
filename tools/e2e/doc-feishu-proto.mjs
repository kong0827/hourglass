/* 文档阅读页（飞书式）原型验证：无外部依赖，Node 24 + CDP 驱动本机 Chrome
   用法：node tools/e2e/doc-feishu-proto.mjs
   输出：docs/audit/prototypes/doc-feishu-2026-12-06/*.png + 断言结果 */
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const HTML = join(ROOT, 'docs/audit/prototypes/doc-reader-feishu-2026-12-06.html')
const OUT = join(ROOT, 'docs/audit/prototypes/doc-feishu-2026-12-06')
const PORT = 9362
const sleep = ms => new Promise(r => setTimeout(r, ms))
let pass = 0, fail = 0
const log = (ok, name, extra = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  => ' + extra : '')); ok ? pass++ : fail++ }

mkdirSync(OUT, { recursive: true })
const profile = mkdtempSync(join(tmpdir(), 'hg-doc-feishu-'))
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--hide-scrollbars', '--allow-file-access-from-files',
  '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
  '--window-size=1440,1000', 'about:blank'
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
  async waitFor(expression, timeoutMs = 15000) {
    const t0 = Date.now()
    for (;;) {
      let v = false
      try { v = await this.eval(expression) } catch {}
      if (v) return true
      if (Date.now() - t0 > timeoutMs) throw new Error('等待超时：' + expression)
      await sleep(120)
    }
  }
  async shot(name) {
    const r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    writeFileSync(join(OUT, name + '.png'), Buffer.from(r.data, 'base64'))
  }
}

const errors = []
const selectText = needle => `(() => {
  const body = document.getElementById('docBody');
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const i = n.nodeValue.indexOf(${JSON.stringify(needle)});
    if (i >= 0) {
      body.focus();
      const r = document.createRange();
      r.setStart(n, i); r.setEnd(n, i + ${needle.length});
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      document.dispatchEvent(new Event('selectionchange'));
      return true;
    }
  }
  return false;
})()`

try {
  await waitDevtools()
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const page = targets.find(t => t.type === 'page')
  const cdp = await CDP.connect(page.webSocketDebuggerUrl)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Log.enable')
  cdp.on(m => {
    if (m.method === 'Runtime.exceptionThrown') errors.push('exception: ' + (m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text))
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push('log: ' + m.params.entry.text)
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console: ' + m.params.args.map(a => a.value || a.description).join(' '))
  })

  const url = pathToFileURL(HTML).href
  const load = async (query = '') => {
    await cdp.send('Page.navigate', { url: url + query })
    await cdp.waitFor('!!document.querySelector(".thread")')
    await sleep(200)
  }
  const overflow = () => cdp.eval('(() => ({ iw: innerWidth, sw: document.documentElement.scrollWidth, stage: document.getElementById("stage").getBoundingClientRect().width }))()')

  /* ---------- 桌面 1440：默认编辑态 ---------- */
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await load('')
  let m = await overflow()
  log(m.sw <= m.iw, '桌面无横向溢出', JSON.stringify(m))
  log(await cdp.eval('getComputedStyle(document.getElementById("comments")).display !== "none"'), '评论栏默认打开')
  log(await cdp.eval('getComputedStyle(document.getElementById("fmtbar")).display !== "none"'), '编辑态显示格式工具条')
  log(await cdp.eval('document.querySelectorAll("#cmtScroll .thread").length') === 4, '未解决筛选默认 4 条讨论')
  log(await cdp.eval('document.getElementById("cmtTotal").textContent') === '5', '评论总数 5')
  log((await cdp.eval('document.getElementById("cmtSub").textContent')).includes('4 条未解决 · 共 8 条回复'), '计数口径：4 未解决 / 8 回复')
  log(await cdp.eval('document.getElementById("topCmtCount").textContent') === '4', '顶栏评论角标=未解决数')
  log(await cdp.eval('document.getElementById("docBody").getAttribute("contenteditable")') === 'true', '正文可直接编辑')
  log(await cdp.eval('document.getElementById("docTitle").getAttribute("contenteditable")') === 'true', '标题可直接编辑')
  log(await cdp.eval('(document.getElementById("modeLabel")||{}).textContent') === '编辑', '顶栏有编辑/阅读状态入口，默认编辑')
  const geo = () => cdp.eval('(() => { const sel=[".topbar",".outline",".doc","#docTitle","#docBody","#comments"]; const o={}; sel.forEach(function(s){ const r=document.querySelector(s).getBoundingClientRect(); o[s]=[Math.round(r.x*10)/10,Math.round(r.y*10)/10,Math.round(r.width*10)/10,Math.round(r.height*10)/10]; }); return o; })()')
  const geoEdit = await geo()
  log(await cdp.eval('document.querySelectorAll("#docBody mark.anno").length') === 3, '正文 3 处批注锚点')
  log(await cdp.eval('!!document.querySelector("[data-more]")'), 't2 折叠回复可展开（多轮）')
  log(await cdp.eval('!!document.querySelector("[data-reply]")'), '任意评论可回复')
  log((await cdp.eval('document.getElementById("saveText").textContent')).includes('已保存'), '自动保存状态可见')
  await cdp.shot('desktop-1440-default')

  /* ---------- 编辑 → 阅读：只切能力，版面零位移 ---------- */
  await cdp.eval('document.getElementById("modeBtn").click()')
  await sleep(160)
  log(await cdp.eval('!document.getElementById("modeMenu").hidden'), '编辑按钮展开编辑/阅读菜单')
  log(await cdp.eval('!!document.querySelector("#modeMenu [data-mode=read]") && !!document.querySelector("#modeMenu [data-mode=edit]")'), '菜单含编辑 / 阅读两项')
  await cdp.shot('desktop-1440-mode-menu')
  await cdp.eval('document.querySelector("#modeMenu [data-mode=read]").click()')
  await sleep(220)
  const geoRead = await geo()
  const sameGeo = Object.keys(geoEdit).every(k => geoEdit[k].every((v, i) => Math.abs(v - geoRead[k][i]) < 0.6))
  log(sameGeo, '切换阅读后栏宽/位置完全不变（零抖动）', JSON.stringify({ edit: geoEdit['.doc'], read: geoRead['.doc'] }))
  log(await cdp.eval('getComputedStyle(document.getElementById("fmtbar")).display === "none"'), '阅读态收起格式工具条')
  log(await cdp.eval('document.getElementById("docBody").getAttribute("contenteditable")') === 'false', '阅读态正文不可编辑')
  log(await cdp.eval('getComputedStyle(document.getElementById("outline")).display !== "none"'), '阅读态不影响左侧大纲')
  log(await cdp.eval('getComputedStyle(document.getElementById("comments")).display !== "none"'), '阅读态不影响评论栏')
  log(await cdp.eval('document.querySelectorAll("#cmtScroll .thread").length') === 4, '阅读态评论列表保持原样')
  log(await cdp.eval('!!document.getElementById("composerInput")'), '阅读态仍可评论')
  log(await cdp.eval('(document.getElementById("modeLabel")||{}).textContent') === '阅读', '状态入口显示阅读')
  await sleep(2300)
  await cdp.shot('desktop-1440-read-mode')
  /* 阅读态选中文字：只留评论，不出现格式命令 */
  await cdp.eval(selectText('收银台支付失败后'))
  await sleep(220)
  log(await cdp.eval('!document.getElementById("selToolbar").hidden'), '阅读态选中文字出现工具条')
  log(await cdp.eval('getComputedStyle(document.querySelector("#selToolbar [data-cmd=bold]")).display === "none"'), '阅读态不出现加粗等格式命令')
  log(await cdp.eval('getComputedStyle(document.querySelector("#selToolbar [data-comment-sel]")).display !== "none"'), '阅读态保留「评论」动作')
  await cdp.shot('desktop-1440-read-select')
  await cdp.eval('document.getElementById("modeBtn").click()')
  await sleep(120)
  await cdp.eval('document.querySelector("#modeMenu [data-mode=edit]").click()')
  await sleep(220)
  const geoBack = await geo()
  const sameBack = Object.keys(geoEdit).every(k => geoEdit[k].every((v, i) => Math.abs(v - geoBack[k][i]) < 0.6))
  log(sameBack, '切回编辑后版面仍与初始一致', JSON.stringify(geoBack['.doc']))
  log(await cdp.eval('document.getElementById("docBody").getAttribute("contenteditable")') === 'true', '切回编辑后正文可编辑')
  log(await cdp.eval('getComputedStyle(document.getElementById("fmtbar")).display !== "none"'), '切回编辑后工具条恢复')
  await cdp.eval('window.getSelection().removeAllRanges()')
  await cdp.eval('document.getElementById("selToolbar").hidden = true')
  await sleep(2300)

  /* ---------- 选中文字 → 工具条 / 加粗 ---------- */
  log(await cdp.eval(selectText('收银台支付失败后')), '可选中正文文字')
  await sleep(220)
  log(await cdp.eval('!document.getElementById("selToolbar").hidden'), '选中后出现浮动工具条')
  log(await cdp.eval('!!document.querySelector("#selToolbar [data-comment-sel]")'), '工具条含「评论」动作')
  await cdp.shot('desktop-1440-selection')
  await cdp.eval('document.querySelector("#selToolbar [data-cmd=bold]").click()')
  await sleep(120)
  log(await cdp.eval('document.queryCommandState("bold")') === true, '加粗命令生效且无模式切换')
  await load('')   // 还原文档

  /* ---------- 选中文字发评论（内联批注） ---------- */
  log(await cdp.eval(selectText('保证用户侧不会被无限重试打扰')), '选中待批注文字')
  await sleep(200)
  await cdp.eval('document.querySelector("#selToolbar [data-comment-sel]").click()')
  await sleep(250)
  log(await cdp.eval('!!document.querySelector(".draft-box textarea")'), '选中后生成引用草稿')
  log(await cdp.eval('document.querySelectorAll("#docBody mark.anno").length') === 4, '正文新增批注锚点')
  log(await cdp.eval('document.getElementById("cmtTotal").textContent') === '6', '草稿计入讨论数')
  await cdp.shot('desktop-1440-comment-draft')
  await cdp.eval('(() => { const ta = document.querySelector(".draft-box textarea"); ta.value = "这里补充一句：异步补单的最终结果也要写进订单详情，避免用户只能看通知。"; document.querySelector(".draft-box [data-send-reply]").click(); })()')
  await sleep(250)
  log(!(await cdp.eval('!!document.querySelector(".draft-box")')), '草稿发表后收起编辑框')
  log((await cdp.eval('document.querySelector("#cmtScroll .thread").textContent')).includes('异步补单的最终结果'), '新评论进入列表顶部')
  log(await cdp.eval('document.getElementById("topCmtCount").textContent') === '5', '顶栏角标随评论增加')
  await sleep(2300)
  await cdp.shot('desktop-1440-comment-added')

  /* ---------- 多轮回复：在深层回复下继续回复 ---------- */
  const beforeReplies = await cdp.eval('document.querySelectorAll("[data-cid=t1] .reply").length')
  await cdp.eval('document.querySelector("[data-cid=r1111] [data-reply]").click()')
  await sleep(150)
  log(await cdp.eval('!!document.querySelector("[data-cid=r1111] .reply-box")'), '深层回复也可继续回复（多轮）')
  await cdp.eval('(() => { const ta = document.querySelector("[data-cid=r1111] .reply-box textarea"); ta.value = "补一条：轮询超时后仍需在订单详情展示最终状态，避免用户来回切换。"; document.querySelector("[data-cid=r1111] .reply-box [data-send-reply]").click(); })()')
  await sleep(250)
  const afterReplies = await cdp.eval('document.querySelectorAll("[data-cid=t1] .reply").length')
  log(afterReplies === beforeReplies + 1, '多轮回复写入第 4 层', `${beforeReplies} -> ${afterReplies}`)
  log((await cdp.eval('document.getElementById("cmtSub").textContent')).includes('共 9 条回复'), '回复总数更新为 9')
  await sleep(2300)
  await cdp.shot('desktop-1440-multiround')

  /* ---------- 展开折叠回复 ---------- */
  log(await cdp.eval('document.querySelectorAll("[data-cid=t2] .reply").length') === 1, 't2 默认只露最新 1 条回复')
  await cdp.eval('document.querySelector("[data-more]").click()')
  await sleep(150)
  log(await cdp.eval('document.querySelectorAll("[data-cid=t2] .reply").length') === 3, '展开后 t2 显示全部 3 条回复')

  /* ---------- 解决 / 重新打开 ---------- */
  await cdp.eval('document.querySelector("[data-resolve=t1]").click()')
  await sleep(200)
  log(await cdp.eval('document.querySelectorAll("#cmtScroll .thread").length') === 4, '解决后未解决列表少一条')
  log(await cdp.eval('document.querySelector("mark[data-thread=t1]").classList.contains("is-resolved")'), '正文锚点同步为已解决样式')
  await cdp.eval('document.querySelector("#filterSeg [data-filter=all]").click()')
  await sleep(150)
  log(await cdp.eval('document.querySelectorAll("#cmtScroll .thread").length') === 6, '「全部」显示 6 条讨论')
  log((await cdp.eval('document.querySelector("[data-cid=t1]").textContent')).includes('已解决'), '已解决徽标可见')
  await sleep(2300)
  await cdp.shot('desktop-1440-resolved-all')

  /* ---------- 只读成员 ---------- */
  await cdp.eval('document.querySelector("#permSeg [data-perm=ro]").click()')
  await sleep(150)
  log(await cdp.eval('document.getElementById("docBody").getAttribute("contenteditable")') === 'false', '只读成员不可编辑正文')
  log(await cdp.eval('getComputedStyle(document.getElementById("fmtbar")).display === "none"'), '只读成员不显示格式工具条')
  log(await cdp.eval('getComputedStyle(document.querySelector(".ro-banner")).display !== "none"'), '只读横幅提示可见')
  log(await cdp.eval('document.querySelectorAll(".ro-chip").length === 1 && getComputedStyle(document.querySelector(".ro-chip")).display !== "none"'), '顶栏出现仅阅读标记')
  log(await cdp.eval('document.querySelectorAll("#cmtScroll [data-resolve]").length') === 0, '只读成员看不到解决/转工作项')
  log(await cdp.eval('!!document.getElementById("composerInput")'), '只读成员仍可评论')
  log(await cdp.eval('(document.getElementById("modeLabel")||{}).textContent') === '仅阅读', '状态入口显示仅阅读')
  await cdp.shot('desktop-1440-readonly')
  /* 只读成员选中文字：仍可发评论 */
  await cdp.eval(selectText('收银台支付失败后'))
  await sleep(220)
  log(await cdp.eval('!document.getElementById("selToolbar").hidden && getComputedStyle(document.querySelector("#selToolbar [data-comment-sel]")).display !== "none"'), '只读成员选中文字可评论')
  await cdp.shot('desktop-1440-readonly-select')
  await cdp.eval('document.getElementById("selToolbar").hidden = true')
  await cdp.eval('document.querySelector("#permSeg [data-perm=rw]").click()')
  await sleep(150)

  /* ---------- 平板 1024 ---------- */
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 940, deviceScaleFactor: 1, mobile: false })
  await load('?device=tablet')
  m = await overflow()
  log(m.sw <= m.iw, '平板无横向溢出', JSON.stringify(m))
  log(await cdp.eval('getComputedStyle(document.getElementById("comments")).display !== "none"'), '平板评论栏仍默认打开')
  log(await cdp.eval('getComputedStyle(document.getElementById("fmtbar")).display !== "none"'), '平板编辑态仍有工具条')
  await cdp.shot('tablet-1024')

  /* ---------- 手机 390 ---------- */
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true })
  await load('?device=mobile')
  m = await overflow()
  log(m.sw <= m.iw, '手机无横向溢出', JSON.stringify(m))
  log(await cdp.eval('document.getElementById("docBody").getAttribute("contenteditable")') === 'true', '手机端正文仍直接可编辑')
  log(await cdp.eval('getComputedStyle(document.getElementById("outlineBtn")).display !== "none"'), '手机端有大纲入口')
  log(await cdp.eval('getComputedStyle(document.getElementById("fmtbar")).display !== "none"'), '手机端编辑态有工具条')
  const peekH = await cdp.eval('document.getElementById("comments").getBoundingClientRect().height')
  log(peekH > 40 && peekH < 80, '评论栏以底部条常驻', String(Math.round(peekH)))
  await cdp.shot('mobile-390-peek')
  await cdp.eval('document.getElementById("cmtToggle").click()')
  await sleep(350)
  const sheetH = await cdp.eval('document.getElementById("comments").getBoundingClientRect().height')
  log(sheetH > 420, '点评论展开底部讨论面板', String(Math.round(sheetH)))
  log(await cdp.eval('getComputedStyle(document.querySelector("#comments .cmt-tabs")).display !== "none"'), '展开后有筛选与列表')
  await cdp.shot('mobile-390-sheet')
  await cdp.eval('document.getElementById("sheetGrip").click()')
  await sleep(300)
  log((await cdp.eval('document.getElementById("comments").getBoundingClientRect().height')) < 80, '收起后回到常驻条')

  /* ---------- 手机大纲 ---------- */
  await cdp.eval('document.getElementById("outlineBtn").click()')
  await sleep(250)
  log(await cdp.eval('document.getElementById("outline").classList.contains("open")'), '手机端可打开文档大纲')
  const scrimInfo = await cdp.eval('(() => { const s=document.getElementById("scrim"); const r=s.getBoundingClientRect(); const t=document.elementFromPoint(330, 420); return { w: Math.round(r.width), h: Math.round(r.height), op: getComputedStyle(s).opacity, top: t ? (t.id || t.className) : null }; })()')
  log(scrimInfo.w >= 386 && scrimInfo.op === '1' && scrimInfo.top === 'scrim', '大纲浮层有全屏遮罩', JSON.stringify(scrimInfo))
  await cdp.shot('mobile-390-tree')
  await cdp.eval('document.getElementById("scrim").click()')
  await sleep(200)

  log(errors.length === 0, '零控制台/页面错误', errors.slice(0, 4).join(' | '))
} catch (e) {
  console.error('ERROR', e)
  fail++
} finally {
  try { chrome.kill('SIGTERM') } catch {}
  console.log(`\n${pass} passed, ${fail} failed`)
  process.exit(fail ? 1 : 0)
}
