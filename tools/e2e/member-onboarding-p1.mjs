/* 定向邀请与自助注册：真实 Chrome / CDP 验收。 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = (process.env.E2E_BASE || 'http://127.0.0.1:18081/hourglass').replace(/\/+$/, '');
const USER = process.env.E2E_USER;
const PASS = process.env.E2E_PASS;
if (!USER || !PASS) throw new Error('请通过 E2E_USER / E2E_PASS 提供平台管理员验收账号');
const candidates = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].filter(Boolean);
const chrome = candidates.find(bin => !spawnSync(bin, ['--version'], { encoding: 'utf8' }).error);
if (!chrome) throw new Error('找不到 Chrome / Chromium');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hg-member-p1-'));
const child = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-extensions', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws, failed = 0;
const exceptions = [];
const assert = (condition, message) => { console.log((condition ? '  PASS ' : '  FAIL ') + message); if (!condition) failed++; };

try {
  let port = 0;
  for (let i = 0; i < 100 && !port; i++) {
    try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { await sleep(100); }
  }
  if (!port) throw new Error('Chrome DevTools 未就绪');
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id); pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.text);
  });
  const send = (method, params = {}, sessionId) => {
    const nextId = ++id; ws.send(JSON.stringify({ id: nextId, method, params, sessionId }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(nextId); reject(new Error('CDP 超时：' + method)); }, 20000);
      pending.set(nextId, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
    });
  };
  const target = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  for (const domain of ['Page', 'Runtime']) await send(`${domain}.enable`, {}, sessionId);
  const call = (method, params = {}) => send(method, params, sessionId);
  const evaluate = async expression => {
    const response = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (response.exceptionDetails) {
      const d = response.exceptionDetails;
      throw new Error((d.exception && (d.exception.description || d.exception.value)) || d.text || '页面脚本异常');
    }
    return response.result.value;
  };
  const wait = async (expression, label) => {
    for (let i = 0; i < 140; i++) {
      try { if (await evaluate(expression)) return; } catch { /* 页面仍在切换 */ }
      await sleep(150);
    }
    throw new Error('超时：' + label);
  };
  const shot = async name => {
    await evaluate('new Promise(resolve => setTimeout(resolve, 120))');
    const result = await call('Page.captureScreenshot', { format: 'png' });
    const file = `/tmp/hg-member-p1-${name}.png`;
    fs.writeFileSync(file, Buffer.from(result.data, 'base64'));
    console.log('  SHOT ' + file);
  };
  const login = async (username, password) => {
    await call('Page.navigate', { url: BASE + '/login.html' });
    await wait("!!document.getElementById('loginForm')", '登录页');
    await evaluate(`(() => {
      const set = (id, value) => {
        const el = document.getElementById(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      set('uName', ${JSON.stringify(username)}); set('uPass', ${JSON.stringify(password)});
      document.getElementById('btnLogin').click(); return true;
    })()`);
    try {
      await wait("location.pathname.indexOf('/login') === -1 && document.body.dataset.view", '登录完成');
    } catch (error) {
      console.log('  DEBUG ' + JSON.stringify(await evaluate("({ path: location.pathname, error: document.getElementById('loginErrMsg')?.textContent, body: document.body.innerText.slice(0, 300) })")));
      throw error;
    }
    await wait("import('./js/core/state.js').then(({ rt }) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)", '应用初始化');
  };
  const logout = async () => {
    await call('Network.clearBrowserCookies');
  };

  const stamp = Date.now().toString(36);
  const newEmail = `p1new${stamp}@example.com`;
  const newUsername = `p1n${stamp}`;
  const existingEmail = `p1old${stamp}@example.com`;
  const existingUsername = `p1o${stamp}`;
  const password = 'P1test123!';
  let workspaceId = null, selfInviteId = null, existingInviteId = null, expiredInviteId = null, newUserId = null, existingUserId = null;

  await login(USER, PASS);
  workspaceId = await evaluate(`import('./js/core/api.js').then(({ API }) => API.get('/api/workspaces')).then(rows => {
    const ws = (rows || []).find(item => item.type !== 'personal' && (item.myRole === 'owner' || item.myRole === 'admin'));
    return ws ? ws.id : null;
  })`);
  if (!workspaceId) throw new Error('没有可管理的共享空间');
  existingUserId = await evaluate(`import('./js/core/api.js').then(({ API }) => API.post('/api/admin/users', {
    username: ${JSON.stringify(existingUsername)}, password: ${JSON.stringify(password)}, displayName: 'P1已有账号', email: ${JSON.stringify(existingEmail)}, role: 'user'
  })).then(user => user.id)`);

  await evaluate(`import('./js/core/api.js').then(({ API }) => API.post('/api/workspaces/${workspaceId}/select', {}))`);
  await call('Page.navigate', { url: BASE + '/#/settings' });
  await wait(`import('./js/core/state.js').then(({ rt }) => rt.currentWs && rt.currentWs.id === '${workspaceId}' && rt.reqsLoaded)`, '设置页空间');
  await evaluate("import('./js/core/router.js').then(router => router.showView('settings')).then(() => import('./js/views/settings.js')).then(module => module.setSettingsTab('members'))");
  await wait("!!document.getElementById('btnInviteGen')", '成员设置');

  await evaluate("document.getElementById('btnInviteGen').click()");
  await wait("document.getElementById('dlgInviteCreate').classList.contains('open') && !!document.querySelector('#inviteGrantList [data-grant-pid]')", '添加成员弹窗');
  await evaluate(`(() => {
    const set = (id, value) => {
      const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set('inviteTargetEmail', ${JSON.stringify(newEmail)});
    document.querySelector('#inviteGrantList [data-grant-pid] [data-grant-access="test"]').click();
    return true;
  })()`);
  assert(await evaluate("document.getElementById('inviteTypeHint').textContent.includes('仅该邮箱可使用一次')"), '填写邮箱后切换为单次定向说明');
  await evaluate("document.getElementById('dlgInviteCreateOk').click()");
  await wait("document.getElementById('inviteList').textContent.includes('待加入') && document.getElementById('inviteList').textContent.includes('定向')", '定向邀请创建');
  selfInviteId = await evaluate(`import('./js/core/state.js').then(({ rt }) => (rt.inviteCache || []).find(v => v.targetEmail === ${JSON.stringify(newEmail)}).id)`);
  assert(!!selfInviteId, '邀请列表显示受邀邮箱与待加入状态');
  assert(await evaluate(`import('./js/core/api.js').then(({ API }) => API.get('/api/workspaces/${workspaceId}/invites')).then(rows => (rows.items || rows).find(v => v.id === ${JSON.stringify(selfInviteId)}).testGrantCount === 1)`), '定向邀请保存可测试预分配');
  await shot('invite-created-1440');

  await logout();
  await call('Page.navigate', { url: BASE + '/join.html?code=' + selfInviteId });
  await wait("!document.getElementById('stLoading').hidden === false && !document.getElementById('stOk').hidden", '加入页加载');
  assert(await evaluate("!document.getElementById('fRegister').hidden && document.getElementById('needLogin').hidden"), '无账号显示自助注册而不是联系管理员');
  assert(await evaluate("document.getElementById('targetNote').textContent.includes('仅受邀邮箱') && document.getElementById('ivTarget').textContent.includes('***@')"), '加入页说明定向约束并掩码邮箱');
  await evaluate("document.getElementById('btnRegister').click()");
  assert(await evaluate("!document.getElementById('registerErr').hidden && document.getElementById('registerErrMsg').textContent.includes('登录名')"), '注册表单拦截空登录名和密码');
  await evaluate(`(() => {
    const set = (id, value) => {
      const el = document.getElementById(id);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set('regName', 'P1自助同事'); set('regUsername', ${JSON.stringify(newUsername)}); set('regPassword', ${JSON.stringify(password)});
    document.getElementById('btnRegister').click(); return true;
  })()`);
  await wait("location.pathname.endsWith('/hourglass/') && import('./js/core/state.js').then(({ rt }) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)", '注册后自动登录进入空间');
  newUserId = await evaluate("import('./js/core/state.js').then(({ rt }) => rt.currentUser.id)");
  const selfResult = await evaluate(`import('./js/core/api.js').then(({ API }) => API.get('/api/auth/me')).then(me => ({ email: me.email }))`);
  assert(selfResult.email === newEmail, '自助注册账号写入受邀邮箱');
  await shot('self-registered-1440');

  await logout();
  await call('Page.navigate', { url: BASE + '/join.html?code=' + selfInviteId });
  await wait("document.getElementById('stOk').hidden === false && !document.getElementById('inviteClosed').hidden", '已接受邀请状态');
  assert(await evaluate("document.getElementById('fJoin').hidden && document.getElementById('inviteClosedNote').textContent.includes('已被使用')"), '已接受定向邀请不能重复加入');
  await login(USER, PASS);
  const selfAccess = await evaluate(`import('./js/core/api.js').then(({ API }) => API.get('/api/workspaces/${workspaceId}/project-access')).then(access => ({
    member: (access.members || []).find(m => m.userId === ${JSON.stringify(newUserId)}),
    grants: (access.grants || []).filter(g => g.userId === ${JSON.stringify(newUserId)})
  }))`);
  assert(selfAccess.member && selfAccess.member.projectAccessMode === 'assigned', '新成员默认按项目分配');
  assert(selfAccess.grants.some(grant => grant.access === 'test'), '注册与可测试项目授权一次生效');
  await evaluate(`import('./js/core/api.js').then(({ API }) => API.post('/api/invite/${selfInviteId}/join', {}).then(() => 'ok', e => e.message))`).then(message => assert(message.includes('已被使用'), '服务端拒绝重复使用'));

  existingInviteId = await evaluate(`import('./js/core/api.js').then(({ API }) => API.post('/api/workspaces/${workspaceId}/invites', { targetEmail: ${JSON.stringify(existingEmail)} })).then(v => v.id)`);
  await call('Page.navigate', { url: BASE + '/join.html?code=' + existingInviteId });
  await wait("!document.getElementById('targetMismatch').hidden", '错误账号提示');
  assert(await evaluate("document.getElementById('fJoin').hidden && document.getElementById('targetMismatchNote').textContent.includes('不是受邀邮箱')"), '错误账号不能加入且可切换账号');
  await shot('wrong-account-1440');
  await evaluate(`import('./js/core/api.js').then(({ API }) => API.post('/api/invite/${existingInviteId}/join', {}).then(() => 'ok', e => e.message))`).then(message => assert(message.includes('仅限指定账号'), '服务端拒绝错误账号'));

  await logout();
  await login(existingUsername, password);
  await call('Page.navigate', { url: BASE + '/join.html?code=' + existingInviteId });
  await wait("!document.getElementById('fJoin').hidden && document.getElementById('targetMismatch').hidden", '正确账号加入');
  assert(await evaluate("document.getElementById('joinAsNote').textContent.includes('@' + " + JSON.stringify(existingUsername) + ")"), '加入页显示当前匹配账号');
  await evaluate("document.getElementById('btnJoin').click()");
  await wait("location.pathname.endsWith('/hourglass/') && import('./js/core/state.js').then(({ rt }) => !!rt.currentUser && !!rt.currentWs && rt.reqsLoaded)", '已有账号加入空间');
  await shot('existing-account-joined-1440');

  await logout();
  await login(USER, PASS);
  assert(await evaluate(`import('./js/core/api.js').then(({ API }) => API.get('/api/workspaces/${workspaceId}/project-access')).then(data => (data.members || []).some(m => m.userId === ${JSON.stringify(existingUserId)}))`), '已有账号确认后成为成员');
  expiredInviteId = await evaluate(`import('./js/core/api.js').then(({ API }) => API.post('/api/workspaces/${workspaceId}/invites', { targetEmail: 'expired@example.com' })).then(v => v.id)`);
  if (process.env.MYSQL_PWD && process.env.MYSQL_BIN) {
    const sql = `UPDATE invite SET expires_at = DATE_SUB(NOW(), INTERVAL 1 DAY) WHERE id = '${expiredInviteId}';`;
    const result = spawnSync(process.env.MYSQL_BIN, ['-h127.0.0.1', '-P' + (process.env.DB_PORT || '3307'), '-u' + (process.env.DB_USER || 'hourglass'), '--default-character-set=utf8mb4', process.env.DB_NAME || 'hourglass'], { input: sql, encoding: 'utf8' });
    assert(result.status === 0, '本机测试邀请置为过期');
  }
  await evaluate(`import('./js/core/api.js').then(({ API }) => API.post('/api/workspaces/${workspaceId}/select', {}))`);
  await call('Page.navigate', { url: BASE + '/#/settings' });
  await wait(`import('./js/core/state.js').then(({ rt }) => rt.currentWs && rt.currentWs.id === '${workspaceId}' && rt.reqsLoaded)`, '返回设置页');
  await evaluate("import('./js/core/router.js').then(router => router.showView('settings')).then(() => import('./js/views/settings.js')).then(module => module.setSettingsTab('members'))");
  await wait("document.getElementById('inviteList').textContent.includes('已过期') && document.getElementById('inviteList').textContent.includes('已加入')", '邀请状态列表');
  assert(await evaluate(`import('./js/core/state.js').then(({ rt }) => rt.inviteCache.find(v => v.id === ${JSON.stringify(expiredInviteId)}).status === 'expired')`), '邀请列表显示已过期状态');

  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await evaluate("document.getElementById('btnInviteGen').click()");
  await wait("document.getElementById('dlgInviteCreate').classList.contains('open') && !!document.querySelector('#inviteGrantList [data-grant-pid]')", '窄屏添加成员');
  const mobileInvite = await evaluate(`(() => { const el = document.querySelector('#dlgInviteCreate .grant-sheet'); const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, overflow: el.scrollWidth - el.clientWidth, pageOverflow: document.documentElement.scrollWidth - innerWidth }; })()`);
  assert(mobileInvite.left >= 0 && mobileInvite.right <= 391 && mobileInvite.overflow <= 1 && mobileInvite.pageOverflow <= 1, '390 添加成员弹窗无横向溢出');
  await shot('invite-390');
  await evaluate("document.getElementById('dlgInviteCreateCancel').click()");
  await call('Emulation.clearDeviceMetricsOverride');
  await logout();
  await call('Page.navigate', { url: BASE + '/join.html?code=' + existingInviteId });
  await wait("!document.getElementById('inviteClosed').hidden", '窄屏已接受状态');
  const mobileJoin = await evaluate("({ overflow: document.documentElement.scrollWidth - innerWidth })");
  assert(mobileJoin.overflow <= 1, '390 加入页无横向溢出');
  await shot('join-390');

  await login(USER, PASS);
  for (const inviteId of [selfInviteId, existingInviteId, expiredInviteId].filter(Boolean)) {
    await evaluate(`import('./js/core/api.js').then(({ API }) => API.del('/api/workspaces/${workspaceId}/invites/${inviteId}').catch(() => null))`);
  }
  for (const userId of [newUserId, existingUserId].filter(Boolean)) {
    await evaluate(`import('./js/core/api.js').then(({ API }) => API.del('/api/admin/users/${userId}').catch(() => null))`);
  }
  await evaluate(`(async () => {
    const { API } = await import('./js/core/api.js');
    const users = await API.getAllPages('/api/admin/users');
    const invites = await API.getAllPages('/api/workspaces/${workspaceId}/invites');
    for (const user of users || []) {
      if (/^p1[no][a-z0-9]+$/.test(user.username || '')) await API.del('/api/admin/users/' + user.id).catch(() => null);
    }
    for (const invite of invites || []) {
      if (/^(p1new|p1old)/.test(invite.targetEmail || '') || invite.targetEmail === 'expired@example.com') {
        await API.del('/api/workspaces/${workspaceId}/invites/' + invite.id).catch(() => null);
      }
    }
    return true;
  })()`);
  assert(exceptions.length === 0, '页面零运行异常' + (exceptions.length ? '：' + exceptions.join(' | ') : ''));
  console.log(failed ? `结果：${failed} 项失败` : '结果：全部通过');
} catch (error) {
  failed++;
  console.log('  ERROR ' + (error.stack || error.message || error));
} finally {
  if (ws) ws.close();
  child.kill();
  process.exit(failed ? 1 : 0);
}
