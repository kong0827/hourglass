package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.ReqDocSaveRequest;
import com.hourglass.dto.ReqDocShareResponse;
import com.hourglass.entity.Attachment;
import com.hourglass.entity.ReqDocShare;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ReqDocShareMapper;
import com.hourglass.mapper.RequirementDocHistoryMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDateTime;
import java.util.Base64;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 保存时转换口径：只有 final=true 才把内联 base64 抽成附件；
 * 复制文档解耦图片、公开分享改写签名取图地址。
 */
class RequirementDocInlineImageTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String DOC = "D1";
    private static final String REQ = "R1";
    private static final String PNG = Base64.getEncoder().encodeToString(
            new byte[]{(byte) 0x89, 'P', 'N', 'G', 1, 2, 3, 4});

    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final RequirementDocHistoryMapper history = mock(RequirementDocHistoryMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final UserMapper users = mock(UserMapper.class);
    private final WorkActivityService activities = mock(WorkActivityService.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final ReqDocShareMapper shares = mock(ReqDocShareMapper.class);
    private final WorkspaceMapper workspaces = mock(WorkspaceMapper.class);
    private final NotificationEventService notifications = mock(NotificationEventService.class);
    private final AttachmentService attachments = mock(AttachmentService.class);

    private final RequirementDocService service = new RequirementDocService(docs, history,
            mock(com.hourglass.mapper.RequirementDocCommentMapper.class), reqs, users,
            mock(TaskMapper.class), activities, mock(DemandMapper.class), access, notifications,
            shares, workspaces, mock(DocPreviewService.class), mock(DeletionTraceService.class));

    @BeforeEach
    void wireInlineImageService() {
        ReflectionTestUtils.setField(service, "attachmentService", attachments);
        ReflectionTestUtils.setField(service, "inlineImages", new InlineImageService(attachments));
        when(attachments.storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any(byte[].class))).thenReturn(attachment("A1"));
        when(reqs.selectById(REQ)).thenReturn(project());
        when(access.roleOf(WS, USER)).thenReturn("member");
        when(docs.update(any(RequirementDoc.class), any())).thenReturn(1);
    }

    private Attachment attachment(String id) {
        Attachment a = new Attachment();
        a.setId(id);
        return a;
    }

    private Requirement project() {
        Requirement r = new Requirement();
        r.setId(REQ);
        r.setWorkspaceId(WS);
        return r;
    }

    private RequirementDoc doc() {
        RequirementDoc d = new RequirementDoc();
        d.setId(DOC);
        d.setWorkspaceId(WS);
        d.setReqId(REQ);
        d.setTitle("文档");
        d.setDocType("other");
        d.setFormat("html");
        d.setStatus("draft");
        d.setSortOrder(0);
        d.setVisibility("team");
        d.setPublishedAt(LocalDateTime.now());
        return d;
    }

    private String base64Img() {
        return "<img src=\"data:image/png;base64," + PNG + "\">";
    }

    private ReqDocSaveRequest request(boolean withFinal) {
        ReqDocSaveRequest req = new ReqDocSaveRequest();
        req.setReqId(REQ);
        req.setTitle("文档");
        req.setFormat("html");
        req.setContent(base64Img());
        req.setStatus("draft");
        if (withFinal) {
            req.setFinalSave(true);
        }
        return req;
    }

    private RequirementDoc capturedUpdate() {
        ArgumentCaptor<RequirementDoc> captor = ArgumentCaptor.forClass(RequirementDoc.class);
        verify(docs).update(captor.capture(), any());
        return captor.getValue();
    }

    @Test
    void autosaveWithoutFinalKeepsInlineBase64() {
        when(docs.selectById(DOC)).thenReturn(doc());

        service.update(USER, WS, DOC, request(false));

        RequirementDoc saved = capturedUpdate();
        assertTrue(saved.getContent().indexOf("data:image/png;base64,") >= 0, "未确认保存不得转换");
        verify(attachments, never()).storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any(byte[].class));
    }

    @Test
    void finalSaveConvertsInlineBase64ToAttachment() {
        when(docs.selectById(DOC)).thenReturn(doc());

        service.update(USER, WS, DOC, request(true));

        RequirementDoc saved = capturedUpdate();
        assertEquals("<img src=\"/api/attachments/A1/download\">", saved.getContent());
        verify(attachments).storeInlineImage(eq(USER), eq(WS), eq(DOC),
                eq(AttachmentService.KIND_DOC), eq("inline.png"), eq("image/png"), any(byte[].class));
    }

    @Test
    void finalSaveOnUnchangedBodyStillConverts() {
        RequirementDoc existing = doc();
        existing.setContent(base64Img());
        when(docs.selectById(DOC)).thenReturn(existing);

        service.update(USER, WS, DOC, request(true));

        assertEquals("<img src=\"/api/attachments/A1/download\">", capturedUpdate().getContent());
    }

    @Test
    void conversionFailureDoesNotBlockSave() {
        when(docs.selectById(DOC)).thenReturn(doc());
        when(attachments.storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any(byte[].class)))
                .thenThrow(new RuntimeException("磁盘不可写"));

        service.update(USER, WS, DOC, request(true));

        RequirementDoc saved = capturedUpdate();
        assertTrue(saved.getContent().indexOf("data:image/png;base64,") >= 0, "转换失败保留原文，保存照常完成");
    }

    @Test
    void createConvertsInlineImagesByDefault() {
        ReqDocSaveRequest req = request(false);

        service.create(USER, WS, req);

        ArgumentCaptor<RequirementDoc> captor = ArgumentCaptor.forClass(RequirementDoc.class);
        verify(docs).insert(captor.capture());
        assertEquals("<img src=\"/api/attachments/A1/download\">", captor.getValue().getContent());
    }

    @Test
    void duplicateCopiesReferencedImagesAndRewritesIds() {
        RequirementDoc src = doc();
        src.setContent("<p>x</p><img src=\"/api/attachments/A1/download\">");
        when(docs.selectById(DOC)).thenReturn(src);
        when(attachments.copyDocAttachment(eq(USER), eq(WS), eq(DOC), eq("A1"), anyString()))
                .thenReturn(attachment("A2"));

        service.duplicate(USER, WS, DOC);

        ArgumentCaptor<RequirementDoc> captor = ArgumentCaptor.forClass(RequirementDoc.class);
        verify(docs).insert(captor.capture());
        RequirementDoc copy = captor.getValue();
        assertTrue(copy.getContent().contains("/api/attachments/A2/download"),
                "副本必须指向自己的一份附件：" + copy.getContent());
        assertFalse(copy.getContent().contains("/api/attachments/A1/download"));
    }

    @Test
    void duplicateKeepsImageQueryWhenRewritingIds() {
        RequirementDoc src = doc();
        src.setContent("<p>x</p><img src=\"/api/attachments/A1/download?w=1600\">");
        when(docs.selectById(DOC)).thenReturn(src);
        when(attachments.copyDocAttachment(eq(USER), eq(WS), eq(DOC), eq("A1"), anyString()))
                .thenReturn(attachment("A2"));

        service.duplicate(USER, WS, DOC);

        ArgumentCaptor<RequirementDoc> captor = ArgumentCaptor.forClass(RequirementDoc.class);
        verify(docs).insert(captor.capture());
        assertTrue(captor.getValue().getContent().contains("/api/attachments/A2/download?w=1600"),
                "副本改写附件 id 时保留宽度参数：" + captor.getValue().getContent());
    }

    @Test
    void publicShareRewritesImageWithQueryWithoutLeakingItAfterSig() {
        ReqDocShare share = new ReqDocShare();
        share.setWorkspaceId(WS);
        share.setDocId(DOC);
        share.setToken("TOKEN1");
        share.setExpiresAt(LocalDateTime.now().plusDays(1));
        when(shares.selectByToken("TOKEN1")).thenReturn(share);
        RequirementDoc d = doc();
        d.setContent("<p>x</p><img src=\"/api/attachments/A1/download?w=1600\">");
        when(docs.selectById(DOC)).thenReturn(d);
        Workspace ws = new Workspace();
        ws.setName("演示空间");
        when(workspaces.selectById(WS)).thenReturn(ws);

        ReqDocShareResponse resp = service.publicShare("TOKEN1");

        Matcher m = Pattern.compile("/api/share/docs/image\\?token=TOKEN1&id=A1&exp=(\\d+)&sig=([0-9a-f]+)")
                .matcher(resp.getContent());
        assertTrue(m.find());
        assertEquals("<p>x</p><img src=\"" + m.group() + "\">", resp.getContent(),
                "原 URL 的查询参数不能残留在签名之后：" + resp.getContent());
    }

    @Test
    void publicShareRewritesImagesToSignedUrlAndServesThem() {
        ReqDocShare share = new ReqDocShare();
        share.setWorkspaceId(WS);
        share.setDocId(DOC);
        share.setToken("TOKEN1");
        share.setExpiresAt(LocalDateTime.now().plusDays(1));
        when(shares.selectByToken("TOKEN1")).thenReturn(share);
        RequirementDoc d = doc();
        d.setContent("<p>x</p><img src=\"/api/attachments/A1/download\">");
        when(docs.selectById(DOC)).thenReturn(d);
        Workspace ws = new Workspace();
        ws.setName("演示空间");
        when(workspaces.selectById(WS)).thenReturn(ws);
        when(attachments.getDocImage(WS, DOC, "A1")).thenReturn(attachment("A1"));

        ReqDocShareResponse resp = service.publicShare("TOKEN1");

        Matcher m = Pattern.compile("/api/share/docs/image\\?token=TOKEN1&id=A1&exp=(\\d+)&sig=([0-9a-f]+)")
                .matcher(resp.getContent());
        assertTrue(m.find(), "分享正文里的图片要改写成签名地址：" + resp.getContent());
        String exp = m.group(1);
        String sig = m.group(2);

        Attachment served = service.publicShareImage("TOKEN1", "A1", exp, sig);
        assertEquals("A1", served.getId());
    }

    @Test
    void publicShareImageRejectsTamperedSignature() {
        when(shares.selectByToken("TOKEN1")).thenReturn(share());

        AppException ex = assertThrows(AppException.class, () -> service.publicShareImage(
                "TOKEN1", "A1", String.valueOf(System.currentTimeMillis() / 1000L + 60), "deadbeef"));

        assertEquals(404, ex.getCode());
        verify(attachments, never()).getDocImage(anyString(), anyString(), anyString());
    }

    @Test
    void publicShareImageRejectsExpiredLink() {
        when(shares.selectByToken("TOKEN1")).thenReturn(share());

        AppException ex = assertThrows(AppException.class, () -> service.publicShareImage(
                "TOKEN1", "A1", String.valueOf(System.currentTimeMillis() / 1000L - 10), "whatever"));

        assertEquals(404, ex.getCode());
    }

    @Test
    void optimizeConvertsInlineImagesAndReportsCounts() {
        RequirementDoc existing = doc();
        existing.setContent(base64Img());
        when(docs.selectById(DOC)).thenReturn(existing);

        java.util.Map<String, Object> out = service.optimizeInlineImages(USER, WS, DOC);

        assertEquals(1, out.get("images"));
        assertEquals(1, out.get("converted"));
        assertTrue(((Integer) out.get("savedBytes")) > 0, "转换后正文应缩小");
        assertEquals("<img src=\"/api/attachments/A1/download\">", capturedUpdate().getContent());
        verify(activities).record(eq(WS), eq(WorkActivityService.REQUIREMENT_DOC), eq(DOC), eq(USER),
                eq("update"), eq("把 1 张内联图片转为附件存储"));
    }

    @Test
    void optimizeIsNoopWhenNoInlineImages() {
        RequirementDoc existing = doc();
        existing.setContent("<p>纯文本</p>");
        when(docs.selectById(DOC)).thenReturn(existing);

        java.util.Map<String, Object> out = service.optimizeInlineImages(USER, WS, DOC);

        assertEquals(0, out.get("images"));
        assertEquals(0, out.get("converted"));
        verify(docs, never()).update(any(RequirementDoc.class), any());
        verify(attachments, never()).storeInlineImage(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), any(byte[].class));
    }

    @Test
    void optimizeRejectsReadOnlyUser() {
        when(docs.selectById(DOC)).thenReturn(doc());
        org.mockito.Mockito.doThrow(new AppException(403, "你对该项目只有查看权限"))
                .when(access).assertWrite(WS, USER, REQ);

        AppException ex = assertThrows(AppException.class,
                () -> service.optimizeInlineImages(USER, WS, DOC));

        assertEquals(403, ex.getCode());
        verify(docs, never()).update(any(RequirementDoc.class), any());
    }

    @Test
    void optimizeReportsConflictWhenDocChangedConcurrently() {
        RequirementDoc existing = doc();
        existing.setContent(base64Img());
        when(docs.selectById(DOC)).thenReturn(existing);
        when(docs.update(any(RequirementDoc.class), any())).thenReturn(0);

        AppException ex = assertThrows(AppException.class,
                () -> service.optimizeInlineImages(USER, WS, DOC));

        assertEquals(409, ex.getCode());
        verify(activities, never()).record(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString());
    }

    private ReqDocShare share() {
        ReqDocShare share = new ReqDocShare();
        share.setWorkspaceId(WS);
        share.setDocId(DOC);
        share.setToken("TOKEN1");
        share.setExpiresAt(LocalDateTime.now().plusDays(1));
        return share;
    }
}
