"""Whole-machine CPU and memory for the screen's header. No extra packages."""
import os
import sys
from typing import Optional, Tuple


def parse_cpu_line(text: str) -> Optional[Tuple[int, int]]:
    """The first line of /proc/stat: (busy, total) ticks."""
    for line in text.splitlines():
        if line.startswith("cpu "):
            nums = [int(x) for x in line.split()[1:9]]
            idle = nums[3] + (nums[4] if len(nums) > 4 else 0)
            total = sum(nums)
            return total - idle, total
    return None


def parse_meminfo(text: str) -> Optional[Tuple[int, int]]:
    """(used_kb, total_kb) from /proc/meminfo."""
    values = {}
    for line in text.splitlines():
        key, _, rest = line.partition(":")
        parts = rest.split()
        if parts and parts[0].isdigit():
            values[key] = int(parts[0])
    total = values.get("MemTotal")
    avail = values.get("MemAvailable", values.get("MemFree"))
    if not total or avail is None:
        return None
    return total - avail, total


def _windows_cpu() -> Optional[Tuple[int, int]]:
    import ctypes
    from ctypes import wintypes

    class FT(ctypes.Structure):
        _fields_ = [("lo", wintypes.DWORD), ("hi", wintypes.DWORD)]

    idle, kern, user = FT(), FT(), FT()
    if not ctypes.windll.kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kern), ctypes.byref(user)):
        return None
    val = lambda f: (f.hi << 32) | f.lo  # noqa: E731
    total = val(kern) + val(user)  # kernel time already includes idle time
    return total - val(idle), total


def _windows_memory() -> Optional[Tuple[int, int]]:
    import ctypes

    class MS(ctypes.Structure):
        _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                    ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                    ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                    ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                    ("sullAvailExtendedVirtual", ctypes.c_ulonglong)]

    st = MS()
    st.dwLength = ctypes.sizeof(MS)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st)):
        return None
    return int(st.ullTotalPhys - st.ullAvailPhys) // 1024, int(st.ullTotalPhys) // 1024


def read_cpu() -> Optional[Tuple[int, int]]:
    try:
        if os.name == "nt":
            return _windows_cpu()
        with open("/proc/stat", encoding="ascii") as f:
            return parse_cpu_line(f.read())
    except (OSError, ValueError, AttributeError):
        return None


def read_memory() -> Optional[Tuple[int, int]]:
    try:
        if os.name == "nt":
            return _windows_memory()
        if sys.platform.startswith("linux"):
            with open("/proc/meminfo", encoding="ascii") as f:
                return parse_meminfo(f.read())
    except (OSError, ValueError, AttributeError):
        return None
    return None


class Sampler:
    """Remembers the last CPU reading so each call reports the busy share since then."""

    def __init__(self) -> None:
        self.last = None  # type: Optional[Tuple[int, int]]

    def cpu_percent(self) -> Optional[float]:
        now = read_cpu()
        if now is None:
            return None
        prev, self.last = self.last, now
        if prev is None or now[1] <= prev[1]:
            return None
        return round(100.0 * (now[0] - prev[0]) / (now[1] - prev[1]), 1)

    def snapshot(self) -> dict:
        mem = read_memory()
        return {"cpu": self.cpu_percent(),
                "memPercent": round(100.0 * mem[0] / mem[1], 1) if mem and mem[1] else None,
                "memUsedKb": mem[0] if mem else None, "memTotalKb": mem[1] if mem else None}
