package com.hourglass.service;

import com.hourglass.common.SimilarityText;
import com.hourglass.common.Texts;
import com.hourglass.dto.DemandCandidateRow;
import com.hourglass.dto.DemandLinkSuggestResponse;
import com.hourglass.mapper.GovernanceMapper;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * 工作项抽屉里的需求推荐：复用关联治理的候选口径与字面打分，只读。
 *
 * <p>候选限同项目在办需求（完成 / 关闭 / 取消不参与），可见范围按项目成员过滤；
 * 不调用模型、不落库，推荐结果只用于让用户点一下带出关联。
 */
@Service
public class DemandLinkService {

    /** 标题归一后少于 3 个字不查：太短的词几乎和所有需求都像 */
    private static final int MIN_TITLE_CHARS = 3;
    private static final int TITLE_MAX = 200;
    private static final int DESC_MAX = 400;
    private static final int CANDIDATE_POOL = 200;
    /** 至少共享一个二元组才值得推荐；低于这个分数宁可提示“暂无匹配” */
    private static final double MIN_SCORE = 0.3;
    private static final double LOW_CONFIDENCE = 0.6;

    private final GovernanceMapper governanceMapper;
    private final ProjectAccessService projectAccess;

    public DemandLinkService(GovernanceMapper governanceMapper, ProjectAccessService projectAccess) {
        this.governanceMapper = governanceMapper;
        this.projectAccess = projectAccess;
    }

    public DemandLinkSuggestResponse suggest(String userId, String workspaceId, String projectId,
                                             String title, String description) {
        DemandLinkSuggestResponse res = new DemandLinkSuggestResponse();
        String pid = Texts.trimToNull(projectId);
        String taskTitle = trim(title, TITLE_MAX);
        if (pid == null || taskTitle == null || SimilarityText.normalize(taskTitle).length() < MIN_TITLE_CHARS) {
            return res;
        }
        projectAccess.assertView(workspaceId, userId, pid);
        String viewerId = projectAccess.viewerScope(workspaceId, userId);
        List<DemandCandidateRow> pool = governanceMapper.selectDemandCandidates(
                workspaceId, pid, viewerId, CANDIDATE_POOL);
        List<DemandLinkScorer.Scored> ranked = DemandLinkScorer.rankTaskToDemands(
                taskTitle, trim(description, DESC_MAX), pool, DemandLinkScorer.MAX_CANDIDATES);
        for (DemandLinkScorer.Scored s : ranked) {
            if (s.getScore() < MIN_SCORE) {
                break; // 已按分数倒序，后面的只会更低
            }
            DemandCandidateRow d = s.getDemand();
            DemandLinkSuggestResponse.Item item = new DemandLinkSuggestResponse.Item();
            item.setId(d.getId());
            item.setItemNo(d.getDemandNo());
            item.setTitle(d.getTitle());
            item.setStatus(d.getStatus());
            item.setConfidence(s.getScore());
            item.setReason("标题字面重合 " + Math.round(s.getScore() * 100) + "%");
            item.setLowConfidence(s.getScore() < LOW_CONFIDENCE);
            res.getItems().add(item);
        }
        return res;
    }

    private static String trim(String value, int max) {
        String t = Texts.trimToNull(value);
        if (t == null) {
            return null;
        }
        return t.length() > max ? t.substring(0, max) : t;
    }
}
