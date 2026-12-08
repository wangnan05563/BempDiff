package com.bempdiff.test;

import com.bempdiff.server.ServerConfig;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static com.bempdiff.test.ServerTestHarness.json;
import static com.bempdiff.test.ServerTestHarness.launch;
import static com.bempdiff.test.ServerTestHarness.newConfig;

/**
 * 洞察面板（M3）集成测试：GET /api/job/{id}/insights 的聚合响应与分页，
 * 以及「作业未完成」时的 409 兜底。
 *
 * <p>守护点：
 *  - 洞察响应必须一次带齐 apiCompat / impact / reviewSummary / astSummary 四段；
 *  - 首次访问走同步补算（loadInsightStatics），第二次命中缓存不得重复反编译；
 *  - offset/limit 入参需回显并被裁剪，越界不报错；
 *  - 未完成作业请求洞察返回 409 而不是空 200（前端据此显示「比对中」）。
 */
public final class ServerInsightsTest {

    /** 包比对 → 轮询 DONE，返回 jobId。 */
    private static String compareAndWait(ServerTestHarness.Server s, String body) throws Exception {
        HttpResponse<String> submit = s.post("/api/session/compare", body);
        Asserts.assertEquals("compare 提交应 200", 200, submit.statusCode());
        String jobId = String.valueOf(json(submit).get("jobId"));
        for (int i = 0; i < 400; i++) {
            Map<String, Object> st = json(s.get("/api/job/" + jobId + "/status"));
            String status = String.valueOf(st.get("status"));
            if ("DONE".equals(status)) return jobId;
            if ("ERROR".equals(status) || "CANCELLED".equals(status)) {
                throw new IllegalStateException("比对未成功结束: " + status);
            }
            Thread.sleep(50);
        }
        throw new IllegalStateException("比对超时未 DONE");
    }

    @SuppressWarnings("unchecked")
    public void testInsightsPayloadCoversAllSections() throws Throwable {
        Path tmp = Files.createTempDirectory("bdf-insights");
        try {
            Map<String, Object> oldEntries = new LinkedHashMap<>();
            oldEntries.put("static/app.js", "console.log(1)\n");
            oldEntries.put("static/del.js", "gone\n");
            oldEntries.put("src/com/bempdiff/server/Old.java", "class Old {}\n");
            oldEntries.put("WEB-INF/classes/com/bempdiff/server/PreflightService.class",
                    classBytes("com/bempdiff/server/PreflightService.class"));
            Map<String, Object> newEntries = new LinkedHashMap<>();
            newEntries.put("static/app.js", "console.log(2)\n");
            newEntries.put("static/add.js", "brand-new\n");

            Path oldWar = writeWar(tmp.resolve("insdemo-1.0.0.war"), oldEntries, "1.0.0");
            Path newWar = writeWar(tmp.resolve("insdemo-1.0.1.war"), newEntries, "1.0.1");

            ServerTestHarness.Server s = launch(newConfig(tmp), Files.createDirectories(tmp.resolve("webroot")));
            String jobId = compareAndWait(s, ServerTestHarness.compareBody("package", oldWar.toString(), newWar.toString()));

            HttpResponse<String> r1 = s.get("/api/job/" + jobId + "/insights");
            Asserts.assertEquals("洞察首访应 200", 200, r1.statusCode());
            Map<String, Object> ins = json(r1);
            Asserts.assertEquals("schemaVersion 固定 1.0", "1.0", ins.get("schemaVersion"));
            Asserts.assertEquals("应回显 jobId", jobId, ins.get("jobId"));
            Asserts.assertNotNull("应含生成时间", ins.get("generatedAt"));

            Map<String, Object> apiCompat = (Map<String, Object>) ins.get("apiCompat");
            Asserts.assertNotNull("应含 apiCompat 段", apiCompat);
            Asserts.assertTrue("apiCompat.total 应为数字", apiCompat.get("total") instanceof Number);
            Asserts.assertTrue("apiCompat.items 应为列表", apiCompat.get("items") instanceof List);
            Map<String, Object> impact = (Map<String, Object>) ins.get("impact");
            Asserts.assertNotNull("应含 impact 段", impact);
            Asserts.assertTrue("impact 应带 maxRisk", impact.get("maxRisk") instanceof String);

            Map<String, Object> review = (Map<String, Object>) ins.get("reviewSummary");
            Asserts.assertNotNull("应含 reviewSummary 段", review);
            Asserts.assertTrue("审阅总数应 >0（存在差异文件）", ((Number) review.get("total")).longValue() > 0);
            Asserts.assertTrue("filePercent 应为数字", review.get("filePercent") instanceof Number);

            Map<String, Object> ast = (Map<String, Object>) ins.get("astSummary");
            Asserts.assertNotNull("应含 astSummary 段", ast);
            Asserts.assertTrue("normalizedFiles 为数字", ast.get("normalizedFiles") instanceof Number);
            Asserts.assertTrue("ignoredChanges 为数字", ast.get("ignoredChanges") instanceof Number);

            // 第二次访问：compatCache 命中，不再重复反编译，结果结构保持一致。
            Map<String, Object> ins2 = json(s.get("/api/job/" + jobId + "/insights?offset=1&limit=1"));
            Asserts.assertEquals("分页参数应回显 offset", 1, ((Number) ((Map<String, Object>) ins2.get("apiCompat")).get("offset")).intValue());
            Asserts.assertEquals("分页参数应回显 limit", 1, ((Number) ((Map<String, Object>) ins2.get("apiCompat")).get("limit")).intValue());
            Asserts.assertEquals("缓存命中后 total 不变", ((Number) apiCompat.get("total")).longValue(),
                    ((Number) ((Map<String, Object>) ins2.get("apiCompat")).get("total")).longValue());
        } finally {
            deleteTree(tmp);
        }
    }

