#!/usr/bin/env python3
"""Pixberry Wi-Fi print agent for the Raspberry Pi.

Does the same job as pixberry-print-bridge.ps1 on Windows: collects waiting tickets
from the café's Pixberry website and sends them to Wi-Fi (network, port 9100) printers.
Settings come from pixberry.txt on the SD card (URL and PRINT_KEY).
"""
import base64
import json
import re
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

CONFIG_FILES = ["/boot/firmware/pixberry.txt", "/boot/pixberry.txt"]
UA = "PixberryPrintBridge/1.0 (Raspberry Pi)"


def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


def read_config():
    cfg = {}
    for path in CONFIG_FILES:
        try:
            with open(path, encoding="utf-8", errors="replace") as f:
                for line in f:
                    m = re.match(r"\s*([A-Z_]+)\s*=\s*(.*?)\s*$", line)
                    if m:
                        cfg[m.group(1)] = m.group(2)
            break
        except OSError:
            continue
    return cfg


def api_base(url):
    """https://x.pixberry.in/admin.php -> https://x.pixberry.in/api.php (keeps a sub-folder)."""
    if not re.match(r"^https?://", url):
        url = "https://" + url
    url = re.split(r"[?#]", url, maxsplit=1)[0]
    url = re.sub(r"/[^/]*\.php$", "", url).rstrip("/")
    return url + "/api.php"


def call(api, action, key, body):
    q = urllib.parse.urlencode({"a": action, "k": key})
    req = urllib.request.Request(
        f"{api}?{q}",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "User-Agent": UA},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode() or "{}")


def send_to_printer(printer, data):
    host, _, port = printer.strip().partition(":")
    with socket.create_connection((host, int(port or 9100)), timeout=5) as s:
        s.settimeout(10)
        s.sendall(data)
        time.sleep(0.3)


def main():
    cfg = read_config()
    key = cfg.get("PRINT_KEY", "").strip()
    url = cfg.get("URL", "").strip()
    if not key or not url:
        log("No PRINT_KEY in pixberry.txt: the Wi-Fi print agent is off.")
        while True:  # stay idle; settings are re-read at the next power-on
            time.sleep(3600)
    api = api_base(url)
    log(f"Connected to {api}. Waiting for tickets...")
    quiet = 0
    while True:
        try:
            res = call(api, "print_jobs", key, {})
            if quiet:
                log("Website reachable again.")
            quiet = 0
            for job in res.get("jobs") or []:
                ok, err = True, ""
                try:
                    send_to_printer(str(job["printer"]), base64.b64decode(job["data"]))
                except Exception as e:  # printer off, wrong address, ...
                    ok, err = False, str(e) or e.__class__.__name__
                try:
                    call(api, "print_done", key, {"id": job["id"], "ok": ok, "error": err})
                except Exception:
                    pass
                if ok:
                    log(f"printed  {job.get('label', '')}  ->  {job['printer']}")
                else:
                    log(f"FAILED   {job.get('label', '')}  ->  {job['printer']}: {err}")
            time.sleep(1.5)
        except urllib.error.HTTPError as e:
            if e.code == 401:
                log("Wrong print key. Copy it again from Pixberry > Printer setup into pixberry.txt.")
                time.sleep(300)
            else:
                if quiet == 0:
                    log(f"Can't reach the website (HTTP {e.code}). Retrying...")
                quiet += 1
                time.sleep(5)
        except Exception as e:
            if quiet == 0:
                log(f"Can't reach the website ({e}). Retrying...")
            quiet += 1
            time.sleep(5)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(0)
