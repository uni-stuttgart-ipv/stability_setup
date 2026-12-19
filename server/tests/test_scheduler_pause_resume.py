# test_scheduler_pause_resume.py
#
# Live, end-to-end check that pausing and resuming an experiment shifts its
# remaining schedule forward by however long the pause lasted, instead of firing
# every overdue event as an immediate burst once resumed (the bug this test guards
# against: register_events()/register_completion() clamp a due-or-past time to "now"
# rather than skipping it -- correct for a "Run Now" experiment's first action, but
# wrong for a long pause, where every remaining event would otherwise be stale by
# the time of resume and all fire back-to-back).
#
# Procedure here has two actions: action1 (short) then action2 (longer, also the
# last action, so its end marks end_time/completion). The experiment is paused
# almost immediately after action1 fires, held paused well past where action2 and
# completion would ORIGINALLY have been due, then resumed. Two independent checks:
#
#   A) (call2_time - call1_time) ~= action1_duration + measured_pause_duration
#      -- proves action2's effective_scheduled_at shifted by the pause duration
#         (fails under the old bug: call2 would fire ~immediately on resume instead).
#   B) (call3_time - call2_time) ~= action2_duration
#      -- proves effective_end_time shifted by the SAME amount as action2's event,
#         preserving the procedure's original relative spacing exactly.
#
# Like the other test_scheduler_*.py scripts, this launches its own backend
# subprocess against an isolated, throwaway SQLite database (never the real
# ./data/solar.db) and a tiny fake ESP32 HTTP stub -- nothing here touches your real
# dev data or devices.
#
# This takes ~45-60s to run.
#
# Usage:
#   python tests/test_scheduler_pause_resume.py

import http.server
import json
import os
import socket
import subprocess
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

SERVER_ROOT = Path(__file__).resolve().parent.parent
PYTHON = SERVER_ROOT / "pyenv" / "Scripts" / "python.exe"


def _drain_subprocess_output(proc: subprocess.Popen, buffer: list[str], max_lines: int = 4000) -> None:
    def _reader() -> None:
        assert proc.stdout is not None
        for line in proc.stdout:
            buffer.append(line)
            if len(buffer) > max_lines:
                del buffer[: len(buffer) - max_lines]

    threading.Thread(target=_reader, daemon=True).start()


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _wait_for(url: str, timeout: float) -> None:
    deadline = time.monotonic() + timeout
    last_error = None
    while time.monotonic() < deadline:
        try:
            urllib.request.urlopen(url, timeout=2)
            return
        except Exception as exc:  # noqa: BLE001 - just retrying until it's up
            last_error = exc
            time.sleep(0.5)
    raise TimeoutError(f"{url} did not become reachable: {last_error}")


def _api(base_url: str, method: str, path: str, payload: dict | None = None) -> dict:
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(f"{base_url}{path}", data=data, method=method, headers=headers)
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read())


def _make_device_handler(calls: list[dict]):
    class _Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/set":
                qs = urllib.parse.parse_qs(parsed.query)
                calls.append({
                    "time": datetime.now(timezone.utc),
                    "ch0": qs.get("ch0", [None])[0],
                    "ch1": qs.get("ch1", [None])[0],
                })
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"OK")

        def log_message(self, *args):  # silence default request logging
            pass

    return _Handler


