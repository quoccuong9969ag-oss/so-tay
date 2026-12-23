import json
import os
import subprocess
import sys
import tempfile
import unittest

import clean_history

SCRIPT = clean_history.__file__


def row(id, body, **over):
    return {"id": id, "body": body, "deleted_at": None, **over}


class CleanHistoryTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.remote = os.path.join(tmp.name, "remote.git")
        self.app = os.path.join(tmp.name, "app")
        subprocess.run(["git", "init", "-q", "--bare", "-b", "main", self.remote], check=True)
        subprocess.run(["git", "clone", "-q", self.remote, self.app], check=True, capture_output=True)
        self.git("config", "user.name", "t")
        self.git("config", "user.email", "t@example.com")
        self.git("checkout", "-q", "-b", "main")
        self.commit({"README.md": "# data\n"})

    def git(self, *args, cwd=None):
        out = subprocess.run(["git", *args], cwd=cwd or self.app, check=True, capture_output=True)
        return out.stdout.decode().strip()

    def commit(self, files):
        """Ghi như app: nội dung là chữ, một dòng ghi chú, hoặc None để xóa file."""
        for path, content in files.items():
            full = os.path.join(self.app, path)
            if content is None:
                os.remove(full)
                continue
            os.makedirs(os.path.dirname(full), exist_ok=True)
            with open(full, "w", encoding="utf-8") as f:
                f.write(content if isinstance(content, str) else json.dumps([content], ensure_ascii=False))
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "sync")
        self.git("push", "-q", "origin", "main")
        return self.git("rev-parse", "HEAD")

    def attach(self, content):
        """SHA mà git đặt cho nội dung, cũng là tên file đính kèm."""
        out = subprocess.run(["git", "hash-object", "--stdin"], input=content.encode(), capture_output=True, check=True)
        return out.stdout.decode().strip()

    def clean(self):
        return clean_history.clean(self.remote)

    def head(self):
        return self.git("rev-parse", "main", cwd=self.remote)

    def everything(self):
        """Mọi nội dung còn nằm trong lịch sử của main."""
        shas = [line.split()[0] for line in self.git("rev-list", "--objects", "main", cwd=self.remote).splitlines()]
        return "\n".join(self.git("cat-file", "-p", s, cwd=self.remote) for s in shas)

    def versions(self, path):
        commits = self.git("log", "--format=%H", "main", "--", path, cwd=self.remote).split()
        return [self.git("show", f"{c}:{path}", cwd=self.remote) for c in commits]

    def test_removes_expired_note_and_keeps_every_version_of_others(self):
        self.commit({"notes/a.json": row("a", "bí mật 1"), "notes/b.json": row("b", "còn dùng 1")})
        self.commit({"notes/a.json": row("a", "bí mật 2")})
        self.commit({"notes/b.json": row("b", "còn dùng 2"), "conflicts/notes/a-5.json": row("a", "bí mật 3")})
        self.commit({"conflicts/notes/a-5.json": None})
        self.commit({"notes/a.json": row("a", "", deleted_at=5, purged=True)})
        before = self.versions("notes/b.json")
        tree = self.git("rev-parse", "main^{tree}", cwd=self.remote)

        self.assertTrue(self.clean())

        self.assertNotIn("bí mật", self.everything())
        self.assertEqual(self.versions("notes/b.json"), before)
        self.assertEqual(len(before), 2)
        self.assertEqual(self.git("rev-parse", "main^{tree}", cwd=self.remote), tree)

    def test_running_again_changes_nothing(self):
        self.commit({"notes/a.json": row("a", "bí mật")})
        self.commit({"notes/a.json": row("a", "", deleted_at=5, purged=True)})
        self.assertTrue(self.clean())
        head = self.head()
        self.assertFalse(self.clean())
        self.assertEqual(self.head(), head)

    def test_note_still_in_trash_is_untouched(self):
        self.commit({"notes/a.json": row("a", "chưa đủ hạn")})
        self.commit({"notes/a.json": row("a", "chưa đủ hạn", deleted_at=5)})
        head = self.head()
        self.assertFalse(self.clean())
        self.assertEqual(self.head(), head)

    def test_restored_note_is_untouched(self):
        self.commit({"notes/a.json": row("a", "lấy lại")})
        self.commit({"notes/a.json": row("a", "", deleted_at=5, purged=True)})
        self.commit({"notes/a.json": row("a", "lấy lại", purged=True)})
        self.assertFalse(self.clean())
        self.assertIn("lấy lại", self.everything())

    def test_attachments(self):
        own, detached, shared, old_of_b = (self.attach(x) for x in ("ảnh riêng", "ảnh đã gỡ", "ảnh chung", "ảnh cũ của b"))
        use = lambda *shas: [{"sha": s} for s in shas]
        self.commit({
            "notes/a.json": row("a", "x", attachments=use(own, detached, shared, old_of_b)),
            "notes/b.json": row("b", "y", attachments=use(shared, old_of_b)),
            f"attachments/{own}": "ảnh riêng", f"attachments/{detached}": "ảnh đã gỡ",
            f"attachments/{shared}": "ảnh chung", f"attachments/{old_of_b}": "ảnh cũ của b",
        })
        self.commit({"notes/a.json": row("a", "x"), "notes/b.json": row("b", "y", attachments=use(shared))})
        self.commit({"notes/a.json": row("a", "", deleted_at=5, purged=True), f"attachments/{own}": None})
        self.assertTrue(self.clean())
        left = self.everything()
        self.assertNotIn("ảnh riêng", left)
        self.assertNotIn("ảnh đã gỡ", left)
        self.assertIn("ảnh chung", left)
        self.assertIn("ảnh cũ của b", left)

    def test_device_writing_at_the_same_time_wins(self):
        self.commit({"notes/a.json": row("a", "bí mật")})
        self.commit({"notes/a.json": row("a", "", deleted_at=5, purged=True)})
        late = []

        def write_first():
            late.append(self.commit({"notes/c.json": row("c", "vừa ghi")}))

        with self.assertRaises(subprocess.CalledProcessError):
            clean_history.clean(self.remote, before_push=write_first)
        self.assertEqual(self.head(), late[0])
        self.assertTrue(self.clean())
        self.assertIn("vừa ghi", self.everything())
        self.assertNotIn("bí mật", self.everything())

    def test_unreadable_note_stops_without_changes(self):
        self.commit({"notes/a.json": row("a", "bí mật")})
        self.commit({"notes/a.json": row("a", "", deleted_at=5, purged=True), "notes/b.json": "hỏng"})
        head = self.head()
        with self.assertRaises(ValueError):
            self.clean()
        self.assertEqual(self.head(), head)

    def test_output_does_not_leak_content(self):
        self.commit({"notes/a.json": row("a", "bí mật")})
        self.commit({"notes/a.json": row("a", "", deleted_at=5, purged=True)})
        out = subprocess.run([sys.executable, SCRIPT, self.remote], capture_output=True, text=True, check=True)
        self.assertNotIn("bí mật", out.stdout + out.stderr)
        self.assertNotIn("notes/a.json", out.stdout + out.stderr)


if __name__ == "__main__":
    unittest.main()
