<?php
declare(strict_types=1);

namespace Everlog\Services;

use Everlog\Core\Clock;
use Everlog\Core\Database;
use Everlog\Core\Response;
use Everlog\Core\Validator;
use PDO;

class ThoughtService
{
    private PDO $db;

    public function __construct()
    {
        $this->db = Database::getConnection();
    }

    public function listThoughts(int $userId, ?string $q = null, ?string $tag = null, bool $pinnedOnly = false): array
    {
        $sql = 'SELECT DISTINCT t.* FROM thoughts t';
        $params = [':uid' => $userId];

        if ($tag !== null && $tag !== '') {
            $sql .= ' INNER JOIN thought_tags tt ON tt.thought_id = t.id
                      INNER JOIN tags tg ON tg.id = tt.tag_id AND tg.user_id = :uid2 AND tg.name = :tag';
            $params[':uid2'] = $userId;
            $params[':tag'] = strtolower(trim($tag));
        }

        $sql .= ' WHERE t.user_id = :uid AND t.deleted_at IS NULL';

        if ($pinnedOnly) {
            $sql .= ' AND t.is_pinned = 1';
        }
        if ($q !== null && trim($q) !== '') {
            $sql .= ' AND (t.title LIKE :q1 OR t.content LIKE :q2 OR t.category LIKE :q3)';
            $like = '%' . trim($q) . '%';
            $params[':q1'] = $like;
            $params[':q2'] = $like;
            $params[':q3'] = $like;
        }

        $sql .= ' ORDER BY t.is_pinned DESC, t.captured_at DESC, t.id DESC';
        $stmt = $this->db->prepare($sql);
        $stmt->execute($params);
        $thoughts = $stmt->fetchAll();

        // Attach tags
        if (!empty($thoughts)) {
            $ids = array_column($thoughts, 'id');
            $placeholders = implode(',', array_fill(0, count($ids), '?'));
            $tStmt = $this->db->prepare(
                "SELECT tt.thought_id, tg.name FROM thought_tags tt
                 INNER JOIN tags tg ON tg.id = tt.tag_id
                 WHERE tt.thought_id IN ($placeholders) AND tg.user_id = ?"
            );
            $tStmt->execute(array_merge($ids, [$userId]));
            $tagMap = [];
            foreach ($tStmt->fetchAll() as $row) {
                $tagMap[(int)$row['thought_id']][] = $row['name'];
            }
            foreach ($thoughts as &$t) {
                $t['tags'] = $tagMap[(int)$t['id']] ?? [];
            }
        }

        return $thoughts;
    }

    /** Thoughts still waiting to be filed (newest first). */
    public function listInbox(int $userId): array
    {
        $stmt = $this->db->prepare(
            'SELECT id FROM thoughts WHERE user_id = :uid AND deleted_at IS NULL AND processed_at IS NULL
             ORDER BY captured_at DESC, id DESC'
        );
        $stmt->execute([':uid' => $userId]);
        return array_map(fn($r) => $this->getOwnedThought($userId, (int)$r['id']), $stmt->fetchAll());
    }

    public function inboxCount(int $userId): int
    {
        $stmt = $this->db->prepare(
            'SELECT COUNT(*) FROM thoughts WHERE user_id = :uid AND deleted_at IS NULL AND processed_at IS NULL'
        );
        $stmt->execute([':uid' => $userId]);
        return (int)$stmt->fetchColumn();
    }

    /** Mark a thought as filed (or put it back in the Inbox). */
    public function setProcessed(int $userId, int $thoughtId, bool $processed): array
    {
        $this->getOwnedThought($userId, $thoughtId);
        $upd = $this->db->prepare('UPDATE thoughts SET processed_at = :p WHERE id = :id AND user_id = :uid');
        $upd->execute([':p' => $processed ? Clock::utcNow() : null, ':id' => $thoughtId, ':uid' => $userId]);
        return $this->getOwnedThought($userId, $thoughtId);
    }

    public function listTags(int $userId): array
    {
        $stmt = $this->db->prepare('SELECT id, name FROM tags WHERE user_id = :uid ORDER BY name ASC');
        $stmt->execute([':uid' => $userId]);
        return $stmt->fetchAll();
    }

