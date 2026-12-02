/* 描述图片占位/补传的真实源码回归：不依赖浏览器、服务端与 SunEditor。
   覆盖：新建态占位、剥离 blob、保存后补传回填、失败清理、只读拦截、按快照 flush。 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "../..");
const source = fs.readFileSync(path.join(root, "frontend/js/core/desc-image.js"), "utf8");
const body = source.slice(source.indexOf("function clipboardFileName("), source.lastIndexOf("export {"));
assert.ok(body.length > 200, "desc-image 真实函数源边界缺失");

const notices = [];
const revoked = [];
const uploads = [];
let uploadImpl = () => Promise.resolve({ url: "/api/attachments/A1", filename: "截图.png" });
let blobSeq = 0;
const context = vm.createContext({
  console, Date, Promise, File, FormData,
  API: { url: value => value, base: "", loginUrl: "" },
  csrfCookie: () => "",
  shrinkImageFile: file => Promise.resolve(file),
  imageUploadResult: ($, info, result) => result.result.forEach(image => {
    $.plugins.image.create(image.url, info.anchor || null, "", "", "left", image, "", true);
  }),
  toast: message => notices.push(message),
  window: { CURRENT_WORKSPACE: "" },
  URL: {
    createObjectURL: () => "blob:fake/" + (++blobSeq),
    revokeObjectURL: value => revoked.push(value)
  },
  fetch: () => Promise.reject(new Error("默认上传不应在注入 upload 时被调用"))
});
vm.runInContext(body, context, { filename: "desc-image.js (real source)" });

async function flush() { for (let i = 0; i < 8; i++) await Promise.resolve(); }
function fakeFile(name = "image.png", type = "image/png", size = 2048) {
  return { name, type, size };
}

function info(file) { return { files: [file] }; }
function deps(sink) {
  return { plugins: { image: { create: (url, anchor, width, height, align, file) => sink({ result: [Object.assign({ url }, file)] }) } } };
}

(async () => {
  /* 新建态：无 id 时插入本地占位，不直接上传 */
  const insertedUrls = [];
  let targetId = "";
  const uploader = context.createDescImageUploader({
    targetId: () => targetId,
    uploadPath: id => "/api/tasks/" + id + "/description-images",
    upload: (id, file) => { uploads.push({ id, name: file.name }); return uploadImpl(id, file); }
  });
  const sink = result => insertedUrls.push(result.result[0].url);

  const handled = uploader.handleBefore(info(fakeFile()), null, deps(sink));
  assert.notEqual(handled, false, "异步接管不能返回取消上传的 false");
  await flush();
  assert.equal(uploads.length, 0, "新建态不应立刻上传");
  assert.equal(uploader.pendingCount(), 1);
  const blob = insertedUrls[0];
  assert.match(blob, /^blob:fake\//);

  const html = '<p>看这里</p><img src="' + blob + '" alt="">';
  const stripped = uploader.stripPending(html);
  assert.ok(!stripped.includes("blob:"), "创建请求不能带 blob 地址");
  assert.ok(stripped.includes("<p>看这里</p>"));

  targetId = "T9";
  const result = await uploader.flush(html, "T9");
  assert.equal(result.uploaded, 1);
  assert.equal(result.failed, 0);
  assert.equal(uploads[0].id, "T9");
  assert.ok(result.html.includes('src="/api/attachments/A1"'), "占位必须回填成站内地址");
  assert.ok(revoked.includes(blob), "占位 objectURL 必须释放");
  assert.equal(uploader.pendingCount(), 0);

  /* 上传失败：占位从正文移除，metadata 计数正确 */
  uploadImpl = () => Promise.reject(new Error("boom"));
  const sink2 = result2 => insertedUrls.push(result2.result[0].url);
  targetId = "";
  uploader.handleBefore(info(fakeFile("截屏2.png")), null, deps(sink2));
  await flush();
  const failHtml = '<img src="' + insertedUrls[1] + '">';
  const failed = await uploader.flush(failHtml, "T9");
  assert.equal(failed.uploaded, 0);
  assert.equal(failed.failed, 1);
  assert.equal(failed.html, "", "失败占位不能留在正文里");

  /* 已编辑态：有 id 直接上传，不产生占位 */
  uploadImpl = () => Promise.resolve({ url: "/api/attachments/A2", filename: "x.png" });
  targetId = "T10";
  const direct = [];
  uploader.handleBefore(info(fakeFile("x.png")), null, deps(r => direct.push(r.result[0].url)));
  await flush();
  assert.equal(uploads.length, 3);
  assert.equal(direct[0], "/api/attachments/A2");
  assert.equal(uploader.pendingCount(), 0, "编辑态不产生待传占位");

  /* 只读拦截：不上传也不插入 */
  const ro = context.createDescImageUploader({
    readOnly: () => true, readOnlyHint: "只读",
    targetId: () => "T1", uploadPath: id => "/x/" + id,
    upload: () => { throw new Error("只读不应上传"); }
  });
  const beforeCount = uploads.length;
  ro.handleBefore(info(fakeFile()), null, deps(() => { throw new Error("只读不应插入"); }));
  await flush();
  assert.equal(uploads.length, beforeCount);
  assert.ok(notices.includes("只读"));

  /* 非图片文件交还编辑器默认处理 */
  assert.equal(ro.handleBefore(info({ name: "a.txt", type: "text/plain", size: 1 }), null, deps(() => {})), false);

  /* 新建态配置草稿上传：直接插入正式地址，不产生占位 */
  const draftCalls = [];
  const draftUploader = context.createDescImageUploader({
    targetId: () => "",
    uploadPath: id => "/api/tasks/" + id + "/description-images",
    draftPath: "/api/draft-images",
    uploadDraft: file => { draftCalls.push(file.name); return Promise.resolve({ url: "/api/attachments/D1", filename: "draft.png" }); }
  });
  const draftUrls = [];
  draftUploader.handleBefore(info(fakeFile("draft.png")), null, deps(r => draftUrls.push(r.result[0].url)));
  await flush();
  assert.deepEqual(draftCalls, ["draft.png"]);
  assert.equal(draftUrls[0], "/api/attachments/D1");
  assert.equal(draftUploader.pendingCount(), 0, "草稿直传不产生占位");

  /* draftPath 纯路径：带 workspace 参数走真实 POST */
  let draftFetch = null;
  context.fetch = (url, init) => {
    draftFetch = { url, init };
    return Promise.resolve({ status: 200, json: () => Promise.resolve({ code: 0, data: { url: "/api/attachments/D2", filename: "d2.png" } }) });
  };
  context.window.CURRENT_WORKSPACE = "W7";
  const pathUploader = context.createDescImageUploader({
    targetId: () => "",
    draftPath: "/api/draft-images",
    uploadPath: id => "/api/tasks/" + id + "/description-images"
  });
  const pathUrls = [];
  pathUploader.handleBefore(info(fakeFile("d3.png")), null, deps(r => pathUrls.push(r.result[0].url)));
  await flush();
  assert.ok(draftFetch.url.includes("/api/draft-images?workspace=W7"), "草稿上传需带当前空间");
  assert.equal(pathUrls[0], "/api/attachments/D2");
  context.window.CURRENT_WORKSPACE = "";

  /* 普通附件接口只返回 id 时，补成编辑器可插入的下载地址 */
  context.fetch = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ code: 0, data: { id: "A3", filename: "a3.png" } }) });
  const metadataUploader = context.createDescImageUploader({
    targetId: () => "D3",
    uploadPath: id => "/api/demands/" + id + "/description-images"
  });
  const metadataUrls = [];
  metadataUploader.handleBefore(info(fakeFile("a3.png")), null, deps(r => metadataUrls.push(r.result[0].url)));
  await flush();
  assert.equal(metadataUrls[0], "/api/attachments/A3/download");

  /* prune：编辑器里删掉的占位不再上传；flush 只处理快照里仍在的占位 */
  targetId = "";
  const p1 = [], p2 = [];
  uploader.handleBefore(info(fakeFile("p1.png")), null, deps(r => p1.push(r.result[0].url)));
  await flush();
  uploader.handleBefore(info(fakeFile("p2.png")), null, deps(r => p2.push(r.result[0].url)));
  await flush();
  assert.equal(uploader.pendingCount(), 2);
  const pruned = uploader.prune('<img src="' + p2[0] + '">');
  assert.equal(pruned, 1);
  assert.equal(uploader.pendingCount(), 1);
  const snapshotOnly = await uploader.flush('<p>没有图</p>', "T9");
  assert.equal(snapshotOnly.uploaded, 0);
  assert.equal(uploader.pendingCount(), 1, "快照里没有的占位留到下次");
  uploader.clear();
  assert.equal(uploader.pendingCount(), 0);

  assert.ok(notices.length >= 1);
  console.log("PASS desc-image pending placeholder, strip, flush mapping, failure cleanup, readonly, draft direct upload and prune");
})().catch(error => {
  console.error(error);
  process.exit(1);
});
