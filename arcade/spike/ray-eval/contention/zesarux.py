#!/usr/bin/env python3
"""Run timing cartridges (CONTRACT.md) in ZEsarUX 13.0: headless, stock TS2068 ROM, ZRCP only to set up.

  python3 zesarux.py CART_DIR [CART_DIR ...] [--out zesarux.json] [--timeout 900] [--port 10791]

Breakpoint actions print to ZEsarUX's stdout (printe), tagged by an offset: at MSTART reset-tstatp and TSTATES (the start T in the
frame); at MEND TSTATESP (T since MSTART); at MSUM HL and DE; at MDONE a done line.  One ZEsarUX process per cartridge, always killed.
"""
import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path.home() / "ts2068-debug"))
from ts2068_debug.zrcp import ZRCPClient  # noqa: E402

ZDIR = Path.home() / "Applications/ZEsarUX-13.0"
TAG = 100000000          # tag k: the line is k * TAG + value


def run(cdir, out, timeout, port):
    cdir = Path(cdir).resolve()
    cart = json.loads((cdir / "cart.json").read_text())
    m = cart["marks"]
    log = cdir / out.replace("json", "log")
    fh = open(log, "wb")
    proc = subprocess.Popen(
        ["stdbuf", "-oL", str(Path.home() / ".local/bin/zesarux"), "--noconfigfile", "--machine", "TS2068", "--enable-remoteprotocol",
         "--remoteprotocol-port", str(port), "--vo", "null", "--ao", "null", "--romfile", str(ZDIR / "ts2068.rom")],
        cwd=ZDIR, stdout=fh, stderr=subprocess.DEVNULL)
    t0 = time.time()
    try:
        c = ZRCPClient(port=port)
        c.connect()
        c.command("enable-breakpoints")
        bps = [("MSTART", "reset-tstatp"), ("MSTART", f"printe {TAG}+TSTATES"), ("MEND", f"printe {2 * TAG}+TSTATESP"),
               ("MSUM", f"printe {3 * TAG}+HL"), ("MSUM", f"printe {4 * TAG}+DE"), ("MDONE", f"printe {9 * TAG}")]
        for i, (mark, action) in enumerate(bps, 1):
            c.command(f"set-breakpoint {i} PC={m[mark]}")
            c.command(f"set-breakpointaction {i} {action}")
        c.command(f"smartload {cart['dck']}")
        done = f"{9 * TAG}".encode()
        while True:
            time.sleep(0.5)
            data = log.read_bytes()
            if done in data.split():
                break
            if time.time() - t0 > timeout:
                raise SystemExit(f"{cdir.name}: timeout after {timeout}s; {len(data.split())} words in {log}")
            if proc.poll() is not None:
                raise SystemExit(f"{cdir.name}: ZEsarUX ended (exit {proc.returncode})")
        c.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()
            proc.wait()
        fh.close()
    vals = []
    for line in log.read_text(errors="replace").splitlines():
        s = line.strip()
        if s.isdigit() and TAG <= int(s) < 9 * TAG:
            vals.append(divmod(int(s), TAG))
    n = cart["nsamples"]
    if [k for k, _ in vals] != [1, 2, 3, 4] * n:
        raise SystemExit(f"{cdir.name}: {len(vals)} tagged lines, expected {4 * n} in the order 1 2 3 4 (log {log})")
    samples = []
    nphase = cart["spec"]["nphase"]
    for i in range(n):
        rec = cart["records"][i // nphase]
        a, b, hl, de = (v for _, v in vals[4 * i:4 * i + 4])
        samples.append({"start": a, "t": b - 21, "s1": hl, "s2": de, "i": i, "type": rec["type"], "k": rec["k"], "phase": i % nphase})
    secs = time.time() - t0
    (cdir / out).write_text(json.dumps({"samples": samples, "seconds": secs}))
    print(f"{cart['spec']['tag']} zesarux: {n} samples, {secs:.1f} s", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dirs", nargs="+")
    ap.add_argument("--out", default="zesarux.json")
    ap.add_argument("--timeout", type=float, default=900)
    ap.add_argument("--port", type=int, default=10791)
    a = ap.parse_args()
    for d in a.dirs:
        run(d, a.out, a.timeout, a.port)


if __name__ == "__main__":
    main()
