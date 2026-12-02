"""Windows-only manual control: EOF and external SIGTERM on fresh Node children."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import time


CHILD = """
const fs = require('node:fs');
const mark = value => fs.appendFileSync('events.txt', value + '\\n');
process.stdin.on('end', () => mark('stdin-end'));
process.on('SIGTERM', () => mark('SIGTERM'));
process.on('exit', () => mark('exit'));
process.stdin.resume();
mark('ready');
"""


def observe(action):
    with tempfile.TemporaryDirectory(prefix="inopro-stdio-probe-") as temp:
        events = Path(temp, "events.txt")
        proc = subprocess.Popen(["node", "-e", CHILD], cwd=temp, stdin=subprocess.PIPE)
        try:
            deadline = time.monotonic() + 10
            while not events.exists() or events.read_bytes() != b"ready\n":
                if proc.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError("New child did not report ready")
                time.sleep(0.01)
            if action == "EOF":
                proc.stdin.close()
            else:
                # Popen holds this child's native process handle for the entire test.
                subprocess.run(["node", "-e", "process.kill(Number(process.argv[1]), 'SIGTERM')",
                                str(proc.pid)], cwd=temp, check=True, timeout=10)
            code = proc.wait(timeout=10)
            return {"osExitCode": code, "events": events.read_text().splitlines()}
        finally:
            if not proc.stdin.closed:
                proc.stdin.close()
            proc.wait(timeout=10)


if __name__ == "__main__":
    if os.name != "nt":
        raise SystemExit("This probe measures Windows process exit codes")
    results = {case: observe(case) for case in ("EOF", "external-SIGTERM")}
    print(json.dumps(results))
    if results != {"EOF": {"osExitCode": 0, "events": ["ready", "stdin-end", "exit"]},
                   "external-SIGTERM": {"osExitCode": 1, "events": ["ready"]}}:
        raise SystemExit("Observed behavior differs from the recorded Windows comparison")
