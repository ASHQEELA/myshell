"""Write the three winget manifests for one release.

usage: update_winget.py TEMPLATE_DIR OUTPUT_DIR TAG SHA256SUMS_FILE [YYYY-MM-DD]
Reads packaging/winget/*.yaml, sets the version, download link, hash and release date,
and writes the files to OUTPUT_DIR/ASHQEELA.myshell.*.yaml. Submit them to microsoft/winget-pkgs
(see packaging/README.md)."""
import datetime
import os
import re
import sys

template, output, tag, sums = sys.argv[1:5]
date = sys.argv[5] if len(sys.argv) > 5 else datetime.date.today().isoformat()
version = tag.lstrip("v")
if not re.fullmatch(r"\d+(\.\d+)*", version):
    sys.exit("not a version tag: " + tag)
if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
    sys.exit("the date must look like 2026-12-31")
digest = None
for line in open(sums, encoding="utf-8"):
    parts = line.split()
    if len(parts) == 2 and parts[1].lstrip("*") == "myshell-windows.exe":
        digest = parts[0].upper()
if not digest or not re.fullmatch(r"[0-9A-F]{64}", digest):
    sys.exit("no SHA256 for myshell-windows.exe in " + sums)

os.makedirs(output, exist_ok=True)
for name in sorted(os.listdir(template)):
    if not name.endswith(".yaml"):
        continue
    text = open(os.path.join(template, name), encoding="utf-8").read()
    text = re.sub(r"(?m)^PackageVersion: .*$", "PackageVersion: " + version, text)
    text = re.sub(r"/download/[^/]+/", "/download/" + tag + "/", text)
    text = re.sub(r"(?m)^(\s*InstallerSha256: ).*$", lambda m: m.group(1) + digest, text)
    text = re.sub(r"(?m)^ReleaseDate: .*$", "ReleaseDate: " + date, text)
    with open(os.path.join(output, name), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
print("winget manifests", version, digest)