    public function createThought(int $userId, array $input): array
    {
        $content = Validator::str($input['content'] ?? '', 10000);
        if ($content === '') {
            Response::error('Thought content is required.', 422);
        }

        $title = Validator::nullableStr($input['title'] ?? null, 255);
        $category = Validator::nullableStr($input['category'] ?? null, 100);
        $isPinned = !empty($input['is_pinned']) ? 1 : 0;
        $tags = is_array($input['tags'] ?? null) ? $input['tags'] : [];

        $this->db->beginTransaction();
        try {
            $stmt = $this->db->prepare(
                'INSERT INTO thoughts (user_id, title, content, category, is_pinned, captured_at)
                 VALUES (:uid, :title, :content, :cat, :pin, NOW())'
            );
            $stmt->execute([
                ':uid'     => $userId,
                ':title'   => $title,
                ':content' => $content,
                ':cat'     => $category,
                ':pin'     => $isPinned,
            ]);
            $thoughtId = (int)$this->db->lastInsertId();
            $this->syncTags($userId, $thoughtId, $tags);
            $this->db->commit();

            return $this->getOwnedThought($userId, $thoughtId);
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    public function updateThought(int $userId, int $thoughtId, array $input): array
    {
        $t = $this->getOwnedThought($userId, $thoughtId);
        $content = array_key_exists('content', $input) ? Validator::str($input['content'], 10000) : $t['content'];
        if ($content === '') {
            Response::error('Thought content cannot be empty.', 422);
        }
        $title = array_key_exists('title', $input) ? Validator::nullableStr($input['title'], 255) : $t['title'];
        $category = array_key_exists('category', $input) ? Validator::nullableStr($input['category'], 100) : $t['category'];

        $this->db->beginTransaction();
        try {
            $upd = $this->db->prepare(
                'UPDATE thoughts SET title = :title, content = :content, category = :cat WHERE id = :id AND user_id = :uid'
            );
            $upd->execute([':title' => $title, ':content' => $content, ':cat' => $category, ':id' => $thoughtId, ':uid' => $userId]);

            if (is_array($input['tags'] ?? null)) {
                $del = $this->db->prepare('DELETE FROM thought_tags WHERE thought_id = :tid');
                $del->execute([':tid' => $thoughtId]);
                $this->syncTags($userId, $thoughtId, $input['tags']);
            }
            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
        return $this->getOwnedThought($userId, $thoughtId);
    }

    public function togglePin(int $userId, int $thoughtId): array
    {
        $t = $this->getOwnedThought($userId, $thoughtId);
        $next = $t['is_pinned'] ? 0 : 1;
        $upd = $this->db->prepare('UPDATE thoughts SET is_pinned = :p WHERE id = :id AND user_id = :uid');
        $upd->execute([':p' => $next, ':id' => $thoughtId, ':uid' => $userId]);
        return $this->getOwnedThought($userId, $thoughtId);
    }

    public function deleteThought(int $userId, int $thoughtId): void
    {
        // Soft delete: the thought moves to the Trash and can be restored.
        $stmt = $this->db->prepare('UPDATE thoughts SET deleted_at = :now WHERE id = :id AND user_id = :uid AND deleted_at IS NULL');
        $stmt->execute([':now' => Clock::utcNow(), ':id' => $thoughtId, ':uid' => $userId]);
        if ($stmt->rowCount() === 0) {
            Response::error('Thought not found.', 404);
        }
    }

    private function syncTags(int $userId, int $thoughtId, array $tags): void
    {
        foreach ($tags as $rawTag) {
            $name = strtolower(Validator::str($rawTag, 64));
            if ($name === '') continue;

            $insTag = $this->db->prepare('INSERT IGNORE INTO tags (user_id, name) VALUES (:uid, :name)');
            $insTag->execute([':uid' => $userId, ':name' => $name]);

            $getTag = $this->db->prepare('SELECT id FROM tags WHERE user_id = :uid AND name = :name LIMIT 1');
            $getTag->execute([':uid' => $userId, ':name' => $name]);
            $tagRow = $getTag->fetch();
            if ($tagRow) {
                $link = $this->db->prepare('INSERT IGNORE INTO thought_tags (thought_id, tag_id) VALUES (:tid, :tgid)');
                $link->execute([':tid' => $thoughtId, ':tgid' => (int)$tagRow['id']]);
            }
        }
    }

    private function getOwnedThought(int $userId, int $thoughtId): array
    {
        $stmt = $this->db->prepare('SELECT * FROM thoughts WHERE id = :id AND user_id = :uid AND deleted_at IS NULL LIMIT 1');
        $stmt->execute([':id' => $thoughtId, ':uid' => $userId]);
        $row = $stmt->fetch();
        if (!$row) {
            Response::error('Thought not found.', 404);
        }
        $tStmt = $this->db->prepare(
            'SELECT tg.name FROM thought_tags tt INNER JOIN tags tg ON tg.id = tt.tag_id
             WHERE tt.thought_id = :tid AND tg.user_id = :uid'
        );
        $tStmt->execute([':tid' => $thoughtId, ':uid' => $userId]);
        $row['tags'] = array_column($tStmt->fetchAll(), 'name');
        return $row;
    }
}
