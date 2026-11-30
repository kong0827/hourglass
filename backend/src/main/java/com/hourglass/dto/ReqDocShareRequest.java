package com.hourglass.dto;

import lombok.Data;

/** 生成分享链接的可选项；密码放请求体，避免出现在 URL 与访问日志里。 */
@Data
public class ReqDocShareRequest {

    /** 有效期天数，接口限 1~365；前端提供 7 / 30 / 90 */
    private Integer days;
    /** 是否允许复制与打印 */
    private Boolean allowCopy;
    /** 访问密码；空=免密。仅存 BCrypt 哈希，接口不回显 */
    private String password;
    /** 公开页与打印水印；空=无水印，服务端截断到 100 字 */
    private String watermark;
    /** 访问次数上限；空或 ≤0 视为不限 */
    private Integer maxVisits;
}
