package com.bempdiff.server;

import java.io.IOException;
import java.nio.charset.MalformedInputException;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * T06218 文件级审阅文档持久化：{@code ~/.bempdiff/reviews/{jobId}.json}。
 *
 * <p>安全与可靠性约定：
 * - jobId 只允许 {@code [A-Za-z0-9_-]}，防止路径穿越；
 * - 先写同目录临时文件再原子 move，进程中断不会留下半截 JSON；
 * - 读到损坏 JSON 时改名备份 {@code .bad-<ts>}，返回空文档而不是阻塞工作区；
 * - 按 jobId 串行读写（本地单用户场景，避免并发 PUT 互相覆盖）。
 */
public final class ReviewStore {

    public static final long MAX_BODY_BYTES = 8L * 1024 * 1024;
    /** M-16：本地审阅目录的保留上限，防止任意 jobId 持续写入把磁盘撑满。 */
    public static final int MAX_REVIEW_FILES = 300;
    public static final long MAX_TOTAL_BYTES = 64L * 1024 * 1024;
    /** 触发淘汰后回落到低水位，避免目录刚满时每次保存都重新淘汰。 */
    private static final int PRUNE_LOW_FILES = MAX_REVIEW_FILES - 20;
    private static final long PRUNE_LOW_BYTES = MAX_TOTAL_BYTES - MAX_BODY_BYTES;
    private static final Pattern JOB_ID = Pattern.compile("[A-Za-z0-9_-]{1,64}");
    private static final DateTimeFormatter BAD_TS = DateTimeFormatter.ofPattern("yyyyMMddHHmmss")
            .withZone(ZoneId.systemDefault());
    private static final String KEY_SCHEMA_VERSION = "schemaVersion";
    private static final String KEY_JOB_ID = "jobId";
    private static final String KEY_FILES = "files";

    private final Path dir;
    /** 目录内 *.json 的大小索引：首次保存时扫描一次，之后随 save/delete 增量维护。 */
    private final Map<Path, Long> fileSizes = new HashMap<>();
    private boolean indexLoaded;
    private long indexedBytes;

    public ReviewStore() {
        this(defaultDirectory());
    }

    public ReviewStore(Path dir) {
        this.dir = dir;
    }

    public static Path defaultDirectory() {
        String override = System.getProperty("bempdiff.reviewDir", "").trim();
        if (!override.isEmpty()) return Path.of(override);
        String home = System.getProperty("user.home", ".");
        return Path.of(home, ".bempdiff", "reviews");
    }

    public Path directory() {
        return dir;
    }

    public static boolean isValidJobId(String jobId) {
        return jobId != null && JOB_ID.matcher(jobId).matches();
    }

    public Path fileFor(String jobId) {
        requireJobId(jobId);
        return dir.resolve(jobId + ".json");
    }

    /** 读取结果：exists=false 表示从未保存过（前端据此触发旧 localStorage 迁移）。 */
    public static final class LoadResult {
        public final Map<String, Object> doc;
        public final boolean exists;
        public final boolean corruptBackup;

        LoadResult(Map<String, Object> doc, boolean exists, boolean corruptBackup) {
            this.doc = doc;
            this.exists = exists;
            this.corruptBackup = corruptBackup;
        }
    }

    /** 文件存在但无法读取（权限/IO）。与“JSON 损坏”区分，避免把不可读文件静默当成空文档后覆盖。 */
    public static final class UnreadableException extends IOException {
        UnreadableException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    public synchronized LoadResult load(String jobId) throws IOException {
        requireJobId(jobId);
        Path file = fileFor(jobId);
        if (!Files.isRegularFile(file)) {
            return new LoadResult(ReviewStatusCalculator.normalizeDocument(jobId, emptyDocument(jobId), null), false, false);
        }
        try {
            String json = Files.readString(file, StandardCharsets.UTF_8);
            Map<String, Object> doc = Json.parseObject(json);
            return new LoadResult(ReviewStatusCalculator.normalizeDocument(jobId, doc, null), true, false);
        } catch (IOException e) {
            if (!(e instanceof MalformedInputException)) {
                throw new UnreadableException("审阅文件不可读：" + file, e);
            }
            // 字节不是合法 UTF-8：按“内容损坏”备份并降级，用户下次保存可重建。
            backupCorrupt(file);
            return new LoadResult(ReviewStatusCalculator.normalizeDocument(jobId, emptyDocument(jobId), null), false, true);
        } catch (RuntimeException e) {
            // 损坏文件不覆盖、不阻塞：改名备份，让用户下次保存时重建。
            backupCorrupt(file);
            return new LoadResult(ReviewStatusCalculator.normalizeDocument(jobId, emptyDocument(jobId), null), false, true);
        }
    }