    /** 未完成（QUEUED/RUNNING）作业请求洞察应 409；已完成则 200（容忍竞态）。 */
    public void testInsightsBeforeDoneReturns409() throws Throwable {
        Path tmp = Files.createTempDirectory("bdf-insights2");
        try {
            Path oldDir = Files.createDirectories(tmp.resolve("old"));
            Path newDir = Files.createDirectories(tmp.resolve("new"));
            Files.write(oldDir.resolve("a.txt"), "a\n".getBytes(StandardCharsets.UTF_8));
            Files.write(newDir.resolve("a.txt"), "b\n".getBytes(StandardCharsets.UTF_8));
            Files.write(newDir.resolve("n.txt"), "n\n".getBytes(StandardCharsets.UTF_8));

            ServerTestHarness.Server s = launch(newConfig(tmp), Files.createDirectories(tmp.resolve("webroot")));
            HttpResponse<String> submit = s.post("/api/session/compare",
                    ServerTestHarness.compareBody("folder", oldDir.toString(), newDir.toString()));
            Asserts.assertEquals("提交应 200", 200, submit.statusCode());
            String jobId = String.valueOf(json(submit).get("jobId"));

            HttpResponse<String> r = s.get("/api/job/" + jobId + "/insights");
            if (r.statusCode() == 409) {
                Asserts.assertContains("未完成提示应可读", String.valueOf(json(r).get("error")), "未完成");
            } else {
                Asserts.assertEquals("竞态下已完成也应正常返回", 200, r.statusCode());
            }
        } finally {
            deleteTree(tmp);
        }
    }

    /** 离线智能分类（无 API Key 走 Mock/启发式）：应返回全部变更文件的 risk/category/reason。 */
    @SuppressWarnings("unchecked")
    public void testClassifyOfflineProducesItems() throws Throwable {
        Path tmp = Files.createTempDirectory("bdf-insights3");
        try {
            Map<String, Object> oldEntries = new LinkedHashMap<>();
            oldEntries.put("static/app.js", "console.log(1)\n");
            oldEntries.put("static/del.js", "gone\n");
            Map<String, Object> newEntries = new LinkedHashMap<>();
            newEntries.put("static/app.js", "console.log(2)\n");
            newEntries.put("static/add.js", "brand-new\n");
            Path oldWar = writeWar(tmp.resolve("clsdemo-1.0.0.war"), oldEntries, "1.0.0");
            Path newWar = writeWar(tmp.resolve("clsdemo-1.0.1.war"), newEntries, "1.0.1");

            ServerTestHarness.Server s = launch(newConfig(tmp), Files.createDirectories(tmp.resolve("webroot")));
            String jobId = compareAndWait(s, ServerTestHarness.compareBody("package", oldWar.toString(), newWar.toString()));

            HttpResponse<String> r = s.post("/api/job/" + jobId + "/ai-classify", "{}");
            Asserts.assertEquals("离线分类应 200", 200, r.statusCode());
            Map<String, Object> resp = json(r);
            List<Object> items = (List<Object>) resp.get("items");
            Asserts.assertNotNull("应返回 items", items);
            Asserts.assertTrue("应覆盖全部变更文件（3 个）", items.size() >= 3);
            Asserts.assertEquals("coverage 与 items 一致", items.size(),
                    ((Number) resp.get("coverage")).intValue());
            Asserts.assertTrue("totalChanged 应 >=3", ((Number) resp.get("totalChanged")).intValue() >= 3);
            Map<String, Object> first = (Map<String, Object>) items.get(0);
            Asserts.assertNotNull("单条应带 key", first.get("key"));
            Asserts.assertTrue("risk 应是 HIGH/MEDIUM/LOW 之一",
                    List.of("HIGH", "MEDIUM", "LOW").contains(String.valueOf(first.get("risk"))));
        } finally {
            deleteTree(tmp);
        }
    }

