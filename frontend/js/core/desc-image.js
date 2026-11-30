/* core/desc-image · 富文本描述图片的统一入口：粘贴 / 拖入的截图都走这里。
   目标已存在（编辑态）时直接上传到业务对象；新建态配置了 draftPath 时先按草稿上传、
   插入正式地址，保存时后端按正文引用认领（和主流工具「边填边传」一致）。
   未配置 draftPath 的调用方退回本地占位：保存拿到 id 后再补传并回填站内地址。
   工作项描述与读态就地编辑共用同一实例，需求文档如需同样能力可直接复用。 */

import { API, csrfCookie } from "./api.js";
import { shrinkImageFile } from "./img-fit.js";
import { toast } from "./ui.js";

function clipboardFileName(file){
  if(!file || file.name !== "image.png") return file;
  var d = new Date();
  var pad = function(n){ return (n < 10 ? "0" : "") + n; };
  var name = "截图-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate())
    + "-" + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + ".png";
  try{
    return new File([file], name, { type: file.type });
  }catch(e){
    return file;
  }
}

/* ---------- 待传占位（纯字符串处理，便于单测） ---------- */
function escapeRegExp(s){
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
/* 从 HTML 里删掉指定地址的图片：上传失败时不能把 blob: 地址带进库里 */
function removeImgByUrl(html, url){
  if(!html || !url) return html;
  return html.replace(new RegExp('<img\\b[^>]*\\bsrc="' + escapeRegExp(url) + '"[^>]*>', "gi"), "");
}
/* ---------- 组件 ---------- */

/**
 * opts:
 *  - targetId(): 当前业务对象 id；为空表示新建态
 *  - uploadPath(id): 上传接口路径（multipart 字段名为 file）
 *  - draftPath / uploadDraft(file)?: 新建态草稿上传接口，保存时由后端按正文引用认领
 *  - upload(id, file)?: 覆盖默认上传，返回 Promise<{url, filename}>，便于测试
 *  - readOnly()/readOnlyHint
 *  - maxBytes 默认 3MB
 * 返回 handle：handleBefore（挂 SunEditor.onImageUploadBefore）/ hasPending / pendingCount /
 *              prune(html) / stripPending(html) / flush(html, id) / clear()
 */
function createDescImageUploader(opts){
  opts = opts || {};
  var maxBytes = opts.maxBytes || 3 * 1024 * 1024;
  var pending = [];
  var seq = 0;

  function postImage(path, file){
    var fd = new FormData();
    fd.append("file", file);
    var url = API.url(path + (window.CURRENT_WORKSPACE
      ? (path.indexOf("?") === -1 ? "?" : "&") + "workspace=" + encodeURIComponent(window.CURRENT_WORKSPACE)
      : ""));
    return fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-XSRF-TOKEN": csrfCookie() },
      body: fd
    }).then(function(res){
      if(res.status === 401){ window.location.href = API.loginUrl; throw new Error("未登录"); }
      return res.json().catch(function(){ return null; });
    }).then(function(json){
      if(!json || json.code !== 0 || !json.data || !json.data.url) throw new Error((json && json.message) || "图片上传失败");
      return json.data;
    });
  }

  function uploadFile(id, file){
    if(typeof opts.upload === "function") return opts.upload(id, file);
    return postImage(typeof opts.uploadPath === "function" ? opts.uploadPath(id) : opts.uploadPath, file);
  }

  function uploadDraft(file){
    if(typeof opts.uploadDraft === "function") return opts.uploadDraft(file);
    return postImage(opts.draftPath, file);
  }

  var draftEnabled = !!(opts.draftPath || typeof opts.uploadDraft === "function");

  /* SunEditor 钩子：返回 false 表示自行处理，稍后调用 uploadHandler 插入图片 */
  function handleBefore(files, info, core, uploadHandler){
    var f = files && files[0];
    if(!f) return false;
    if(!/^image\//.test(f.type || "") && !/\.(jpe?g|png|gif|webp)$/i.test(f.name || "")) return false;
    if(opts.readOnly && opts.readOnly()){
      toast(opts.readOnlyHint || "当前不可编辑", "warn");
      return false;
    }
    f = clipboardFileName(f);
    shrinkImageFile(f).then(function(shrunk){
      var file = shrunk || f;
      if(file.size > maxBytes){
        toast("图片超过 " + Math.round(maxBytes / 1024 / 1024) + "MB，未上传", "warn");
        return;
      }
      var id = opts.targetId && opts.targetId();
      if(id){
        uploadFile(id, file).then(function(data){
          uploadHandler({ result: [{
            url: API.url(data.url),
            name: data.filename || file.name,
            size: file.size
          }] });
        }).catch(function(ex){
          toast((ex && ex.message) || "图片上传失败", "bad");
        });
        return;
      }
      if(draftEnabled){
        /* 新建态直接传草稿：插入的就是正式附件地址，保存时后端认领，无需保存后二次回填 */
        uploadDraft(file).then(function(data){
          uploadHandler({ result: [{
            url: API.url(data.url),
            name: data.filename || file.name,
            size: file.size
          }] });
        }).catch(function(ex){
          toast((ex && ex.message) || "图片上传失败", "bad");
        });
        return;
      }
      if(opts.pendingEnabled && !opts.pendingEnabled()){
        toast(opts.targetHint || "请先保存后再上传图片", "warn");
        return;
      }
      var url = "";
      try{ url = URL.createObjectURL(file); }catch(e){ /* 无预览地址时不插入 */ }
      if(!url){
        toast("当前浏览器不支持预览该图片，请保存后重试", "warn");
        return;
      }
      pending.push({ key: "p" + (++seq), file: file, url: url });
      uploadHandler({ result: [{ url: url, name: file.name, size: file.size }] });
    });
    return false;
  }

  /* 编辑器里删掉的占位不再上传，避免留下孤儿附件 */
  function prune(html){
    var keep = [];
    pending = pending.filter(function(p){
      if((html || "").indexOf(p.url) >= 0){
        keep.push(p);
        return true;
      }
      try{ URL.revokeObjectURL(p.url); }catch(e){ /* noop */ }
      return false;
    });
    return keep.length;
  }

  function stripPending(html){
    var out = html || "";
    pending.forEach(function(p){ out = removeImgByUrl(out, p.url); });
    return out;
  }

  /* 上传占位图并回填地址：失败的占位从 HTML 里移除，成功返回站内相对地址。
     只处理当前快照里还存在的占位（保存期间新插入的图留到下次），避免误清空用户刚加的图 */
  function flush(html, id){
    var source = html || "";
    var items = pending.filter(function(p){ return source.indexOf(p.url) >= 0; });
    if(!items.length) return Promise.resolve({ html: html, uploaded: 0, failed: 0 });
    pending = pending.filter(function(p){ return items.indexOf(p) < 0; });
    var mapping = {};
    var uploaded = 0, failed = 0;
    var chain = Promise.resolve();
    items.forEach(function(p){
      chain = chain.then(function(){
        return uploadFile(id, p.file).then(function(data){
          mapping[p.url] = data.url;
          uploaded++;
        }, function(){
          failed++;
        });
      });
    });
    return chain.then(function(){
      var out = html || "";
      items.forEach(function(p){
        if(mapping[p.url]) out = out.split(p.url).join(mapping[p.url]);
        else out = removeImgByUrl(out, p.url);
        try{ URL.revokeObjectURL(p.url); }catch(e){ /* noop */ }
      });
      return { html: out, uploaded: uploaded, failed: failed };
    });
  }

  function clear(){
    pending.forEach(function(p){
      try{ URL.revokeObjectURL(p.url); }catch(e){ /* noop */ }
    });
    pending = [];
  }

  return {
    handleBefore: handleBefore,
    hasPending: function(){ return pending.length > 0; },
    pendingCount: function(){ return pending.length; },
    prune: prune,
    stripPending: stripPending,
    flush: flush,
    clear: clear
  };
}

export { createDescImageUploader, removeImgByUrl };
