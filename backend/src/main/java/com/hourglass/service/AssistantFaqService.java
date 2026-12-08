package com.hourglass.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * 精选 FAQ：高频产品问题不调模型，直接返回人工维护的答案与入口。
 *
 * <p>FAQ 只解决"能答得准"的部分；模型只拿这些条目、手册节选和页面地图做依据，
 * 手册里没有的内容必须说不知道，避免编造菜单名。
 *
 * <p>命中规则宁紧勿松：短关键词（如「缺陷」）不再单凭出现就算命中，
 * 问「流程 / 状态 / 流转」的句子只交给流程类条目承接，其余交给模型结合手册节选回答。
 */
@Service
public class AssistantFaqService {

    private static final Logger log = LoggerFactory.getLogger(AssistantFaqService.class);

    /** 出现这些说法说明用户在问流程或状态，FAQ 必须是流程类条目才允许抢答 */
    private static final String[] FLOW_WORDS = {
            "流程", "状态", "流转", "状态机", "生命周期", "回归", "矩阵", "步骤", "顺序", "退回", "重开", "提测"
    };

    /** 问当前数据/进度的句子交给模型或只读工具，FAQ 只答「是什么/怎么做」 */
    private static final String[] DATA_WORDS = {
            "进度", "状态", "怎么样", "怎样", "多少", "几个", "几条", "哪些", "什么时候", "多久",
            "风险", "覆盖率", "缺什么", "缺哪些", "还缺", "逾期", "到期", "到哪", "负载", "完成率", "通过率", "阻塞",
            "进展", "情况", "统计", "明细", "排名", "最近", "这周", "本周", "上周", "今天", "昨天", "目前", "现在"
    };

    /** 带这些说法说明是在问帮法或解释，FAQ 仍可命中 */
    private static final String[] HELP_WORDS = {
            "流程", "流转", "状态机", "生命周期", "矩阵", "区别", "怎么", "如何", "为何", "为什么", "在哪", "哪里", "哪儿",
            "怎么办", "是什么", "什么是", "支持", "能不能", "可不可以", "能否", "是否"
    };

    /** 不带疑问词、但明显是在反馈产品问题的短句，仍交给 FAQ 兜底 */
    private static final String[] TROUBLE_WORDS = {
            "对不上", "不准", "不对", "不生效", "没生效", "用不了", "打不开", "看不到", "找不到", "搜不到", "不显示", "无法"
    };

    private final List<Entry> entries;

    public AssistantFaqService() {
        this.entries = load();
    }

    public static class Entry {
        public String id;
        public String title;
        public List<String> keywords = new ArrayList<String>();
        public String answer;
        public List<String> links = new ArrayList<String>();
    }

    public List<Entry> entries() {
        return entries;
    }

    public Entry match(String question) {
        return match(question, false);
    }

    /**
     * @param pageScoped 问题带「这个/该/当前 + 页内对象」指代时，答案依赖当前页面数据，
     *                   交给模型结合页面上下文回答，FAQ 不抢答
     */
    public Entry match(String question, boolean pageScoped) {
        String q = normalize(question);
        if (q.length() < 2 || pageScoped || !isUsageQuestion(q)) {
            return null;
        }
        boolean flowQuestion = containsAny(q, FLOW_WORDS);
        Entry best = null;
        int bestScore = 0;
        for (Entry e : entries) {
            if (flowQuestion && !isFlowEntry(e)) {
                continue;
            }
            int score = 0;
            int strong = 0;
            int weak = 0;
            for (String keyword : e.keywords) {
                String k = normalize(keyword);
                if (k.length() < 2 || !q.contains(k)) {
                    continue;
                }
                score += k.length();
                if (k.length() >= 3) {
                    strong++;
                } else {
                    weak++;
                }
            }
            if (score == 0) {
                continue;
            }
            /* 单个两字词太容易误命中（如「缺陷」），只放行很短的问题；否则要三字以上或两处命中 */
            boolean eligible = strong > 0 || weak >= 2 || (weak == 1 && q.length() <= 6);
            if (!eligible) {
                continue;
            }
            if (score > bestScore) {
                bestScore = score;
                best = e;
            }
        }
        return best;
    }

    /**
     * 只有纯产品用法问题才交给 FAQ：问流程/怎么用/在哪/是什么，或简单反馈「对不上」这类短句。
     * 只提对象名（如「版本列表」「工时记录」）或问当前数据，一律交给模型和只读工具。
     */
    public boolean isUsageQuestion(String question) {
        String q = normalize(question);
        if (q.length() < 2) {
            return false;
        }
        boolean hasData = containsAny(q, DATA_WORDS);
        boolean hasHelp = containsAny(withoutWords(q, DATA_WORDS), HELP_WORDS);
        if (hasData && !hasHelp) {
            return false;
        }
        return hasHelp || containsAny(q, TROUBLE_WORDS)
                || q.endsWith("吗") || q.endsWith("么") || q.endsWith("呢");
    }

    /** 拼进系统提示词的帮助摘录：只给标题、答案和可用入口 */
    public String promptDigest() {
        StringBuilder sb = new StringBuilder();
        for (Entry e : entries) {
            sb.append("【").append(e.title).append("】").append(e.answer);
            if (!e.links.isEmpty()) {
                sb.append(" 可用入口：").append(String.join("、", e.links));
            }
            sb.append("\n");
        }
        return sb.toString();
    }

    private static boolean isFlowEntry(Entry e) {
        for (String keyword : e.keywords) {
            if (containsAny(normalize(keyword), FLOW_WORDS)) {
                return true;
            }
        }
        return false;
    }

    private static boolean containsAny(String text, String[] words) {
        for (String w : words) {
            if (text.contains(w)) {
                return true;
            }
        }
        return false;
    }

    private static String withoutWords(String text, String[] words) {
        String s = text;
        for (String w : words) {
            s = s.replace(w, "");
        }
        return s;
    }

    /** 去空白、标点和「的」，统一小写：「缺陷的流程」与「缺陷流程」按同一个词处理 */
    static String normalize(String s) {
        if (s == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (Character.isWhitespace(c) || c == '的') {
                continue;
            }
            if ((c >= 0x4E00 && c <= 0x9FFF) || Character.isLetterOrDigit(c)) {
                sb.append(Character.toLowerCase(c));
            }
        }
        return sb.toString();
    }

    private static List<Entry> load() {
        try (InputStream in = new ClassPathResource("assistant/faq.json").getInputStream()) {
            ObjectMapper om = new ObjectMapper();
            List<Entry> list = om.readValue(in, new TypeReference<List<Entry>>() { });
            return list == null ? Collections.<Entry>emptyList() : list;
        } catch (Exception e) {
            /* 资源缺失不能让助手整体不可用：退化为只靠页面地图回答 */
            log.warn("助手 FAQ 加载失败，降级为无精选条目", e);
            return Collections.<Entry>emptyList();
        }
    }
}
