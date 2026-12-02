import io
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import start


class MaintenanceTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve(strict=True)
        self.db = self.root / "Cookies"
        self.backup = self.root / "backup"
        conn = sqlite3.connect(self.db)
        try:
            conn.executescript("""
                CREATE TABLE cookies(host_key TEXT, path TEXT, top_frame_site_key TEXT,
                                     is_secure INTEGER, source_port INTEGER, name TEXT, payload BLOB);
                CREATE TABLE meta(key TEXT, value TEXT);
                INSERT INTO meta VALUES ('version','test');
            """)
            exact = ("127.0.0.1", "/", "", 0, 35000, start.cookie_name(35000), b"synthetic")
            self.others = [(*exact[:5], "dsh-auth-unrelated", b""),
                           (*exact[:4], 35001, *exact[5:]),
                           ("example.invalid", *exact[1:]), (exact[0], "/else", *exact[2:]),
                           (*exact[:2], "partition", *exact[3:]), (*exact[:3], 1, *exact[4:])]
            conn.executemany("INSERT INTO cookies VALUES(?,?,?,?,?,?,?)", self.others + [exact])
            conn.commit()
        finally:
            conn.close()
        self.before = start.file_hash(self.db)

    def test_precise_delete_and_recoverable_encrypted_backup(self):
        journal = self.root / "Cookies-journal"
        journal.touch()
        with patch.object(start, "require_idle"):
            result = start.clean(self.db, self.backup)
        self.assertEqual(result["removed"], 1)
        self.assertEqual(result["beforeSha256"], self.before)
        self.assertNotEqual(result["afterSha256"], self.before)
        manifest = json.loads((self.backup / "manifest.json").read_text())
        self.assertEqual(manifest, {"Cookies": self.before, "Cookies-journal": start.hashlib.sha256(b"").hexdigest()})
        self.assertNotEqual((self.backup / "Cookies.dpapi").read_bytes()[:16], b"SQLite format 3\0")
        conn = sqlite3.connect(self.db)
        try:
            self.assertEqual(conn.execute("SELECT * FROM cookies ORDER BY rowid").fetchall(), self.others)
            self.assertEqual(conn.execute("SELECT * FROM meta").fetchall(), [("version", "test")])
        finally:
            conn.close()

    def test_no_matches_opens_once_without_backup_or_db_change(self):
        conn = sqlite3.connect(self.db)
        conn.execute("DELETE FROM cookies WHERE rowid=7")
        conn.commit()
        conn.close()
        before = start.file_hash(self.db)
        exe = self.root / "fake.exe"
        with patch.object(start, "STATE", self.root), patch.object(start, "desktop_running", return_value=False), \
                patch.object(start, "installed_paths", return_value=(exe, self.db)), \
                patch.object(start.subprocess, "Popen") as launch:
            log = io.StringIO()
            self.assertEqual(start.start(log)["status"], "launched")
            launch.assert_called_once_with([str(exe)], cwd=self.root)
        self.assertEqual(json.loads(log.getvalue())["removed"], 0)
        self.assertEqual(start.file_hash(self.db), before)
        self.assertFalse((self.root / "private-backups").exists())

    def test_window_or_host_running_stops_before_inspecting_profile(self):
        with patch.object(start,"desktop_running",return_value=True), patch.object(start,"installed_paths") as paths, \
                patch.object(start.subprocess,"Popen") as launch:
            self.assertEqual(start.start(io.StringIO())["status"], "already-running")
            paths.assert_not_called()
            launch.assert_not_called()
        self.assertEqual(start.file_hash(self.db), self.before)

    def test_database_busy_no_launch_or_backup(self):
        holder = sqlite3.connect(self.db)
        try:
            holder.execute("BEGIN IMMEDIATE")
            with patch.object(start, "desktop_running", return_value=False), \
                    patch.object(start, "installed_paths", return_value=(self.root/"fake.exe", self.db)), \
                    patch.object(start, "backup_verified") as backup, patch.object(start.subprocess, "Popen") as launch:
                with self.assertRaisesRegex(sqlite3.OperationalError, "locked"):
                    start.start(io.StringIO())
                backup.assert_not_called()
                launch.assert_not_called()
        finally:
            holder.close()
        self.assertEqual(start.file_hash(self.db), self.before)

    def test_backup_failure_stops_before_delete_and_launch(self):
        with patch.object(start, "desktop_running", return_value=False), \
                patch.object(start, "installed_paths", return_value=(self.root/"fake.exe", self.db)), \
                patch.object(start, "backup_verified", side_effect=RuntimeError("backup failed")), \
                patch.object(start.subprocess, "Popen") as launch:
            with self.assertRaisesRegex(RuntimeError, "backup failed"):
                start.start(io.StringIO())
            launch.assert_not_called()
        self.assertEqual(self.before, start.file_hash(self.db))

    def test_process_appears_after_delete_transaction_rolls_back(self):
        with patch.object(start, "require_idle", side_effect=[None, None, RuntimeError("busy")]), \
                patch.object(start, "backup_verified"):
            with self.assertRaisesRegex(RuntimeError, "busy"):
                start.clean(self.db, self.backup)
        self.assertEqual(self.before, start.file_hash(self.db))

    def test_active_sidecar_stops_without_opening_db(self):
        (self.root/"Cookies-wal").write_bytes(b"test")
        with patch.object(start.sqlite3, "connect") as connect:
            with self.assertRaisesRegex(RuntimeError, "附属文件"):
                start.clean(self.db, self.backup)
            connect.assert_not_called()

    def test_second_process_cannot_start_during_maintenance(self):
        with start.single_launcher() as first:
            self.assertTrue(first)
            result = subprocess.run(
                [sys.executable, "-B", "-c", "import start; print(start.start(None)['status'])"],
                cwd=Path(__file__).parent, check=True, capture_output=True, text=True,
            )
            self.assertEqual(result.stdout.strip(), "already-running")
        with start.single_launcher() as next_launch:
            self.assertTrue(next_launch)


if __name__ == "__main__":
    unittest.main()
