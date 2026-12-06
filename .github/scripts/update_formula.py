"""Write the Homebrew formula for one release.

usage: update_formula.py TEMPLATE OUTPUT VERSION SHA256
Sets the PyPI source link and hash of the main package. The resource blocks are
filled in afterwards by `brew update-python-resources`.
"""
import re
import sys

template, output, version, digest = sys.argv[1:5]
if not re.fullmatch(r"[0-9a-f]{64}", digest):
    sys.exit("bad SHA256: " + digest)

with open(template, encoding="utf-8") as f:
    text = f.read()
text, n1 = re.subn(r'(url "https://files\.pythonhosted\.org/packages/source/m/myshell-py/myshell_py-)[^"]+(\.tar\.gz")',
                   r"\g<1>" + version + r"\g<2>", text, count=1)
# the first top-level sha256 line belongs to the main package
text, n2 = re.subn(r'(?m)^  sha256 "[^"]*"', '  sha256 "' + digest + '"', text, count=1)
if n1 != 1 or n2 != 1:
    sys.exit("the formula template has an unexpected shape")
with open(output, "w", encoding="utf-8") as f:
    f.write(text)
print("formula", version, digest)
