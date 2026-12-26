#!/usr/bin/env python3
"""
Lightweight interactive PTY bridge for Outpost Hub secret workstation shell.
Protocol:
  - stdin: JSON lines:
      {"type":"input","data":"<base64 bytes>"}
      {"type":"resize","cols":80,"rows":24}
  - stdout: raw PTY output bytes
"""
import base64
import errno
import fcntl
import json
import os
import pty
import select
import signal
import struct
import sys
import termios

SENSITIVE_ENV_KEYS = {
    "SESSION_SECRET",
    "CONTROL_ACCESS_TOKEN",
    "ADMIN_KEY",
    "CANYON_SECRET_PIN_HASH",
    "CANYON_SHELL_PIN_HASH",
    "SYNC_PUSH_KEY",
}


def set_winsize(fd: int, cols: int, rows: int) -> None:
    cols = max(10, min(500, int(cols)))
    rows = max(4, min(200, int(rows)))
    winsize = struct.pack("HHHH", rows, cols, 0, 0)
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)
    except OSError:
        pass


def main() -> int:
    init_cols = int(sys.argv[1]) if len(sys.argv) > 1 else 80
    init_rows = int(sys.argv[2]) if len(sys.argv) > 2 else 24
    shell_bin = sys.argv[3] if len(sys.argv) > 3 else "/bin/bash"
    home_dir = os.path.expanduser("~")

    pid, master_fd = pty.fork()
    if pid == 0:
        try:
            os.chdir(home_dir)
        except OSError:
            pass
        for key in SENSITIVE_ENV_KEYS:
            os.environ.pop(key, None)
        os.environ["TERM"] = "xterm-256color"
        os.environ["COLORTERM"] = "truecolor"
        os.environ.setdefault("LANG", "en_US.UTF-8")
        os.environ["HOME"] = home_dir
        os.execv(shell_bin, [shell_bin, "-l"])
        os._exit(127)

    set_winsize(master_fd, init_cols, init_rows)

    stdin_fd = sys.stdin.fileno()
    stdout_fd = sys.stdout.fileno()

    for fd in (master_fd, stdin_fd):
        flags = fcntl.fcntl(fd, fcntl.F_GETFL)
        fcntl.fcntl(fd, fcntl.F_SETFL, flags | os.O_NONBLOCK)

    stopping = False

    def cleanup_child() -> None:
        try:
            os.killpg(pid, signal.SIGHUP)
        except OSError:
            pass
        try:
            os.killpg(pid, signal.SIGTERM)
        except OSError:
            pass

    def on_signal(_signum, _frame):
        nonlocal stopping
        stopping = True
        cleanup_child()

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)

    stdin_buf = b""
    stdin_open = True

    def write_all(fd: int, data: bytes) -> None:
        view = memoryview(data)
        total = 0
        while total < len(data):
            try:
                n = os.write(fd, view[total:])
                if n <= 0:
                    break
                total += n
            except BlockingIOError:
                select.select([], [fd], [], 0.1)
            except OSError:
                break

    try:
        while not stopping:
            read_fds = [master_fd]
            if stdin_open:
                read_fds.append(stdin_fd)
            try:
                rlist, _, _ = select.select(read_fds, [], [], 0.25)
            except InterruptedError:
                continue
            except OSError:
                break

            if master_fd in rlist:
                try:
                    chunk = os.read(master_fd, 16384)
                except OSError as e:
                    if e.errno in (errno.EIO, errno.EBADF):
                        break
                    if e.errno == errno.EAGAIN:
                        chunk = b""
                    else:
                        break
                if not chunk:
                    break
                write_all(stdout_fd, chunk)

            if stdin_open and stdin_fd in rlist:
                try:
                    in_chunk = os.read(stdin_fd, 16384)
                except BlockingIOError:
                    in_chunk = b""
                except OSError:
                    in_chunk = b""
                    stdin_open = False
                if in_chunk == b"":
                    stdin_open = False
                    stopping = True
                    cleanup_child()
                    break
                stdin_buf += in_chunk
                while b"\n" in stdin_buf:
                    line, stdin_buf = stdin_buf.split(b"\n", 1)
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        msg = json.loads(line.decode("utf-8"))
                    except Exception:
                        continue
                    mtype = msg.get("type")
                    if mtype == "input":
                        raw_b64 = msg.get("data", "")
                        if isinstance(raw_b64, str) and raw_b64:
                            try:
                                raw = base64.b64decode(raw_b64)
                                write_all(master_fd, raw)
                            except Exception:
                                pass
                    elif mtype == "resize":
                        cols = msg.get("cols", 80)
                        rows = msg.get("rows", 24)
                        set_winsize(master_fd, cols, rows)
                        try:
                            os.killpg(pid, signal.SIGWINCH)
                        except OSError:
                            pass

            try:
                wpid, status = os.waitpid(pid, os.WNOHANG)
                if wpid == pid:
                    while True:
                        try:
                            rem = os.read(master_fd, 16384)
                            if not rem:
                                break
                            write_all(stdout_fd, rem)
                        except OSError:
                            break
                    if os.WIFEXITED(status):
                        return os.WEXITSTATUS(status)
                    return 0
            except ChildProcessError:
                return 0
    finally:
        try:
            os.close(master_fd)
        except OSError:
            pass
        cleanup_child()
        try:
            os.waitpid(pid, os.WNOHANG)
        except OSError:
            pass

    return 0


if __name__ == "__main__":
    sys.exit(main())
