"""Hermes job without a model: run FX Orbit's strategy factory and print only what changed.

    hermes cron create "0 3 * * *" --no-agent --script fxorbit_factory.py --name fxorbit-factory --deliver local

Empty output means nothing changed, and the job stays silent. Set the repo path below.
"""
import subprocess
import sys

REPO = "D:/fx_orbit/fx_orbit"

try:
    r = subprocess.run(["node", f"{REPO}/server/factory.js", "--minutes", "20", "--quiet"],
                       capture_output=True, text=True, timeout=1500)
    sys.stdout.write(r.stdout)
    if r.returncode:
        sys.stdout.write("factory failed: " + r.stderr.strip()[-300:])
except Exception as err:  # a missing node, a timeout
    sys.stdout.write(f"factory failed: {err}")
