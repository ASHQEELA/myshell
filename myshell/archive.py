"""zip, unzip and tar that behave the same on every system."""
from __future__ import annotations

import os
import shutil
import tarfile
import zipfile
from typing import List, TextIO, Tuple

ZIP_USAGE = "usage: zip [-r] [-q] ARCHIVE.zip FILE...   (folders are always included)"
UNZIP_USAGE = "usage: unzip [-l] [-q] [-d DIR] ARCHIVE.zip [NAME...]"
TAR_USAGE = """usage: tar -c|-x|-t [-z|-j|-J] [-v] -f ARCHIVE [-C DIR] [FILE...]
  -c create   -x extract   -t list
  -z gzip   -j bzip2   -J xz   (guessed from the name when you leave it out)"""


def _walk(paths: List[str]) -> List[Tuple[str, str]]:
    """Pairs of (real path, name in the archive)."""
    out: List[Tuple[str, str]] = []
    for p in paths:
        base = os.path.normpath(p)
        if os.path.isdir(base):
            out.append((base, base.replace(os.sep, "/") + "/"))
            for root, dirs, files in os.walk(base):
                dirs.sort()
                for d in dirs:
                    full = os.path.join(root, d)
                    out.append((full, os.path.relpath(full).replace(os.sep, "/") + "/"))
                for f in sorted(files):
                    full = os.path.join(root, f)
                    out.append((full, os.path.relpath(full).replace(os.sep, "/")))
        else:
            out.append((base, base.replace(os.sep, "/")))
    return out


def _safe(dest: str, name: str) -> str:
    target = os.path.abspath(os.path.join(dest, name))
    root = os.path.abspath(dest)
    if target != root and not target.startswith(root + os.sep):
        raise ValueError("%s would leave the target folder" % name)
    return target


