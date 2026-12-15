package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.CaseModuleNode;
import com.hourglass.dto.CategoryRequest;
import com.hourglass.dto.PageResult;
import com.hourglass.entity.Category;
import com.hourglass.entity.Requirement;
import com.hourglass.mapper.CaseSetMapper;
import com.hourglass.mapper.CategoryMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TestCaseMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 分类增删改的破坏性行为：子分类守卫、同项目迁移、权限与审计文案。 */
class CategoryServiceTest {

    private static final String WS = "W1";
    private static final String PROJECT = "R1";
    private static final String OTHER_PROJECT = "R2";
    private static final String USER = "U1";

    private final CategoryMapper categoryMapper = mock(CategoryMapper.class);
    private final RequirementMapper requirementMapper = mock(RequirementMapper.class);
    private final ActivityService activityService = mock(ActivityService.class);
    private final DeletionTraceService deletionTrace = mock(DeletionTraceService.class);
    private final ProjectAccessService projectAccess = mock(ProjectAccessService.class);
    private final ReleasePermissionService releasePermission = mock(ReleasePermissionService.class);
    private final WorkspaceMetaCache metaCache = mock(WorkspaceMetaCache.class);
    private final TestCaseMapper caseMapper = mock(TestCaseMapper.class);
    private final CaseSetMapper setMapper = mock(CaseSetMapper.class);
    private final CategoryService service = new CategoryService(categoryMapper, requirementMapper,
            activityService, deletionTrace, projectAccess, releasePermission, metaCache,
            caseMapper, setMapper);

    @BeforeEach
    void setUp() {
        Requirement project = new Requirement();
        project.setId(PROJECT);
        project.setWorkspaceId(WS);
        project.setName("项目一");
        when(requirementMapper.selectById(PROJECT)).thenReturn(project);
        when(releasePermission.canManageProject(USER, WS, PROJECT)).thenReturn(true);
        when(categoryMapper.maxSortOrder(WS, PROJECT, "")).thenReturn(4);
    }

    @Test
    void deleteMovesTasksDemandsAndCasesToFirstSiblingAndLogsCounts() {
        Category front = category("G1", "前端", PROJECT);
        Category back = category("G2", "后端", PROJECT);
        Category foreign = category("G9", "别的项目", OTHER_PROJECT);
        when(categoryMapper.selectById(WS, "G1")).thenReturn(front);
        when(metaCache.categories(WS)).thenReturn(Arrays.asList(front, back, foreign));
        when(categoryMapper.countTasksByCategory(WS, PROJECT, "G1")).thenReturn(3);
        when(categoryMapper.countDemandsByCategory(WS, PROJECT, "G1")).thenReturn(1);
        when(caseMapper.countByModuleId(WS, "G1")).thenReturn(2);
        when(categoryMapper.moveTasksToCategory(WS, PROJECT, "G1", "G2")).thenReturn(3);
        when(categoryMapper.moveDemandsToCategory(WS, PROJECT, "G1", "G2")).thenReturn(1);
        when(caseMapper.moveCasesToModule(WS, "G1", "G2", "后端")).thenReturn(2);
        when(categoryMapper.selectTaskIdsForCascade(WS, PROJECT, "G1"))
                .thenReturn(Arrays.asList("K1", "K2", "K3"));

        service.delete(WS, USER, "G1", null);

        verify(categoryMapper).moveTasksToCategory(WS, PROJECT, "G1", "G2");
        verify(categoryMapper).moveDemandsToCategory(WS, PROJECT, "G1", "G2");
        verify(caseMapper).moveCasesToModule(WS, "G1", "G2", "后端");
        verify(categoryMapper).deleteById(WS, "G1");
        verify(deletionTrace).logTaskCascade(WS, USER, Arrays.asList("K1", "K2", "K3"),
                "因删除分类「前端」，自动改到「后端」");
        verify(activityService).logConfig(WS,
                "项目「项目一」删除分类「前端」，其下 3 个工作项、1 个需求、2 条用例已改到「后端」");
    }

    @Test
    void deleteRejectsTargetFromAnotherProject() {
        Category front = category("G1", "前端", PROJECT);
        Category foreign = category("G9", "别的项目", OTHER_PROJECT);
        when(categoryMapper.selectById(WS, "G1")).thenReturn(front);
        when(metaCache.categories(WS)).thenReturn(Arrays.asList(front, foreign));

        assertEquals(400, assertThrows(AppException.class,
                () -> service.delete(WS, USER, "G1", "G9")).getCode());
        verify(categoryMapper, never()).moveTasksToCategory(any(), any(), any(), any());
        verify(categoryMapper, never()).deleteById(any(), any());
    }

