"""Windows launcher for the installed DeepSeek Harness 0.2.1-rc.5."""
import base64
from contextlib import closing, contextmanager
import ctypes
from ctypes import wintypes
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
from uuid import uuid4


EXE_SHA = "7ae939b5a82b220fbd8ad04dfbafaaedb5a49ab43dc884a5db6381f678dd0cc4"
ASAR_SHA = "e1b6f25fa937da98086c3e77af77aa14791105963c4d337a1c42179d232c6915"
POWERSHELL = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
STATE = Path(os.environ["LOCALAPPDATA"]) / "InoPro-Desktop-Maintenance"
TARGET = """host_key = '127.0.0.1' AND path = '/' AND top_frame_site_key = ''
            AND is_secure = 0 AND source_port BETWEEN 1 AND 65535
            AND name = generated_cookie_name(source_port)"""


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def file_hash(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


@contextmanager
def single_launcher():
    # Windows closes this handle even if the launcher terminates unexpectedly.
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    create = kernel.CreateMutexW
    create.argtypes = [wintypes.LPVOID, wintypes.BOOL, wintypes.LPCWSTR]
    create.restype = wintypes.HANDLE
    close = kernel.CloseHandle
    close.argtypes = [wintypes.HANDLE]
    close.restype = wintypes.BOOL
    user_key = hashlib.sha256(str(STATE).casefold().encode()).hexdigest()
    ctypes.set_last_error(0)
    handle = create(None, False, "Global\\InoPro-DshWelcome-" + user_key)
    error = ctypes.get_last_error()
    if not handle:
        raise ctypes.WinError(error)
    try:
        yield error != 183  # ERROR_ALREADY_EXISTS
    finally:
        close(handle)


def desktop_running():
    # A detached host can survive its window. Never print command lines.
    query = r"""
    $ErrorActionPreference='Stop'
    $rows=@(Get-CimInstance Win32_Process -Filter "Name='DeepSeek Harness.exe' OR Name='DSH Desktop.exe' OR Name='node.exe'")
    foreach ($row in $rows) {
        if ($row.Name -ne 'node.exe') { 'busy'; exit 0 }
        if (-not $row.CommandLine) { throw 'Cannot identify a node process' }
        if ($row.CommandLine -match '[/\\]dsh-desktop-host[/\\]lib[/\\]index\.js') { 'busy'; exit 0 }
    }
    'idle'
    """
    status = subprocess.check_output(
        [str(POWERSHELL), "-NoProfile", "-NonInteractive", "-Command", query],
        text=True, creationflags=subprocess.CREATE_NO_WINDOW,
    ).strip()
    require(status in ("idle", "busy"), "无法确认桌面宿主状态")
    return status == "busy"


def require_idle():
    require(not desktop_running(), "维护期间出现桌面或宿主进程，已停止")


def installed_paths():
    install = Path(os.environ["LOCALAPPDATA"]).resolve(strict=True) / "Programs/DeepSeek Harness"
    exe = install / "DeepSeek Harness.exe"
    asar = install / "resources/app.asar"
    db = Path(os.environ["APPDATA"]).resolve(strict=True) / "@deepseek-ai/dsh-desktop/Network/Cookies"
    for path in (exe, asar, db):
        require(path.resolve(strict=True) == path and path.stat().st_nlink == 1,
                "安装文件或默认会话库路径发生重定向")
    require(file_hash(exe) == EXE_SHA and file_hash(asar) == ASAR_SHA,
            "安装文件与已验 0.2.1-rc.5 不一致，已停止")
    return exe, db


def snapshot_files(db):
    files = [db]
    for suffix in ("-wal", "-shm", "-journal"):
        path = db.with_name(db.name + suffix)
        if os.path.lexists(path):
            require(suffix == "-journal" and path.resolve(strict=True) == path
                    and path.stat().st_nlink == 1 and path.stat().st_size == 0,
                    "数据库存在活动或不支持的附属文件")
            files.append(path)
    return {p: file_hash(p) for p in files}


def backup_verified(files, directory):
    directory.mkdir(parents=True, exist_ok=False)
    command = r"""
    $ErrorActionPreference='Stop'
    Add-Type -AssemblyName System.Security
    $scope=[System.Security.Cryptography.DataProtectionScope]::CurrentUser
    # Permit the existing SQLite writer handle; its exclusive transaction owns consistency.
    $file=[IO.File]::Open($env:INOPRO_DSH_BACKUP_SOURCE,'Open','Read',([IO.FileShare]'ReadWrite, Delete'))
    try { $reader=[IO.BinaryReader]::new($file); $bytes=$reader.ReadBytes([int]$file.Length) }
    finally { $file.Dispose() }
    $encrypted=[Security.Cryptography.ProtectedData]::Protect($bytes,$null,$scope)
    [IO.File]::WriteAllBytes($env:INOPRO_DSH_BACKUP_DEST,$encrypted)
    $check=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($env:INOPRO_DSH_BACKUP_DEST),$null,$scope)
    $sha=[Security.Cryptography.SHA256]::Create()
    try { [BitConverter]::ToString($sha.ComputeHash($check)).Replace('-','').ToLowerInvariant() }
    finally { $sha.Dispose(); [Array]::Clear($bytes,0,$bytes.Length); [Array]::Clear($check,0,$check.Length) }
    """
    for source, digest in files.items():
        result = subprocess.check_output(
            [str(POWERSHELL), "-NoProfile", "-NonInteractive", "-Command", command],
            env={**os.environ, "INOPRO_DSH_BACKUP_SOURCE": str(source),
                 "INOPRO_DSH_BACKUP_DEST": str(directory / (source.name + ".dpapi"))},
            text=True, creationflags=subprocess.CREATE_NO_WINDOW,
        )
        require(result.strip() == digest, "加密备份读回指纹不符")
    (directory / "manifest.json").write_text(json.dumps({p.name: h for p, h in files.items()}), encoding="utf-8")


def cookie_name(port):
    digest = hashlib.sha256(f"127.0.0.1:{port}".encode("ascii")).digest()
    return "dsh-auth-" + base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def retained_data(conn):
    digest = hashlib.sha256()
    for query in ("SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name",
                  "SELECT * FROM meta ORDER BY key",
                  f"SELECT rowid,* FROM cookies WHERE ({TARGET}) IS NOT TRUE ORDER BY rowid"):
        for row in conn.execute(query):
            # SQLite scalar repr preserves types and escapes embedded newlines.
            digest.update(repr(row).encode("utf-8") + b"\n")
        digest.update(b"\x00")
    return digest.digest()


def clean(db, backup_dir):
    first = snapshot_files(db)
    with closing(sqlite3.connect(db.as_uri() + "?mode=rw", uri=True, timeout=0,
                                 isolation_level=None)) as conn:
        conn.create_function("generated_cookie_name", 1, cookie_name, deterministic=True)
        require(conn.execute("PRAGMA journal_mode").fetchone() == ("delete",),
                "不支持当前日志模式")
        conn.execute("BEGIN EXCLUSIVE")
        # Without COMMIT, closing this connection rolls back the transaction.
        require(snapshot_files(db) == first, "锁定期间数据库或附属文件改变")
        require(conn.execute("PRAGMA integrity_check").fetchall() == [("ok",)], "数据库完整性检查失败")
        require(conn.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").fetchall()
                == [("cookies",), ("meta",)], "默认会话库的表结构未获核对")
        require(conn.execute("SELECT count(*) FROM sqlite_master WHERE type='trigger'").fetchone() == (0,),
                "不支持带触发器的会话库")
        count, = conn.execute(f"SELECT count(*) FROM cookies WHERE {TARGET}").fetchone()
        if count:
            retained = retained_data(conn)
            require_idle()
            backup_verified(first, backup_dir)
            require_idle()
            removed = conn.execute(f"DELETE FROM cookies WHERE {TARGET}").rowcount
            require(removed == count and conn.execute(f"SELECT count(*) FROM cookies WHERE {TARGET}").fetchone() == (0,),
                    "清理计数不符")
            require(retained_data(conn) == retained, "非目标记录、元数据或库结构改变")
            require(conn.execute("PRAGMA integrity_check").fetchall() == [("ok",)], "清理后完整性检查失败")
            require_idle()
        conn.execute("COMMIT")
    return {"removed": count, "beforeSha256": first[db], "afterSha256": file_hash(db),
            "backupId": backup_dir.name if count else None}


def record(stream, result):
    stream.write(json.dumps({"utc": datetime.now(timezone.utc).isoformat(), **result}, ensure_ascii=False) + "\n")
    stream.flush()


def start(stream):
    with single_launcher() as acquired:
        if not acquired or desktop_running():
            return {"status": "already-running"}
        exe, db = installed_paths()
        details = clean(db, STATE / "private-backups" / uuid4().hex)
        record(stream, {"status": "checked", **details})
        require_idle()
        proc = subprocess.Popen([str(exe)], cwd=exe.parent)
        return {"status": "launched", "pid": proc.pid}


def main():
    STATE.mkdir(parents=True, exist_ok=True)
    log = STATE / "launch.jsonl"
    # Open the audit sink before maintenance can change the database.
    with log.open("a", encoding="utf-8") as stream:
        try:
            result = start(stream)
        except (RuntimeError, OSError, sqlite3.Error, subprocess.SubprocessError) as err:
            # Exceptions from subprocesses may contain their entire command.
            result = {"status": "stopped", "error": type(err).__name__,
                      "detail": str(err) if isinstance(err, (RuntimeError, sqlite3.Error)) else
                      getattr(err, "winerror", None) or getattr(err, "returncode", None) or getattr(err, "errno", None)}
        record(stream, result)
    if result["status"] != "launched":
        print("已有桌面或维护入口运行。" if result["status"] == "already-running" else
              f"自动维护停止。详情：{result.get('detail')}。日志：{log}")
        if sys.stdin.isatty():
            input("按回车关闭此窗口。")
    return int(result["status"] == "stopped")


if __name__ == "__main__":
    sys.exit(main())
