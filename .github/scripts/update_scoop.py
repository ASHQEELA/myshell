"""Write the Scoop manifest for one release.

usage: update_scoop.py TEMPLATE OUTPUT TAG SHA256SUMS_FILE
Reads packaging/scoop/myshell.json, sets the version, download link and hash, and writes OUTPUT.
"""
import json
import re
import sys

template, output, tag, sums = sys.argv[1:5]
version = tag.lstrip("v")
digest = None
for line in open(sums, encoding="utf-8"):
    parts = line.split()
    if len(parts) == 2 and parts[1].lstrip("*") == "myshell-windows.exe":
        digest = parts[0].lower()
if not digest or not re.fullmatch(r"[0-9a-f]{64}", digest):
    sys.exit("no SHA256 for myshell-windows.exe in " + sums)

with open(template, encoding="utf-8") as f:
    data = json.load(f)
data["version"] = version
data["url"] = re.sub(r"/download/[^/]+/", "/download/" + tag + "/", data["url"])
data["hash"] = digest
with open(output, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=4)
    f.write("\n")
print("scoop manifest", version, digest)