    @Test
    void deleteRejectsDirectoryWithChildren() {
        Category front = category("G1", "前端", PROJECT);
        when(categoryMapper.selectById(WS, "G1")).thenReturn(front);
        when(categoryMapper.countChildren(WS, PROJECT, "G1")).thenReturn(2);

        assertEquals(400, assertThrows(AppException.class,
                () -> service.delete(WS, USER, "G1", null)).getCode());
        verify(categoryMapper, never()).deleteById(any(), any());
    }

    @Test
    void deleteOnlyDirectoryWithContentNeedsMigrationTarget() {
        Category only = category("G1", "其他", PROJECT);
        when(categoryMapper.selectById(WS, "G1")).thenReturn(only);
        when(metaCache.categories(WS)).thenReturn(Collections.singletonList(only));
        when(categoryMapper.countTasksByCategory(WS, PROJECT, "G1")).thenReturn(5);

        assertEquals(400, assertThrows(AppException.class,
                () -> service.delete(WS, USER, "G1", null)).getCode());
        verify(categoryMapper, never()).deleteById(any(), any());
    }

    @Test
    void deleteEmptyModuleLogsNoMigration() {
        Category front = category("G1", "前端", PROJECT);
        Category back = category("G2", "后端", PROJECT);
        when(categoryMapper.selectById(WS, "G1")).thenReturn(front);
        when(metaCache.categories(WS)).thenReturn(Arrays.asList(front, back));
        when(categoryMapper.moveTasksToCategory(WS, PROJECT, "G1", "G2")).thenReturn(0);
        when(categoryMapper.moveDemandsToCategory(WS, PROJECT, "G1", "G2")).thenReturn(0);

        service.delete(WS, USER, "G1", null);

        verify(activityService).logConfig(WS, "项目「项目一」删除分类「前端」，该分类没有工作项、需求与用例");
    }

    @Test
    void createAppendsSortOrderAndFallsBackToDefaultColor() {
        CategoryRequest req = new CategoryRequest();
        req.setName("新模块");
        req.setColor("red");
        when(categoryMapper.insert(any(Category.class))).thenReturn(1);

        service.create(WS, USER, PROJECT, req);

        ArgumentCaptor<Category> saved = ArgumentCaptor.forClass(Category.class);
        verify(categoryMapper).insert(saved.capture());
        assertEquals(PROJECT, saved.getValue().getProjectId());
        assertEquals(5, saved.getValue().getSortOrder(), "新模块排在现有模块之后");
        assertEquals("#8a8578", saved.getValue().getColor(), "非法颜色回落到默认色");
    }

    @Test
    void createAllowedForWriteMemberWithoutManagePermission() {
        when(releasePermission.canManageProject(USER, WS, PROJECT)).thenReturn(false);
        CategoryRequest req = new CategoryRequest();
        req.setName("新模块");
        when(categoryMapper.insert(any(Category.class))).thenReturn(1);

        service.create(WS, USER, PROJECT, req);

        verify(projectAccess).assertWrite(WS, USER, PROJECT);
        verify(categoryMapper).insert(any(Category.class));
    }

    @Test
    void treePagePaginatesFlatNodesWithNodeTotal() {
        Category a = category("G1", "A", PROJECT);
        Category a1 = category("G2", "A1", PROJECT);
        a1.setParentId("G1");
        Category b = category("G3", "B", PROJECT);
        when(categoryMapper.selectByProject(WS, PROJECT)).thenReturn(Arrays.asList(a, a1, b));
        when(caseMapper.countFacetsByModuleId(WS, PROJECT)).thenReturn(Collections.emptyList());

        PageResult<CaseModuleNode> first = service.treePage(WS, USER, PROJECT, 0, 2);
        assertEquals(3, first.getTotal(), "total 是节点总数，不是根分类数");
        assertEquals(2, first.getLimit());
        assertEquals(2, first.getItems().size());
        assertEquals("G1", first.getItems().get(0).getId());
        assertEquals("G2", first.getItems().get(1).getId(), "子节点按 DFS 紧跟父节点");
        assertTrue(first.isHasMore(), "以节点计 offset+limit 仍小于节点总数");

        PageResult<CaseModuleNode> second = service.treePage(WS, USER, PROJECT, 2, 2);
        assertEquals(1, second.getItems().size());
        assertEquals("G3", second.getItems().get(0).getId());
        assertFalse(second.isHasMore(), "最后一页 hasMore=false");

        PageResult<CaseModuleNode> beyond = service.treePage(WS, USER, PROJECT, 9, 2);
        assertTrue(beyond.getItems().isEmpty());
        assertEquals(3, beyond.getTotal());
        assertFalse(beyond.isHasMore());
    }

    private Category category(String id, String name, String projectId) {
        Category category = new Category();
        category.setId(id);
        category.setWorkspaceId(WS);
        category.setProjectId(projectId);
        category.setName(name);
        category.setSortOrder(0);
        return category;
    }
}
