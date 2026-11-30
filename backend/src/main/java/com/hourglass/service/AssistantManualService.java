package com.hourglass.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 助手的手册检索：把帮助中心的手册 Markdown 按标题切节，用中文二元组 + IDF 打分取 top-k 原文片段。
 *
 * <p>手册原文由构建时从 frontend/ 打进 jar（见 pom 的 resources），不额外维护索引副本，
 * 手册更新后重新打包即生效。资源缺失时退化为空索引，助手仍按 FAQ 回答。
 */
@Service
public class AssistantManualService {

    private static final Logger log = LoggerFactory.getLogger(AssistantManualService.class);

    /** 单段摘录上限：4 段约 3.6k 字，控制提示词体积 */
    private static final int MAX_EXCERPT = 900;
    private static final int DEFAULT_LIMIT = 4;
    private static final double MIN_SCORE = 2.0;
    private static final double MIN_RELATIVE = 0.45;

    private static final Pattern HEADING = Pattern.compile("^(#{2,4})\\s+(.+?)\\s*#*\\s*$");
    private static final Pattern IMAGE = Pattern.compile("!\\[[^\\]]*\\]\\([^)]*\\)");
    private static final Pattern LINK = Pattern.compile("\\[([^\\]]*)\\]\\([^)]*\\)");
    private static final Pattern TOP_NUMBER = Pattern.compile("^(\\d+)\\s*[.、]");

    /** 问题里出现这些说法时，按「流程 / 状态」类问题补充同义片段，提高召回 */
    private static final String[][] SYNONYMS = {
            { "缺陷", "bug", "回归" },
            { "提测", "待测试", "测试中" },
            { "流程", "步骤", "顺序" },
            { "状态", "流转", "列" },
            { "发布", "部署", "上线" },
    };

    /**
     * 问句词不是内容：不先剥掉的话，「有什么区别」在手册里很罕见，
     * IDF 会把「常见问题」的标题顶到最前面，把真正的主题段落挤出去。
     * 语气词与助词同理：「会删除吗」会拆出「会删」这种只在个别句子出现的碎片。
     */
    private static final String[] QUERY_NOISE = {
            "有什么区别", "有什么不同", "有什么差异", "区别是什么", "区别", "不同", "差异",
            "是什么", "什么时候", "什么", "怎么样", "怎么", "怎样", "如何", "为什么", "为啥", "怎么办",
            "哪些", "哪个", "是否", "能不能", "能否", "可以", "多少", "几个", "几条",
            "请问", "我想问", "想问", "帮我", "看看", "讲讲", "介绍一下", "介绍", "一下",
            /* 数量填充词会拆出「次发」这类碎片二元组，把「一次发布」的例子段顶上来 */
            "一次", "一个", "这个", "那个",
            /* 虚词只带走自己，不改变主题词：把工作项退回到进行中 → 工作项退回到进行中 */
            "的话", "吗", "呢", "吧", "啊", "呀", "会", "把", "从", "该", "它"
    };

    private static final Map<String, Integer> DOC_ORDER = new HashMap<String, Integer>();
    private static final Map<String, String> DOC_TITLE = new HashMap<String, String>();
    static {
        DOC_ORDER.put("user-guide.md", 0);
        DOC_ORDER.put("常见问题.md", 1);
        DOC_ORDER.put("快速上手指南.md", 2);
        DOC_ORDER.put("管理员指南.md", 3);
        DOC_TITLE.put("user-guide.md", "用户使用手册");
    }

    private final List<Section> sections;

    public AssistantManualService() {
        this.sections = Collections.unmodifiableList(load());
        log.info("助手手册索引已加载：{} 节", sections.size());
    }

    public int sectionCount() {
        return sections.size();
    }

