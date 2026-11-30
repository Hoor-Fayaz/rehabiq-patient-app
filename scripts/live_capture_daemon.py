#!/usr/bin/env python3
import os
import time
import subprocess
import sys

OUTPUT_DIR = "/Users/Junaid/Desktop/RehabIQ(App)/test_recordings/physical_iphone_validation/live_series"
os.makedirs(OUTPUT_DIR, exist_ok=True)
PYMOBILEDEVICE3 = "/Users/Junaid/Desktop/RehabIQ(App)/.venv/bin/pymobiledevice3"

print(f"Starting continuous iPhone screen capture to: {OUTPUT_DIR}", flush=True)

idx = 1
while True:
    ts = int(time.time() * 1000)
    out_file = os.path.join(OUTPUT_DIR, f"live_{ts}_{idx:04d}.png")
    tmp_file = f"/tmp/live_snap_{idx}.png"
    try:
        t0 = time.time()
        res = subprocess.run(
            [PYMOBILEDEVICE3, "developer", "dvt", "screenshot", "--native", tmp_file],
            capture_output=True,
            timeout=10,
        )
        if res.returncode == 0 and os.path.exists(tmp_file):
            os.rename(tmp_file, out_file)
            duration = time.time() - t0
            print(f"[{idx:04d}] Captured {os.path.basename(out_file)} ({duration:.2f}s)", flush=True)
            idx += 1
        else:
            err = res.stderr.decode(errors="ignore")
            print(f"[{idx:04d}] Capture failed: {err[:100]}", flush=True)
            time.sleep(1)
    except Exception as e:
        print(f"[{idx:04d}] Error: {e}", flush=True)
        time.sleep(1)
