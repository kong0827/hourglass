/* 添加成员弹窗与成员项目权限一次保存：真实 Chrome / CDP 验收。 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = (process.env.E2E_BASE || 'http://127.0.0.1:8081/hourglass').replace(/\/+$/, '');
const USER = process.env.E2E_USER;
const PASS = process.env.E2E_PASS;
if (!USER || !PASS) throw new Error('请通过 E2E_USER / E2E_PASS 提供本机验收账号');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const candidates = [
  process.env.CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium'
].filter(Boolean);
const chrome = candidates.find(bin => {
  const result = spawnSync(bin, ['--version'], { encoding: 'utf8' });
  return !result.error && result.status === 0;
});
if (!chrome) throw new Error('找不到 Chrome / Chromium');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hg-member-p0-'));
const child = spawn(chrome, [
  '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu',
  '--disable-extensions', '--window-size=1440,900', 'about:blank'
], { stdio: 'ignore' });

let ws;
let failed = 0;
const exceptions = [];
const assert = (condition, message) => {
  console.log((condition ? '  PASS ' : '  FAIL ') + message);
  if (!condition) failed++;
};

try {
  let port = 0;
  for (let i = 0; i < 100 && !port; i++) {
    try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); }
    catch { await sleep(100); }
  }
  if (!port) throw new Error('Chrome DevTools 未就绪');
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      exceptions.push(message.params.exceptionDetails.text);
    }
  });
  const send = (method, params = {}, sessionId) => {
    const nextId = ++id;
    ws.send(JSON.stringify({ id: nextId, method, params, sessionId }));
    return new Promise((resolve, reject) => pending.set(nextId, { resolve, reject }));
  };
  const target = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  for (const domain of ['Page', 'Runtime']) await send(`${domain}.enable`, {}, sessionId);
  const call = (method, params = {}) => send(method, params, sessionId);
  const evaluate = async expression => {
    const response = await call('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true, userGesture: true
    });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
    return response.result.value;
  };
  const wait = async (expression, label) => {
    for (let i = 0; i < 120; i++) {
      try { if (await evaluate(expression)) return; } catch { /* 页面仍在切换 */ }
      await sleep(150);
    }
    throw new Error('超时：' + label);
  };
  const screenshot = async name => {
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 80))))');
    const result = await call('Page.captureScreenshot', { format: 'png' });
    const file = `/tmp/hg-member-p0-${name}.png`;
    fs.writeFileSync(file, Buffer.from(result.data, 'base64'));
    console.log('  SHOT ' + file);
  };

  await call('Page.navigate', { url: BASE + '/login.html' });
  await wait("!!document.getElementById('loginForm')", '登录页');
  await evaluate(`(() => {
    const set = (id, value) => {
      const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set('uName', ${JSON.stringify(USER)});
    set('uPass', ${JSON.stringify(PASS)});
    document.getElementById('btnLogin').click();
    return true;
  })()`);
  await wait("location.pathname.indexOf('/login') === -1 && document.body.dataset.view", '登录完成');
  await wait("import('./js/core/state.js').then(({ rt }) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)", '应用初始化');

  const workspaceId = await evaluate(`import('./js/core/api.js').then(({ API }) => API.get('/api/workspaces')).then(rows => {
    const workspace = (rows || []).find(item => item.type !== 'personal' && (item.myRole === 'owner' || item.myRole === 'admin'));
    return workspace ? workspace.id : null;
  })`);
  if (!workspaceId) throw new Error('没有可管理的共享空间');
  await evaluate(`import('./js/core/api.js').then(({ API }) => API.post('/api/workspaces/${workspaceId}/select', {}))`);
  await call('Page.navigate', { url: BASE + '/#/settings' });
  await wait(`import('./js/core/state.js').then(({ rt }) => rt.currentWs && rt.currentWs.id === '${workspaceId}' && rt.reqsLoaded)`, '切换空间');
  await evaluate("import('./js/core/router.js').then(router => router.showView('settings')).then(() => import('./js/views/settings.js')).then(module => module.setSettingsTab('members'))");
  await wait("!!document.querySelector('#wsMemberList [data-member-access]')", '成员列表');

  await evaluate(`(async () => {
    const { API } = await import('./js/core/api.js');
    window.__memberP0Puts = [];
    const original = API.put.bind(API);
    API.put = (url, body) => {
      window.__memberP0Puts.push({ url, body });
      return original(url, body);
    };
    return true;
  })()`);
  await evaluate("document.querySelector('#wsMemberList [data-member-access]').click()");
  await wait("!!document.querySelector('#memberAccessPop:not([hidden])')", '项目权限浮层');
  const original = await evaluate(`(() => {
    const pop = document.getElementById('memberAccessPop');
    return [...pop.querySelectorAll('[data-pop-project]')].map(select => ({ id: select.dataset.popProject, value: select.value }));
  })()`);
  assert(original.length > 0, '权限浮层加载全部项目');
  const changedValue = original[0].value === 'read' ? 'test' : 'read';
  await evaluate(`(() => {
    const select = document.querySelector('#memberAccessPop [data-pop-project]');
    select.value = ${JSON.stringify(changedValue)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await sleep(250);
  assert(await evaluate("window.__memberP0Puts.filter(item => item.url.endsWith('/project-access')).length === 0"), '修改下拉不发保存请求');
  await evaluate("document.querySelector('#memberAccessPop [data-pop-save]').click()");
  await wait("document.getElementById('memberAccessPop').hidden", '一次保存完成');
  const saves = await evaluate("window.__memberP0Puts.filter(item => item.url.endsWith('/project-access'))");
  assert(saves.length === 1, '保存只发一次项目权限请求');
  assert(saves[0] && saves[0].body.grants.length === original.length, '一次请求包含全部项目');
  assert(saves[0] && saves[0].body.grants[0].access === changedValue, '请求携带修改后的权限');
  await screenshot('popover-saved-1440');

  await evaluate("document.querySelector('#wsMemberList [data-member-access]').click()");
  await wait("!!document.querySelector('#memberAccessPop:not([hidden])')", '重新打开权限浮层');
  await evaluate(`(() => {
    const values = ${JSON.stringify(original)};
    values.forEach(item => {
      const select = document.querySelector('#memberAccessPop [data-pop-project="' + item.id + '"]');
      select.value = item.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    return true;
  })()`);
  await evaluate("document.querySelector('#memberAccessPop [data-pop-save]').click()");
  await wait("document.getElementById('memberAccessPop').hidden", '还原项目权限');

  await evaluate("document.querySelector('#wsMemberList [data-member-access]').click()");
  await wait("!!document.querySelector('#memberAccessPop:not([hidden])')", '取消验证浮层');
  await evaluate(`(() => {
    const select = document.querySelector('#memberAccessPop [data-pop-project]');
    select.value = ${JSON.stringify(changedValue)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('#memberAccessPop [data-pop-cancel]').click();
    return true;
  })()`);
  await wait("document.getElementById('dlgConfirm').classList.contains('open')", '未保存确认');
  assert(await evaluate("document.getElementById('dlgConfirmTitle').textContent.includes('放弃未保存')"), '取消前提示放弃未保存改动');
  await evaluate("document.getElementById('dlgConfirmCancel').click()");
  await wait("!document.getElementById('dlgConfirm').classList.contains('open')", '继续编辑');
  assert(await evaluate("!document.getElementById('memberAccessPop').hidden"), '继续编辑保留浮层与草稿');
  await evaluate("document.querySelector('#memberAccessPop [data-pop-cancel]').click()");
  await wait("document.getElementById('dlgConfirm').classList.contains('open')", '再次取消');
  await evaluate("document.getElementById('dlgConfirmOk').click()");
  await wait("document.getElementById('memberAccessPop').hidden", '放弃改动并关闭');

  await evaluate("document.getElementById('btnInviteGen').click()");
  await wait("document.getElementById('dlgInviteCreate').classList.contains('open') && !!document.querySelector('#inviteGrantList [data-grant-pid]')", '添加成员弹窗');
  const invite = await evaluate(`(() => {
    const dialog = document.getElementById('dlgInviteCreate');
    const rows = [...dialog.querySelectorAll('#inviteGrantList [data-grant-pid]')];
    return {
      title: dialog.querySelector('h2').textContent.trim(),
      text: dialog.innerText,
      rows: rows.length,
      defaultHidden: rows.every(row => row.querySelector('[aria-pressed="true"]')?.dataset.grantAccess === 'none'),
      hasTest: rows.length > 0 && !!rows[0].querySelector('[data-grant-access="test"]')
    };
  })()`);
  assert(invite.title === '添加成员', '邀请入口统一为添加成员');
  assert(invite.text.includes('新成员默认不参与任何项目'), '弹窗说明默认无项目权限');
  assert(invite.text.includes('项目角色仅用于展示') && invite.text.includes('不影响权限'), '弹窗说明项目角色不授权');
  assert(invite.defaultHidden, '邀请项目默认全部不可见');
  assert(invite.hasTest, '邀请预分配提供可测试');
  await evaluate("document.querySelector('#inviteGrantList [data-grant-pid] [data-grant-access=\"test\"]').click()");
  assert(await evaluate("document.getElementById('inviteGrantSummary').textContent.includes('可测试 1')"), '可选择可测试并更新摘要');
  await screenshot('invite-1440');
  await evaluate("document.getElementById('dlgInviteCreateCancel').click()");

  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(300);
  await evaluate("document.querySelector('#wsMemberList [data-member-access]').click()");
  await wait("!!document.querySelector('#memberAccessPop:not([hidden])')", '窄屏权限浮层');
  const mobilePopover = await evaluate(`(() => {
    const pop = document.getElementById('memberAccessPop');
    const rect = pop.getBoundingClientRect();
    return { left: rect.left, right: rect.right, width: rect.width, overflow: pop.scrollWidth - pop.clientWidth, pageOverflow: document.documentElement.scrollWidth - innerWidth };
  })()`);
  assert(mobilePopover.left >= 0 && mobilePopover.right <= 391 && mobilePopover.overflow <= 1, '390 权限浮层不溢出');
  assert(mobilePopover.pageOverflow <= 1, '390 成员页无横向溢出');
  await screenshot('popover-390');
  await evaluate("document.querySelector('#memberAccessPop [data-pop-close]').click()");
  await evaluate("document.getElementById('btnInviteGen').click()");
  await wait("document.getElementById('dlgInviteCreate').classList.contains('open') && !!document.querySelector('#inviteGrantList [data-grant-pid]')", '窄屏添加成员弹窗');
  const mobileInvite = await evaluate(`(() => {
    const sheet = document.querySelector('#dlgInviteCreate .grant-sheet');
    const rect = sheet.getBoundingClientRect();
    return { left: rect.left, right: rect.right, overflow: sheet.scrollWidth - sheet.clientWidth };
  })()`);
  assert(mobileInvite.left >= 0 && mobileInvite.right <= 391 && mobileInvite.overflow <= 1, '390 添加成员弹窗不溢出');
  await screenshot('invite-390');
  await evaluate("document.getElementById('dlgInviteCreateCancel').click()");

  assert(exceptions.length === 0, '页面零运行异常' + (exceptions.length ? '：' + exceptions.join(' | ') : ''));
  console.log(failed ? `结果：${failed} 项失败` : '结果：全部通过');
} catch (error) {
  failed++;
  console.log('  ERROR ' + (error.message || error));
} finally {
  if (ws) ws.close();
  child.kill();
  process.exit(failed ? 1 : 0);
}
