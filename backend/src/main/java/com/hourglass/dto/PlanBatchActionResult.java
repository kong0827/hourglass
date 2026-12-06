package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 批量动作结果：逐项状态，前端据此提示成功/失败明细。 */
@Data
public class PlanBatchActionResult {

    private int succeeded;
    private int failed;
    private List<Item> items = new ArrayList<Item>();

    public void add(String id, String name, boolean ok, String message) {
        Item item = new Item();
        item.setId(id);
        item.setName(name);
        item.setOk(ok);
        item.setMessage(message);
        items.add(item);
        if (ok) {
            succeeded++;
        } else {
            failed++;
        }
    }

    @Data
    public static class Item {
        private String id;
        private String name;
        private boolean ok;
        private String message;
    }
}
