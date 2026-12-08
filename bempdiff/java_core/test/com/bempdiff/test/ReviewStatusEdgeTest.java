package com.bempdiff.test;

import com.bempdiff.server.ReviewStatusCalculator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** T01549：ReviewStatusCalculator 边界分支（空输入 / 计数越界 / 宽松数值解析）。 */
public final class ReviewStatusEdgeTest {

    public void testNormalizeFileNullKeepsDefaults() {
        Map<String, Object> out = ReviewStatusCalculator.normalizeFile(null);
        Asserts.assertEquals("空文件应归一为未审", "unreviewed", out.get("status"));
        Asserts.assertEquals("hunkTotal 应补 0", 0, out.get("hunkTotal"));
        Asserts.assertTrue("hunks 应为空 Map", ((Map<?, ?>) out.get("hunks")).isEmpty());
        Asserts.assertTrue("lines 应为空 List", ((List<?>) out.get("lines")).isEmpty());
    }

    public void testNormalizeDocumentNullAndBlankUser() {
        Map<String, Object> out = ReviewStatusCalculator.normalizeDocument("job-edge", null, "");
        Asserts.assertEquals("schemaVersion 固定 1.0", "1.0", out.get("schemaVersion"));
        Asserts.assertEquals("jobId 回填", "job-edge", out.get("jobId"));
        Asserts.assertTrue("user 应回退到系统用户", String.valueOf(out.get("user")).length() > 0);
        Asserts.assertTrue("updatedAt 应自动补齐", String.valueOf(out.get("updatedAt")).contains("T"));
        Asserts.assertTrue("files 应为空 Map", ((Map<?, ?>) out.get("files")).isEmpty());

        Map<String, Object> keep = new LinkedHashMap<>();
        keep.put("user", "alice");
        keep.put("updatedAt", "2026-12-09T05:00:00+08:00");
        Map<String, Object> files = new LinkedHashMap<>();
        Map<String, Object> onlyEmptyKey = new LinkedHashMap<>();
        onlyEmptyKey.put("", new LinkedHashMap<>());
        files.putAll(onlyEmptyKey);
        keep.put("files", files);
        keep.put("summary", Map.of("totalFiles", 1));
        Map<String, Object> normalized = ReviewStatusCalculator.normalizeDocument("job-2", keep, null);
        Asserts.assertEquals("显式 user 优先", "alice", normalized.get("user"));
        Asserts.assertEquals("显式 updatedAt 保留", "2026-12-09T05:00:00+08:00", normalized.get("updatedAt"));
        Asserts.assertTrue("空 key 文件应丢弃", ((Map<?, ?>) normalized.get("files")).isEmpty());
        Asserts.assertFalse("summary 派生字段应被移除", normalized.containsKey("summary"));
    }

    public void testSummarizeNullDocument() {
        Map<String, Object> s = ReviewStatusCalculator.summarize(null);
        Asserts.assertEquals("空文档文件数 0", 0, s.get("totalFiles"));
        Asserts.assertEquals("空文档百分比 0", 0, s.get("filePercent"));
        Asserts.assertEquals("空文档 Hunk 百分比 0", 0, s.get("hunkPercent"));
    }

    public void testReviewedHunksExceedHunkTotal() {
        Map<String, Object> doc = new LinkedHashMap<>();
        Map<String, Object> hunks = new LinkedHashMap<>();
        hunks.put("h1", "reviewed");
        hunks.put("h2", "approved");
        Map<String, Object> file = new LinkedHashMap<>();
        file.put("hunkTotal", 0);
        file.put("hunks", hunks);
        Map<String, Object> files = new LinkedHashMap<>();
        files.put("src/A.java", file);
        doc.put("files", files);

        Map<String, Object> s = ReviewStatusCalculator.summarize(doc);
        Asserts.assertEquals("Hunk 总数应被已审数抬高", 2, ((Number) s.get("totalHunks")).intValue());
        Asserts.assertEquals("已审 Hunk 计数", 2, ((Number) s.get("reviewedHunks")).intValue());
        Asserts.assertEquals("Hunk 百分比 100", 100, s.get("hunkPercent"));
    }

    public void testLooseNumericParsingAndBrokenHunks() {
        Map<String, Object> doc = new LinkedHashMap<>();
        Map<String, Object> files = new LinkedHashMap<>();

        Map<String, Object> a = new LinkedHashMap<>();
        a.put("hunkTotal", " 3 ");
        Map<String, Object> aHunks = new LinkedHashMap<>();
        aHunks.put("h1", "reviewed");
        aHunks.put("h2", "needs_review");
        a.put("hunks", aHunks);
        a.put("status", "in_progress");
        files.put("a", a);

        Map<String, Object> b = new LinkedHashMap<>();
        b.put("hunkTotal", "x");
        b.put("hunks", "broken");
        b.put("status", "needs_review");
        files.put("b", b);

        Map<String, Object> c = new LinkedHashMap<>();
        c.put("hunkTotal", null);
        c.put("status", "unknown-status");
        files.put("c", c);

        doc.put("files", files);
        Map<String, Object> s = ReviewStatusCalculator.summarize(doc);
        Asserts.assertEquals("文件数 3", 3, s.get("totalFiles"));
        Asserts.assertEquals("需复核文件 1", 1, s.get("needsReviewFiles"));
        Asserts.assertEquals("无法解析的 hunkTotal 回退 0", 3, ((Number) s.get("totalHunks")).intValue());
        Asserts.assertEquals("已审 Hunk 1", 1, ((Number) s.get("reviewedHunks")).intValue());
        Asserts.assertEquals("需复核 Hunk 1", 1, ((Number) s.get("needsReviewHunks")).intValue());
        Asserts.assertEquals("未知状态归为未审", 1, s.get("unreviewedFiles"));
    }
}