    /** 拼进用户提示词的手册节选；没有命中时返回空串 */
    public String contextFor(String question, int limit) {
        String q = normalizeQuery(question);
        if (q.length() < 2) {
            return "";
        }
        List<Hit> hits = search(q, limit <= 0 ? DEFAULT_LIMIT : limit);
        if (hits.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (Hit hit : hits) {
            sb.append("【").append(hit.section.cite()).append("】\n");
            sb.append(excerpt(hit.section, hit.bestGram)).append("\n");
            sb.append("（入口：").append(hit.section.route()).append("）\n\n");
        }
        return sb.toString().trim();
    }

    String contextFor(String question) {
        return contextFor(question, DEFAULT_LIMIT);
    }

    // ==================== 检索 ====================

    List<Hit> search(String question) {
        return search(normalizeQuery(question), DEFAULT_LIMIT);
    }

    /**
     * 打分：查询二元组按 IDF 加权，命中标题的四倍计分，整句子串再给固定加成；
     * 只保留绝对分与相对分都够的段落，避免「沾一个常见词」的段落混进提示词。
     */
    private List<Hit> search(String q, int limit) {
        if (sections.isEmpty() || q.length() < 2) {
            return Collections.emptyList();
        }
        List<String> grams = bigrams(q);
        if (grams.isEmpty()) {
            return Collections.emptyList();
        }
        Map<String, Integer> df = new HashMap<String, Integer>();
        for (String g : grams) {
            int count = 0;
            for (Section s : sections) {
                if (s.normAll.contains(g)) {
                    count++;
                }
            }
            if (count > 0) {
                df.put(g, count);
            }
        }
        if (df.isEmpty()) {
            return Collections.emptyList();
        }
        int total = sections.size();
        List<Hit> scored = new ArrayList<Hit>();
        for (Section s : sections) {
            double score = 0;
            String bestGram = null;
            double bestGramWeight = 0;
            for (String g : grams) {
                Integer f = df.get(g);
                if (f == null || !s.normAll.contains(g)) {
                    continue;
                }
                double idf = Math.log(1.0 + (double) total / (1.0 + f));
                if (s.normTitle.contains(g)) {
                    score += idf * 4.0;
                } else {
                    score += idf;
                }
                if (idf > bestGramWeight) {
                    bestGramWeight = idf;
                    bestGram = g;
                }
            }
            score += synonymBonus(q, s);
            if (q.length() >= 4 && s.normAll.contains(q)) {
                score += 4.0;
            }
            if (score >= MIN_SCORE) {
                scored.add(new Hit(s, score, bestGram));
            }
        }
        if (scored.isEmpty()) {
            return Collections.emptyList();
        }
        Collections.sort(scored, new Comparator<Hit>() {
            @Override
            public int compare(Hit a, Hit b) {
                return Double.compare(b.score, a.score);
            }
        });
        double cut = Math.max(MIN_SCORE, scored.get(0).score * MIN_RELATIVE);
        List<Hit> out = new ArrayList<Hit>();
        for (Hit h : scored) {
            if (out.size() >= limit || h.score < cut) {
                break;
            }
            out.add(h);
        }
        return out;
    }

    private static double synonymBonus(String q, Section s) {
        double bonus = 0;
        for (String[] group : SYNONYMS) {
            boolean triggered = false;
            for (String key : group) {
                if (q.contains(key)) {
                    triggered = true;
                    break;
                }
            }
            if (!triggered) {
                continue;
            }
            for (String key : group) {
                if (s.normAll.contains(key)) {
                    bonus += 0.6;
                }
            }
        }
        return bonus;
    }

    private static List<String> bigrams(String q) {
        Set<String> set = new LinkedHashSet<String>();
        for (int i = 0; i + 1 < q.length(); i++) {
            set.add(q.substring(i, i + 2));
        }
        return new ArrayList<String>(set);
    }

    /** 从命中词附近截一段原文：优先从行首开始，结尾回退到最近的换行，避免半句截断 */
    private static String excerpt(Section s, String gram) {
        String text = s.text;
        int pos = -1;
        if (gram != null) {
            pos = text.indexOf(gram);
        }
        if (pos < 0) {
            pos = 0;
        }
        int start = Math.max(0, pos - 160);
        int nextLine = text.indexOf('\n', start);
        if (nextLine > start && nextLine < pos) {
            start = nextLine + 1;
        }
        int end = Math.min(text.length(), start + MAX_EXCERPT);
        if (end < text.length()) {
            int cut = text.lastIndexOf('\n', end);
            if (cut > start + MAX_EXCERPT / 2) {
                end = cut;
            }
        }
        String body = text.substring(start, end).trim();
        if (start > 0) {
            body = "…" + body;
        }
        if (end < text.length()) {
            body = body + "…";
        }
        return body;
    }

    // ==================== 加载与切节 ====================

    private static List<Section> load() {
        List<Section> out = new ArrayList<Section>();
        try {
            List<Resource> ordered = findResources();
            for (Resource r : ordered) {
                String file = r.getFilename();
                String title = DOC_TITLE.containsKey(file) ? DOC_TITLE.get(file)
                        : file.substring(0, file.length() - 3);
                parse(file, title, read(r), out);
            }
        } catch (Exception e) {
            /* 手册缺失不能让助手整体不可用：退化为只靠 FAQ 与页面地图 */
            log.warn("助手手册加载失败，降级为无手册检索", e);
        }
        return out;
    }

    /** 优先按目录通配扫描；个别容器里通配失效时按文件名逐个回退 */
    private static List<Resource> findResources() throws Exception {
        List<Resource> found = new ArrayList<Resource>();
        for (Resource r : new PathMatchingResourcePatternResolver()
                .getResources("classpath*:assistant/manual/*.md")) {
            if (DOC_ORDER.containsKey(r.getFilename())) {
                found.add(r);
            }
        }
        if (found.isEmpty()) {
            for (String name : DOC_ORDER.keySet()) {
                Resource r = new ClassPathResource("assistant/manual/" + name);
                if (r.exists()) {
                    found.add(r);
                }
            }
        }
        Collections.sort(found, new Comparator<Resource>() {
            @Override
            public int compare(Resource a, Resource b) {
                return DOC_ORDER.get(a.getFilename()) - DOC_ORDER.get(b.getFilename());
            }
        });
        return found;
    }

    private static String read(Resource resource) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (InputStream in = resource.getInputStream();
             BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line).append('\n');
            }
        }
        return sb.toString();
    }

    private static void parse(String file, String docTitle, String content, List<Section> out) {
        String[] lines = content.split("\n", -1);
        List<String> stack = new ArrayList<String>();
        List<Integer> levels = new ArrayList<Integer>();
        StringBuilder body = new StringBuilder();
        String path = null;
        boolean fenced = false;
        for (String raw : lines) {
            String line = raw.endsWith("\r") ? raw.substring(0, raw.length() - 1) : raw;
            String trimmed = line.trim();
            if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
                fenced = !fenced;
                continue;
            }
            Matcher m = fenced ? null : HEADING.matcher(line);
            if (m != null && m.matches()) {
                addSection(file, docTitle, path, body, out);
                body.setLength(0);
                int level = m.group(1).length();
                while (!levels.isEmpty() && levels.get(levels.size() - 1) >= level) {
                    levels.remove(levels.size() - 1);
                    stack.remove(stack.size() - 1);
                }
                levels.add(level);
                stack.add(m.group(2).trim());
                path = join(stack);
                continue;
            }
            if (path != null) {
                body.append(line).append('\n');
            }
        }
        addSection(file, docTitle, path, body, out);
    }

    private static void addSection(String file, String docTitle, String path, StringBuilder body, List<Section> out) {
        if (path == null) {
            return;
        }
        String text = clean(body.toString());
        if (text.length() < 30) {
            return;
        }
        out.add(new Section(file, docTitle, path, text));
    }

    private static String clean(String text) {
        String s = IMAGE.matcher(text).replaceAll("");
        s = LINK.matcher(s).replaceAll("$1");
        s = s.replaceAll("\n{3,}", "\n\n");
        return s.trim();
    }

    private static String join(List<String> parts) {
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (sb.length() > 0) {
                sb.append(" / ");
            }
            sb.append(p);
        }
        return sb.toString();
    }

    // ==================== 归一化与路由 ====================

    /** 问句词先删掉再做二元组：长词在前，避免「区别」先把「有什么区别」拆碎 */
    static String normalizeQuery(String s) {
        String q = normalize(s);
        for (String noise : QUERY_NOISE) {
            q = q.replace(noise, "");
        }
        return q;
    }

    /** 只留汉字与字母数字、去掉空白和「的」：让「缺陷的流程」和「缺陷流程」能对上 */
    static String normalize(String s) {        if (s == null) {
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

    static final class Section {
        final String file;
        final String docTitle;
        final String path;
        final String text;
        final String normTitle;
        final String normAll;

        Section(String file, String docTitle, String path, String text) {
            this.file = file;
            this.docTitle = docTitle;
            this.path = path;
            this.text = text;
            /* 标题分只给本节自己的标题：父章节（如「11. 版本与发布」）是上下文，
               否则同章每个小节都能白拿「发布」的加权，把真正的主题节顶下去 */
            this.normTitle = normalize(lastSegment(path));
            this.normAll = normalize(path + "\n" + text);
        }

        private static String lastSegment(String path) {
            int idx = path.lastIndexOf(" / ");
            return idx < 0 ? path : path.substring(idx + 3);
        }

        String cite() {
            return docTitle + " · " + path;
        }

        String route() {
            if ("常见问题.md".equals(file)) {
                return "help.html#/faq";
            }
            if ("快速上手指南.md".equals(file)) {
                return "help.html#/quickstart";
            }
            if ("管理员指南.md".equals(file)) {
                return "help.html#/admin";
            }
            Matcher m = TOP_NUMBER.matcher(firstSegment(path));
            if (!m.find()) {
                return "help.html#/manual";
            }
            int n = Integer.parseInt(m.group(1));
            switch (n) {
                case 2:
                    return "#/board";
                case 3:
                    return "#/settings";
                case 4:
                    return "#/projects";
                case 5:
                case 6:
                    return "#/board";
                case 7:
                    return "#/demands";
                case 8:
                    return "#/requirements";
                case 9:
                    return "#/testcases";
                case 10:
                    return "#/branches";
                case 11:
                    return "#/phase";
                case 12:
                    return "#/workload";
                case 13:
                    return "#/analysis";
                case 14:
                    return path.contains("周回顾") ? "#/review" : "#/mine";
                case 15:
                    return "#/profile";
                case 16:
                case 17:
                    return "#/settings";
                default:
                    return "help.html#/manual";
            }
        }

        private static String firstSegment(String path) {
            int idx = path.indexOf(" / ");
            return idx < 0 ? path : path.substring(0, idx);
        }
    }

    static final class Hit {
        final Section section;
        final double score;
        final String bestGram;

        Hit(Section section, double score, String bestGram) {
            this.section = section;
            this.score = score;
            this.bestGram = bestGram;
        }
    }
}
