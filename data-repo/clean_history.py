"""Xóa nội dung của ghi chú đã hết hạn trong Thùng rác khỏi lịch sử git của repo dữ liệu.

App chỉ thay ghi chú hết hạn bằng một dấu rỗng (`purged`, xem src/sync/trash.ts), nên commit cũ vẫn
còn nội dung. Ở đây các commit đó được viết lại. Mọi bản cũ của ghi chú khác phải còn nguyên: so lại
trước khi gửi, khác một chỗ là dừng. Không in tên file hay nội dung, vì là dữ liệu riêng.

Repo dữ liệu cần workflow `data-repo/clean-history.yml` ở nhánh mặc định `tu-dong`.
Dùng: python3 clean_history.py <địa chỉ repo>
"""

import json
import os
import re
import subprocess
import sys
import tempfile
from collections import defaultdict

BRANCH = "main"
SHA = re.compile(rb"\b[0-9a-f]{40}\b")


def git(repo, *args, stdin=None):
    return subprocess.run(["git", "-C", repo, *args], input=stdin, check=True, stdout=subprocess.PIPE).stdout


def tree(repo):
    out = git(repo, "ls-tree", "-r", "-z", BRANCH).decode()
    return {path: meta.split()[2] for meta, path in (e.split("\t", 1) for e in out.split("\0") if e)}


def history(repo):
    """Đường dẫn -> các nội dung đã từng có, cũ trước. None là lúc file bị xóa."""
    out = git(repo, "log", "--reverse", "-m", "--root", "--raw", "--no-renames", "--no-abbrev", "-z", "--format=", BRANCH)
    parts = out.decode().split("\0")
    versions = defaultdict(list)
    for meta, path in zip(parts[::2], parts[1::2]):
        sha = meta.split()[3]
        versions[path].append(None if set(sha) == {"0"} else sha)
    return versions


def read(repo, sha):
    return git(repo, "cat-file", "blob", sha)


def purged_ids(repo, files):
    ids = set()
    for path, sha in files.items():
        if not (path.startswith("notes/") and path.endswith(".json")):
            continue
        try:
            rows = json.loads(read(repo, sha))
            if all(r.get("purged") is True and r["deleted_at"] is not None for r in rows) and rows:
                ids.add(path[len("notes/"):-len(".json")])
        except (ValueError, KeyError, AttributeError, TypeError):
            raise ValueError("Có file ghi chú không đọc được, nên chưa dọn gì") from None
    return ids


def unwanted(repo, files, versions):
    """Các nội dung phải biến mất."""
    ids = purged_ids(repo, files)

    def belongs(path):
        return any(path == f"notes/{i}.json" or path.startswith(f"conflicts/notes/{i}-") for i in ids)

    gone, kept = set(), set()
    for path, shas in versions.items():
        if not path.startswith("attachments/"):
            (gone if belongs(path) else kept).update(s for s in shas if s)
    gone -= {files.get(f"notes/{i}.json") for i in ids} | kept

    # Ảnh và file: chỉ xóa thứ mà không bản nào, cũ hay mới, của ghi chú khác nhắc tới.
    def mentioned(shas):
        return {m.decode() for s in shas for m in SHA.findall(read(repo, s))}

    if gone:
        unused = mentioned(gone) - mentioned(kept)
        gone |= {s for s in unused if f"attachments/{s}" in versions}
    return gone


def without(shas, gone):
    """Dãy nội dung sau khi bỏ `gone`, gộp các bản liền nhau giống nhau."""
    out = []
    for s in shas:
        s = None if s in gone else s
        if s != (out[-1] if out else None):
            out.append(s)
    return out


def clean(url, before_push=lambda: None):
    """Trả về True nếu đã viết lại lịch sử. Có máy vừa ghi chen vào thì ném lỗi, không đổi gì."""
    with tempfile.TemporaryDirectory() as tmp:
        repo = os.path.join(tmp, "repo")
        subprocess.run(["git", "clone", "-q", "--bare", "--single-branch", "--branch", BRANCH, url, repo], check=True)
        old_head = git(repo, "rev-parse", BRANCH).decode().strip()
        files, versions = tree(repo), history(repo)
        gone = unwanted(repo, files, versions)
        if not gone:
            return False

        listing = os.path.join(tmp, "gone")
        with open(listing, "w") as f:
            f.write("\n".join(sorted(gone)) + "\n")
        subprocess.run(
            [sys.executable, "-m", "git_filter_repo", "--force", "--quiet", "--strip-blobs-with-ids", listing],
            cwd=repo, check=True,
        )

        new_versions = history(repo)
        expected = {p: v for p, s in versions.items() if (v := without(s, gone))}
        if tree(repo) != {p: s for p, s in files.items() if s not in gone} or dict(new_versions) != expected:
            raise RuntimeError("Lịch sử mới không khớp, nên không gửi")

        before_push()
        git(repo, "push", "--quiet", f"--force-with-lease={BRANCH}:{old_head}", url, f"{BRANCH}:{BRANCH}")
        return True


if __name__ == "__main__":
    print("Đã xóa nội dung hết hạn khỏi lịch sử." if clean(sys.argv[1]) else "Không có gì để xóa.")