    public synchronized Map<String, Object> save(String jobId, Map<String, Object> body) throws IOException {
        requireJobId(jobId);
        Map<String, Object> doc = ReviewStatusCalculator.normalizeDocument(jobId, body, null);
        // M-02：审阅人/更新时间以服务端为准，客户端不能通过 body 伪造审计口径。
        doc.put("user", currentUser());
        doc.put("updatedAt", Instant.now().toString());
        String json = Json.write(doc);
        if (json.getBytes(StandardCharsets.UTF_8).length > MAX_BODY_BYTES) {
            throw new IllegalArgumentException("审阅文档超过上限 " + MAX_BODY_BYTES + " 字节");
        }
        Files.createDirectories(dir);
        Path target = fileFor(jobId);
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        ensureIndex();
        long oldSize = fileSizes.getOrDefault(target, 0L);
        boolean targetExists = fileSizes.containsKey(target);
        long prospectiveTotal = indexedBytes - oldSize + bytes.length;
        int prospectiveFiles = fileSizes.size() + (targetExists ? 0 : 1);
        if (prospectiveFiles > MAX_REVIEW_FILES || prospectiveTotal > MAX_TOTAL_BYTES) {
            pruneOldReviews(target, bytes.length);
        }
        Path tmp = Files.createTempFile(dir, "review-" + jobId + "-", ".tmp");
        try {
            Files.writeString(tmp, json, StandardCharsets.UTF_8);
            try {
                Files.move(tmp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (java.nio.file.AtomicMoveNotSupportedException e) {
                Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(tmp);
        }
        // 移动成功后才更新索引；写入失败不会把未落盘的大小计入配额。
        fileSizes.put(target, (long) bytes.length);
        indexedBytes = Math.max(0L, indexedBytes - oldSize + bytes.length);
        return doc;
    }

    /** M-16：按「最旧优先」删到低水位；当前作业的目标文件不删。 */
    private void pruneOldReviews(Path keep, long incomingBytes) throws IOException {
        List<Path> others = new ArrayList<>();
        long total = incomingBytes;
        int files = 1;
        for (Map.Entry<Path, Long> entry : fileSizes.entrySet()) {
            if (entry.getKey().equals(keep)) continue;
            others.add(entry.getKey());
            total += entry.getValue();
            files++;
        }
        if (files <= PRUNE_LOW_FILES && total <= PRUNE_LOW_BYTES) return;
        others.sort(Comparator.comparingLong(ReviewStore::modifiedOrMax));
        for (Path p : others) {
            if (files <= PRUNE_LOW_FILES && total <= PRUNE_LOW_BYTES) break;
            long sz = fileSizes.getOrDefault(p, 0L);
            if (Files.deleteIfExists(p)) {
                fileSizes.remove(p);
                files--;
                total = Math.max(0L, total - sz);
                indexedBytes = Math.max(0L, indexedBytes - sz);
            } else if (!Files.exists(p)) {
                // 文件已被外部删除：清掉陈旧索引，避免配额永远降不下来。
                fileSizes.remove(p);
                files--;
                total = Math.max(0L, total - sz);
                indexedBytes = Math.max(0L, indexedBytes - sz);
            }
        }
    }

    /** 首次保存时建索引；目录不存在时由调用方先创建。 */
    private void ensureIndex() throws IOException {
        if (indexLoaded) return;
        fileSizes.clear();
        indexedBytes = 0L;
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir, "*.json")) {
            for (Path p : ds) {
                long sz = sizeOrZero(p);
                fileSizes.put(p, sz);
                indexedBytes += sz;
            }
        }
        indexLoaded = true;
    }

    /** 读不到大小的按 0 计（不影响淘汰决策的保守性）。 */
    private static long sizeOrZero(Path p) {
        try {
            return Files.size(p);
        } catch (IOException e) {
            return 0;
        }
    }

    /** 读不到 mtime 的排到最后，避免因 IO 异常被优先淘汰。 */
    private static long modifiedOrMax(Path p) {
        try {
            return Files.getLastModifiedTime(p).toMillis();
        } catch (IOException e) {
            return Long.MAX_VALUE;
        }
    }

    /** 空审阅文档骨架（首次读取/损坏降级共用）。 */
    private static Map<String, Object> emptyDocument(String jobId) {
        Map<String, Object> empty = new LinkedHashMap<>();
        empty.put(KEY_SCHEMA_VERSION, ReviewStatusCalculator.SCHEMA_VERSION);
        empty.put(KEY_JOB_ID, jobId);
        empty.put(KEY_FILES, new LinkedHashMap<>());
        return empty;
    }

    public synchronized boolean delete(String jobId) throws IOException {
        requireJobId(jobId);
        Path file = fileFor(jobId);
        boolean deleted = Files.deleteIfExists(file);
        if (deleted && indexLoaded) {
            Long sz = fileSizes.remove(file);
            if (sz != null) indexedBytes = Math.max(0L, indexedBytes - sz);
        }
        return deleted;
    }

    private void backupCorrupt(Path file) {
        try {
            Path bad = file.resolveSibling(file.getFileName() + ".bad-" + BAD_TS.format(Instant.now()));
            Files.move(file, bad, StandardCopyOption.REPLACE_EXISTING);
            if (indexLoaded) {
                Long sz = fileSizes.remove(file);
                if (sz != null) indexedBytes = Math.max(0L, indexedBytes - sz);
            }
        } catch (IOException ignored) {
            // 备份失败不影响读取降级；后续保存会覆盖。
        }
    }

    /** 本地单用户应用的审阅身份：优先显式配置，否则取操作系统账户名，避免客户端任意填写“审阅人”。 */
    private static String currentUser() {
        String u = System.getProperty("bempdiff.reviewUser", "").trim();
        if (u.isEmpty()) u = System.getenv().getOrDefault("BEMPDIFF_REVIEW_USER", "").trim();
        if (u.isEmpty()) u = System.getProperty("user.name", "").trim();
        if (u.isEmpty()) u = "local";
        u = u.replaceAll("[\\r\\n\\t]", " ");
        return u.length() > 120 ? u.substring(0, 120) : u;
    }

    private static void requireJobId(String jobId) {
        if (!isValidJobId(jobId)) {
            throw new IllegalArgumentException("非法 jobId（仅允许字母、数字、下划线与短横线）");
        }
    }
}