def builtin_zip(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    quiet = False
    rest: List[str] = []
    for a in args:
        if a in ("-q",):
            quiet = True
        elif a in ("-r", "-qr", "-rq"):
            quiet = quiet or "q" in a
        elif a in ("-h", "--help"):
            print(ZIP_USAGE, file=stdout)
            return 0
        else:
            rest.append(a)
    if len(rest) < 2:
        print(ZIP_USAGE, file=stderr)
        return 2
    out, files = rest[0], rest[1:]
    if not out.lower().endswith(".zip"):
        out += ".zip"
    missing = [f for f in files if not os.path.lexists(f)]
    if missing:
        print("zip: %s: no such file or folder" % missing[0], file=stderr)
        return 1
    me = os.path.abspath(out)
    n = 0
    try:
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for real, name in _walk(files):
                if os.path.abspath(real) == me:
                    continue
                if name.endswith("/"):
                    z.writestr(zipfile.ZipInfo(name), "")
                else:
                    z.write(real, name)
                n += 1
                if not quiet:
                    print("  adding: %s" % name, file=stdout)
    except OSError as e:
        print("zip: %s" % (e.strerror or e), file=stderr)
        return 1
    print("%s: %d entries" % (out, n), file=stdout)
    return 0


def builtin_unzip(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    quiet = lst = False
    dest = "."
    rest: List[str] = []
    i = 0
    while i < len(args):
        a = args[i]
        if a == "-q":
            quiet = True
        elif a == "-l":
            lst = True
        elif a == "-d" and i + 1 < len(args):
            dest = args[i + 1]
            i += 1
        elif a in ("-h", "--help"):
            print(UNZIP_USAGE, file=stdout)
            return 0
        else:
            rest.append(a)
        i += 1
    if not rest:
        print(UNZIP_USAGE, file=stderr)
        return 2
    src, only = rest[0], rest[1:]
    try:
        with zipfile.ZipFile(src) as z:
            infos = [x for x in z.infolist() if not only or x.filename in only]
            if lst:
                for x in infos:
                    print("%10d  %s" % (x.file_size, x.filename), file=stdout)
                print("%d entries" % len(infos), file=stdout)
                return 0
            os.makedirs(dest, exist_ok=True)
            for x in infos:
                target = _safe(dest, x.filename)
                if x.is_dir():
                    os.makedirs(target, exist_ok=True)
                    continue
                os.makedirs(os.path.dirname(target), exist_ok=True)
                with z.open(x) as s, open(target, "wb") as d:
                    d.write(s.read())
                if not quiet:
                    print(" extracting: %s" % x.filename, file=stdout)
            print("%d entries extracted to %s" % (len(infos), dest), file=stdout)
    except (zipfile.BadZipFile, ValueError) as e:
        print("unzip: %s: %s" % (src, e), file=stderr)
        return 1
    except OSError as e:
        print("unzip: %s" % (e.strerror or e), file=stderr)
        return 1
    return 0


def builtin_tar(state, args: List[str], stdout: TextIO, stderr: TextIO) -> int:
    mode = ""
    comp = ""
    verbose = False
    archive = ""
    chdir = ""
    files: List[str] = []
    i = 0
    while i < len(args):
        a = args[i]
        if a in ("-h", "--help"):
            print(TAR_USAGE, file=stdout)
            return 0
        if a.startswith("-") and len(a) > 1 and not a.startswith("--"):
            letters = a[1:]
            for j, ch in enumerate(letters):
                if ch in "cxt":
                    mode = ch
                elif ch == "z":
                    comp = "gz"
                elif ch == "j":
                    comp = "bz2"
                elif ch == "J":
                    comp = "xz"
                elif ch == "v":
                    verbose = True
                elif ch in "fC":
                    val = letters[j + 1:]
                    if not val:
                        i += 1
                        if i >= len(args):
                            print("tar: -%s needs a value" % ch, file=stderr)
                            return 2
                        val = args[i]
                    if ch == "f":
                        archive = val
                    else:
                        chdir = val
                    break
                else:
                    print("tar: unknown option -%s" % ch, file=stderr)
                    return 2
        else:
            files.append(a)
        i += 1
    if not mode or not archive:
        print(TAR_USAGE, file=stderr)
        return 2
    if not comp:
        low = archive.lower()
        comp = "gz" if low.endswith((".tgz", ".tar.gz")) else "bz2" if low.endswith((".tbz2", ".tar.bz2")) else "xz" if low.endswith((".txz", ".tar.xz")) else ""
    try:
        if mode == "c":
            base = os.getcwd()
            missing = [f for f in files if not os.path.lexists(os.path.join(chdir, f) if chdir else f)]
            if not files:
                print("tar: nothing to add. Name the files.", file=stderr)
                return 2
            if missing:
                print("tar: %s: no such file or folder" % missing[0], file=stderr)
                return 1
            out = os.path.abspath(archive)
            if chdir:
                os.chdir(chdir)
            try:
                with tarfile.open(out, "w:" + comp if comp else "w") as t:
                    for f in files:
                        t.add(f, filter=lambda ti: (print(ti.name, file=stdout) if verbose else None) or ti)
            finally:
                os.chdir(base)
            return 0
        with tarfile.open(archive, "r:*") as t:
            if mode == "t":
                for m in t.getmembers():
                    print(m.name, file=stdout)
                return 0
            dest = chdir or "."
            os.makedirs(dest, exist_ok=True)
            for m in t.getmembers():
                if files and not any(m.name == f or m.name.startswith(f.rstrip("/") + "/") for f in files):
                    continue
                _safe(dest, m.name)
                if m.issym() or m.islnk():
                    _safe(dest, os.path.join(os.path.dirname(m.name), m.linkname))
                try:
                    t.extract(m, dest, filter="data")
                except TypeError:  # older Python without extraction filters
                    t.extract(m, dest)
                if verbose:
                    print(m.name, file=stdout)
    except (tarfile.TarError, ValueError) as e:
        print("tar: %s" % e, file=stderr)
        return 1
    except OSError as e:
        print("tar: %s" % (e.strerror or e), file=stderr)
        return 1
    return 0


# A real tool on the system wins. The built-in versions fill the gap where zip, unzip or tar are missing.
BUILTINS = {n: f for n, f in (("zip", builtin_zip), ("unzip", builtin_unzip), ("tar", builtin_tar)) if shutil.which(n) is None}