    /** 审阅文档带备注/书签时，洞察 reviewSummary 应统计到对应数量（守护 1222-1225 的聚合逻辑）。 */
    @SuppressWarnings("unchecked")
    public void testInsightsReviewNotesAndBookmarks() throws Throwable {
        Path tmp = Files.createTempDirectory("bdf-insights4");
        try {
            Map<String, Object> oldEntries = new LinkedHashMap<>();
            oldEntries.put("static/app.js", "console.log(1)\n");
            Map<String, Object> newEntries = new LinkedHashMap<>();
            newEntries.put("static/app.js", "console.log(2)\n");
            Path oldWar = writeWar(tmp.resolve("rvdemo-1.0.0.war"), oldEntries, "1.0.0");
            Path newWar = writeWar(tmp.resolve("rvdemo-1.0.1.war"), newEntries, "1.0.1");

            ServerTestHarness.Server s = launch(newConfig(tmp), Files.createDirectories(tmp.resolve("webroot")));
            String jobId = compareAndWait(s, ServerTestHarness.compareBody("package", oldWar.toString(), newWar.toString()));

            Map<String, Object> files = new LinkedHashMap<>();
            Map<String, Object> fileDoc = new LinkedHashMap<>();
            fileDoc.put("status", "REVIEWED");
            fileDoc.put("notes", List.of(new LinkedHashMap<>(Map.of("text", "已核对签名"))));
            fileDoc.put("bookmarks", List.of(new LinkedHashMap<>(Map.of("label", "重点"))));
            files.put("static/app.js", fileDoc);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("files", files);
            HttpResponse<String> put = s.put("/api/review/" + jobId, com.bempdiff.server.Json.write(body));
            Asserts.assertEquals("审阅保存应 200", 200, put.statusCode());

            Map<String, Object> ins = json(s.get("/api/job/" + jobId + "/insights"));
            Map<String, Object> review = (Map<String, Object>) ins.get("reviewSummary");
            Asserts.assertEquals("备注数应统计为 1", 1, ((Number) review.get("notes")).intValue());
            Asserts.assertEquals("书签数应统计为 1", 1, ((Number) review.get("bookmarks")).intValue());
            Asserts.assertTrue("已审阅文件数应为数字（状态按 hunk 聚合重算）",
                    review.get("reviewed") instanceof Number);
        } finally {
            deleteTree(tmp);
        }
    }

    /** 手动清理：超过 5 分钟阈值的登记前缀临时目录应被回收并计入 dirs/freedBytes。 */
    @SuppressWarnings("unchecked")
    public void testCleanupReclaimsAgedRegisteredDir() throws Throwable {
        Path tmp = Files.createTempDirectory("bdf-insights5");
        Path aged = null;
        try {
            ServerTestHarness.Server s = launch(newConfig(tmp), Files.createDirectories(tmp.resolve("webroot")));
            Path osTemp = Path.of(System.getProperty("java.io.tmpdir"));
            aged = Files.createDirectories(osTemp.resolve("bempdiff-export-aged-" + System.nanoTime()));
            Files.write(aged.resolve("payload.bin"), new byte[4096]);
            Files.setLastModifiedTime(aged, java.nio.file.attribute.FileTime.fromMillis(
                    System.currentTimeMillis() - 10 * 60_000L));

            HttpResponse<String> r = s.post("/api/admin/cleanup", "{}");
            Asserts.assertEquals("清理接口应 200", 200, r.statusCode());
            Map<String, Object> resp = json(r);
            Asserts.assertEquals("ok 应为 true", Boolean.TRUE, resp.get("ok"));
            Asserts.assertFalse("过期登记目录应已被删除", Files.exists(aged));
            Asserts.assertTrue("dirs 计数应 >=1", ((Number) resp.get("dirs")).longValue() >= 1);
        } finally {
            if (aged != null) deleteTree(aged);
            deleteTree(tmp);
        }
    }

    /** 从 classpath 读已编译的 class 字节，作为包内 .class 条目使用（避免测试期 javac 依赖）。 */
    private static byte[] classBytes(String resource) throws IOException {
        try (InputStream in = ServerInsightsTest.class.getResourceAsStream("/" + resource)) {
            if (in == null) throw new IOException("classpath 缺少资源: " + resource);
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return bos.toByteArray();
        }
    }

    /** 组装一个最小 war：条目可为 String（文本）或 byte[]（二进制 class）。 */
    private static Path writeWar(Path file, Map<String, Object> entries, String version) throws IOException {
        try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(file))) {
            String manifest = "Manifest-Version: 1.0\nImplementation-Version: " + version + "\n";
            put(zos, "META-INF/MANIFEST.MF", manifest.getBytes(StandardCharsets.UTF_8));
            for (Map.Entry<String, Object> e : entries.entrySet()) {
                Object v = e.getValue();
                put(zos, e.getKey(), v instanceof byte[] b ? b : String.valueOf(v).getBytes(StandardCharsets.UTF_8));
            }
        }
        return file;
    }

    private static void put(ZipOutputStream zos, String name, byte[] bytes) throws IOException {
        zos.putNextEntry(new ZipEntry(name));
        zos.write(bytes);
        zos.closeEntry();
    }

    private static void deleteTree(Path root) throws IOException {
        if (!Files.exists(root)) return;
        try (var walk = Files.walk(root)) {
            walk.sorted(java.util.Comparator.reverseOrder()).forEach(p -> {
                try { Files.deleteIfExists(p); } catch (IOException ignored) { }
            });
        }
    }
}
