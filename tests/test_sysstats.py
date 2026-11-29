from myshell import sysstats


def test_cpu_line_gives_busy_and_total():
    assert sysstats.parse_cpu_line("cpu  100 0 50 800 50 0 0 0\ncpu0 1 1 1 1") == (150, 1000)


def test_meminfo_uses_available_memory():
    text = "MemTotal:       1000 kB\nMemFree:         100 kB\nMemAvailable:    400 kB\n"
    assert sysstats.parse_meminfo(text) == (600, 1000)


def test_bad_text_gives_none():
    assert sysstats.parse_cpu_line("nothing") is None
    assert sysstats.parse_meminfo("x: 1") is None


def test_sampler_reports_a_share_after_two_readings(monkeypatch):
    readings = iter([(10, 100), (60, 200)])
    monkeypatch.setattr(sysstats, "read_cpu", lambda: next(readings))
    s = sysstats.Sampler()
    assert s.cpu_percent() is None
    assert s.cpu_percent() == 50.0


def test_snapshot_has_the_keys():
    snap = sysstats.Sampler().snapshot()
    assert set(snap) == {"cpu", "memPercent", "memUsedKb", "memTotalKb"}
