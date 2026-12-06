"""Fill the resource blocks of the Homebrew formula with the newest source files on PyPI.

Usage: fill_resources.py FORMULA
Replaces the url and sha256 inside every `resource "NAME" do` block.
"""
import json
import re
import sys
import urllib.request

path = sys.argv[1]
with open(path, encoding="utf-8") as f:
    text = f.read()

def sdist(project):
    with urllib.request.urlopen("https://pypi.org/pypi/%s/json" % project, timeout=60) as r:
        data = json.load(r)
    for u in data["urls"]:
        if u["packagetype"] == "sdist":
            return u["url"], u["digests"]["sha256"]
    sys.exit("no source file for " + project)

def fix(m):
    name = m.group(1)
    url, sha = sdist(name)
    body = re.sub(r'url "[^"]*"', 'url "' + url + '"', m.group(2), count=1)
    body = re.sub(r'sha256 "[^"]*"', 'sha256 "' + sha + '"', body, count=1)
    print("resource", name, url.rsplit("/", 1)[-1])
    return 'resource "' + name + '" do' + body + "end"

text, n = re.subn(r'resource "([^"]+)" do(.*?)end', fix, text, flags=re.S)
if n == 0:
    sys.exit("no resource blocks found")
with open(path, "w", encoding="utf-8") as f:
    f.write(text)
