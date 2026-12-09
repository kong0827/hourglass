/* zip-writer · 浏览器端最小 ZIP 打包器（store 模式，不压缩）
 *
 * 批量导出文档时，每篇由服务端生成 docx/pdf，前端只负责顺序装进一个 zip。
 * 走 store 是因为 docx/pdf 本身已是压缩格式，再 deflate 收益很小；
 * 文件名按 UTF-8 写入（通用标志位 bit 11），中文名在 Windows/macOS 解压均正常。
 */

var CRC_TABLE = (function(){
  var table = new Uint32Array(256);
  for(var n = 0; n < 256; n++){
    var c = n;
    for(var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes){
  var c = 0xFFFFFFFF;
  for(var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function asBytes(data){
  if(data instanceof Uint8Array) return data;
  if(data instanceof ArrayBuffer) return new Uint8Array(data);
  if(data && data.buffer instanceof ArrayBuffer) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return new TextEncoder().encode(String(data == null ? "" : data));
}

/* 固定时间戳 1980-01-01 00:00:00，保证同一批导出结果可复现 */
var DOS_TIME = 0;
var DOS_DATE = (0 << 9) | (1 << 5) | 1;

/**
 * @param {{name:string, data:Uint8Array|ArrayBuffer|string}[]} files
 * @return {Blob} application/zip
 */
export function buildZip(files){
  var encoder = new TextEncoder();
  var entries = [];
  var offset = 0;
  var parts = [];
  var total = 0;

  var push = function(bytes){
    parts.push(bytes);
    total += bytes.length;
  };
  var u16 = function(v){
    var b = new Uint8Array(2);
    b[0] = v & 0xFF; b[1] = (v >>> 8) & 0xFF;
    return b;
  };
  var u32 = function(v){
    var b = new Uint8Array(4);
    b[0] = v & 0xFF; b[1] = (v >>> 8) & 0xFF; b[2] = (v >>> 16) & 0xFF; b[3] = (v >>> 24) & 0xFF;
    return b;
  };

  (files || []).forEach(function(f){
    var nameBytes = encoder.encode(String(f.name || "file"));
    var data = asBytes(f.data);
    var crc = crc32(data);
    var localOffset = offset;

    /* 本地文件头 */
    var head = [];
    head.push(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(DOS_TIME), u16(DOS_DATE));
    head.push(u32(crc), u32(data.length), u32(data.length), u16(nameBytes.length), u16(0));
    head.forEach(push);
    push(nameBytes);
    push(data);
    offset += 30 + nameBytes.length + data.length;

    entries.push({ nameBytes: nameBytes, crc: crc, size: data.length, offset: localOffset });
  });

  /* 中央目录 */
  var cdStart = offset;
  entries.forEach(function(e){
    var head = [];
    head.push(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(DOS_TIME), u16(DOS_DATE));
    head.push(u32(e.crc), u32(e.size), u32(e.size), u16(e.nameBytes.length), u16(0), u16(0));
    head.push(u16(0), u16(0), u32(0), u32(e.offset));
    head.forEach(push);
    push(e.nameBytes);
    offset += 46 + e.nameBytes.length;
  });
  var cdSize = offset - cdStart;

  /* 目录结束记录 */
  [u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cdSize), u32(cdStart), u16(0)]
    .forEach(push);

  var out = new Uint8Array(total);
  var pos = 0;
  parts.forEach(function(p){ out.set(p, pos); pos += p.length; });
  return new Blob([out], { type: "application/zip" });
}