def _start_backend(env_overrides: dict) -> tuple[subprocess.Popen, list[str], str]:
    port = _free_port()
    env = {**os.environ, **env_overrides}
    print(f"Starting backend subprocess on port {port}...")
    proc = subprocess.Popen(
        [str(PYTHON), "-m", "uvicorn", "app.main:app", "--port", str(port)],
        cwd=SERVER_ROOT,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    log: list[str] = []
    _drain_subprocess_output(proc, log)
    base_url = f"http://127.0.0.1:{port}"
    _wait_for(f"{base_url}/api/v1/health", timeout=20)
    return proc, log, base_url


def _stop_backend(proc: subprocess.Popen) -> None:
    proc.terminate()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()


def test_pause_resume_shifts_remaining_schedule():
    import tempfile

    device_port = _free_port()

    with tempfile.TemporaryDirectory(prefix="scheduler_pause_resume_test_", ignore_cleanup_errors=True) as tmp_dir:
        db_path = Path(tmp_dir) / "test.db"
        backend, backend_log, base_url = _start_backend({
            "DATABASE_URL": f"sqlite+aiosqlite:///{db_path.as_posix()}",
            "DATABASE_ECHO": "false",
        })
        device_server = None
        try:
            calls: list[dict] = []
            print(f"Starting fake device stub on port {device_port}...")
            device_server = http.server.HTTPServer(("127.0.0.1", device_port), _make_device_handler(calls))
            threading.Thread(target=device_server.serve_forever, daemon=True).start()

            device_id = f"pause-resume-test-{int(time.time())}"
            print(f"Registering device {device_id}...")
            _api(base_url, "POST", "/register", {"device_id": device_id, "ip": "127.0.0.1"})
            _api(base_url, "POST", "/heartbeat", {"device_id": device_id, "ip": f"127.0.0.1:{device_port}"})

            buffer_seconds = 5
            action1_duration = 5  # action2 originally due 5s after start
            action2_duration = 6  # end_time originally due 6s after action2 fires
            pause_hold = 20       # held well past BOTH original due times above

            procedure = _api(base_url, "POST", "/api/v1/procedures", {
                "name": f"pause resume test procedure {device_id}",
                "blocks": [{
                    "repeat": 1,
                    "actions": [
                        {"set_intensity_percent": 40, "duration_hours": action1_duration / 3600},
                        {"set_intensity_percent": 70, "duration_hours": action2_duration / 3600},
                    ],
                }],
            })

            start = datetime.now(timezone.utc) + timedelta(seconds=buffer_seconds)
            payload = {
                "name": f"pause resume test {device_id}",
                "device_id": device_id,
                "start_time": start.isoformat(),
                "procedure_id": procedure["procedure_id"],
            }

            print("Creating and activating experiment...")
            experiment = _api(base_url, "POST", "/api/v1/experiments", payload)
            experiment_id = experiment["experiment_id"]
            experiment = _api(base_url, "POST", f"/api/v1/experiments/{experiment_id}/activate")
            assert experiment["status"] == "ACTIVE"

            print("Waiting for action1's call...")
            deadline = time.monotonic() + buffer_seconds + 15
            while time.monotonic() < deadline and len(calls) < 1:
                time.sleep(0.2)
            assert len(calls) == 1, f"expected action1 to fire, got {len(calls)} calls"
            call1_time = calls[0]["time"]
            print(f"  call1 at {call1_time.isoformat()}  ch0={calls[0]['ch0']}")

            print("Pausing immediately...")
            pause_issue_time = datetime.now(timezone.utc)
            experiment = _api(base_url, "POST", f"/api/v1/experiments/{experiment_id}/pause")
            assert experiment["status"] == "PAUSED"

            print(f"Holding paused for {pause_hold}s (well past where action2/end_time were originally due)...")
            time.sleep(pause_hold)
            assert len(calls) == 1, "no event should fire while paused"

            print("Resuming...")
            resume_time = datetime.now(timezone.utc)
            experiment = _api(base_url, "POST", f"/api/v1/experiments/{experiment_id}/activate")
            assert experiment["status"] == "ACTIVE"
            pause_duration = (resume_time - pause_issue_time).total_seconds()
            print(f"  measured pause_duration ~= {pause_duration:.1f}s")

            print("Waiting for action2's call AND the end-of-experiment shutdown...")
            total_wait = action1_duration + pause_duration + action2_duration + 20
            deadline = time.monotonic() + total_wait
            while time.monotonic() < deadline and len(calls) < 3:
                time.sleep(0.5)

            print(f"\nDevice received {len(calls)} calls:")
            for i, c in enumerate(calls):
                print(f"  #{i + 1} at {c['time'].isoformat()}  ch0={c['ch0']} ch1={c['ch1']}")

            assert len(calls) == 3, f"expected 3 calls (action1, action2, shutdown), got {len(calls)}"
            call2_time, call3_time = calls[1]["time"], calls[2]["time"]

            gap_1_to_2 = (call2_time - call1_time).total_seconds()
            expected_1_to_2 = action1_duration + pause_duration
            print(f"\ncall1->call2 gap: {gap_1_to_2:.1f}s (expected ~{expected_1_to_2:.1f}s)")
            assert abs(gap_1_to_2 - expected_1_to_2) < 5, (
                "action2 did not fire at its pause-shifted time -- if this fired ~immediately "
                "after resume instead, effective_scheduled_at is not being shifted correctly"
            )

            gap_2_to_3 = (call3_time - call2_time).total_seconds()
            print(f"call2->call3 gap: {gap_2_to_3:.1f}s (expected ~{action2_duration}s)")
            assert abs(gap_2_to_3 - action2_duration) < 5, (
                "the gap between action2 and the completion shutdown should still equal "
                "action2_duration -- effective_end_time must shift by the same amount as "
                "effective_scheduled_at to preserve the procedure's relative spacing"
            )

            final = _api(base_url, "GET", f"/api/v1/experiments/{experiment_id}")
            assert final["status"] == "COMPLETED", f"expected COMPLETED, got {final['status']}"

            print("\nPASS -- pause/resume correctly shifted the remaining schedule by the pause duration.")
        finally:
            if device_server is not None:
                device_server.shutdown()
            _stop_backend(backend)
            if os.environ.get("SHOW_BACKEND_LOG"):
                print("\n--- backend log ---\n" + "".join(backend_log))


if __name__ == "__main__":
    test_pause_resume_shifts_remaining_schedule()
