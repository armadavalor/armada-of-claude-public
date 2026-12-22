# armada-of-claude: video watching tool (replaces the watch plugin, which crashes on Windows)
"""Watch a video: download + subtitles/transcript + timestamped frames + report.md.

Depends only on Python modules: yt_dlp, imageio_ffmpeg. ffmpeg/ffprobe/yt-dlp do not have to be on PATH.
Frame selection: scene changes with duplicates dropped by default; --every SEC fixed interval; --at only those moments.
Each watch is recorded in ~/.claude/video-library/<platform>-<id>.md + INDEX.md; an existing record skips the download (--force).
Usage: python watch.py <url|file> [--out DIR] [--every SEC] [--scene 0.3] [--max-frames N] [--res PX]
                       [--start M:SS] [--end M:SS] [--at 0:42,1:15] [--lang en,tr] [--no-frames] [--force]
       python watch.py <channel/playlist url> --list   (no download: number, length, date, in the library or not, title, url)
       python watch.py --selftest
"""
import argparse, datetime, html, json, re, shutil, subprocess, sys
from pathlib import Path


LIB = Path.home() / ".claude" / "video-library"
THUMB = 16  # small gray copy of a frame for duplicate comparison (THUMB x THUMB)
SETTLE = 0.5  # delay after a scene cut before taking the frame (s)
DUP_DIFF = 20.0  # mean pixel difference (0-255) below this counts as the same frame


def need(mod, hint):
    try:
        return __import__(mod)
    except ImportError:
        sys.exit(f"[watch] '{mod}' is missing. Install: python -m pip install {hint}")


def ffmpeg_exe():
    return shutil.which("ffmpeg") or need("imageio_ffmpeg", "imageio-ffmpeg").get_ffmpeg_exe()


def to_sec(s):
    if s is None:
        return None
    parts = [float(p) for p in str(s).split(":")]
    return sum(p * 60 ** i for i, p in enumerate(reversed(parts)))


def stamp(t):
    t = int(t)
    return f"{t // 3600}:{t // 60 % 60:02d}:{t % 60:02d}" if t >= 3600 else f"{t // 60}:{t % 60:02d}"


def parse_vtt(text, para_chars=400):
    """VTT/SRT -> ['[m:ss] paragraph', ...]; drops the rolling repeats of YouTube automatic subtitles."""
    cues, ts, prev = [], 0.0, ""
    for line in text.splitlines():
        line = line.strip()
        m = re.match(r"(\d+):(\d\d):(\d\d)[.,]\d+\s+-->", line) or re.match(r"(\d\d):(\d\d)[.,]\d+\s+-->", line)
        if m:
            g = [int(x) for x in m.groups()]
            ts = g[0] * 3600 + g[1] * 60 + g[2] if len(g) == 3 else g[0] * 60 + g[1]
            continue
        if not line or line.isdigit() or line.startswith(("WEBVTT", "Kind:", "Language:", "NOTE")):
            continue
        t = html.unescape(re.sub(r"<[^>]+>", "", line)).strip()
        if t and t != prev and not prev.endswith(t):
            cues.append((ts, t))
            prev = t
    out, buf, start = [], [], None
    for ts, t in cues:
        start = ts if start is None else start
        buf.append(t)
        if len(" ".join(buf)) > para_chars:
            out.append(f"[{stamp(start)}] " + " ".join(buf))
            buf, start = [], None
    if buf:
        out.append(f"[{stamp(start)}] " + " ".join(buf))
    return out


def probe_duration(video):
    err = subprocess.run([ffmpeg_exe(), "-hide_banner", "-i", str(video)], capture_output=True, text=True, errors="replace").stderr
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", err)
    return (int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3])) if m else 0.0, "Audio:" in err


def url_info(url):
    with need("yt_dlp", "yt-dlp").YoutubeDL({"quiet": True, "no_warnings": True}) as y:
        return y.extract_info(url, download=False)


def list_rows(info, lib=LIB):
    """Flat extract result -> 'NNN · m:ss · YYYYMMDD · have|new · title · url' rows."""
    rows = []
    for i, e in enumerate(info.get("entries") or [], 1):
        key = lib_key({"extractor_key": e.get("ie_key") or info.get("extractor_key"), "id": e.get("id")}, "")
        url = e.get("url") if str(e.get("url", "")).startswith("http") else e.get("webpage_url") or e.get("url")
        rows.append(f"{i:03d} · {stamp(e['duration']) if e.get('duration') else '?'} · {e.get('upload_date') or '-'} · "
                    f"{'have' if (lib / f'{key}.md').exists() else 'new'} · {e.get('title') or '-'} · {url}")
    return rows


def list_source(url):
    with need("yt_dlp", "yt-dlp").YoutubeDL({"quiet": True, "no_warnings": True, "extract_flat": "in_playlist"}) as y:
        info = y.extract_info(url, download=False)
    rows = list_rows(info)
    print(f"[watch] list: {info.get('title')} · {len(rows)} items (length '?' = not in the flat extract)")
    print("\n".join(rows))
    return 0


def fetch(url, out, langs, info):
    yt_dlp = need("yt_dlp", "yt-dlp")
    base = {"quiet": True, "no_warnings": True, "noprogress": True, "outtmpl": str(out / "video.%(ext)s"), "ffmpeg_location": ffmpeg_exe()}
    for lang in langs:  # one language at a time: if one returns 429 the other still stands
        try:
            with yt_dlp.YoutubeDL({**base, "skip_download": True, "writesubtitles": True,
                                   "writeautomaticsub": True, "subtitleslangs": [f"{lang}.*", lang],
                                   "subtitlesformat": "vtt"}) as y:
                y.download([url])
        except Exception as e:  # without subtitles the transcript falls back to whisper
            print(f"[watch] subtitles {lang}: {str(e)[:120]}", file=sys.stderr)
    with yt_dlp.YoutubeDL({**base, "format": "b[height<=720][ext=mp4]/bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720]/b",
                           "merge_output_format": "mp4"}) as y:
        y.download([url])
    video = next(iter(sorted(out.glob("video.mp4")) or sorted(p for p in out.glob("video.*") if p.suffix != ".vtt")), None)
    if not video:
        sys.exit("[watch] video download failed")
    return video


def pick_subs(out, langs):
    """Preference: manual in the language > -orig automatic > any."""
    files = sorted(out.glob("video.*.vtt"))
    for lang in langs:
        cand = [f for f in files if f.name.split(".")[1].startswith(lang)]
        for f in sorted(cand, key=lambda f: ("orig" not in f.name, len(f.name))):
            return f
    return files[0] if files else None


def whisper(video, out, lang):
    exe = shutil.which("whisper-ctranslate2") or str(Path.home() / ".local/bin/whisper-ctranslate2.exe")
    if not Path(exe).exists() and not shutil.which(exe):
        print("[watch] whisper-ctranslate2 not found, transcript skipped", file=sys.stderr)
        return None
    cmd = [exe, "--model", "small", "--device", "cpu", "--compute_type", "int8", "--output_format", "vtt",
           "--output_dir", str(out)] + (["--language", lang] if lang else []) + [str(video)]
    r = subprocess.run(cmd, capture_output=True, text=True, errors="replace", env={**__import__("os").environ, "PYTHONUTF8": "1"})
    got = out / f"{video.stem}.vtt"
    if not got.exists():
        print(f"[watch] whisper failed: {(r.stderr or r.stdout)[-300:]}", file=sys.stderr)
    return got if got.exists() else None


def frames(video, out, times, res):
    fdir = out / "frames"
    fdir.mkdir(exist_ok=True)
    paths = []
    for i, t in enumerate(times, 1):
        p = fdir / f"{i:03d}_{stamp(t).replace(':', '-')}.jpg"
        subprocess.run([ffmpeg_exe(), "-v", "error", "-y", "-ss", f"{t:.2f}", "-i", str(video), "-frames:v", "1",
                        "-vf", f"scale={res}:-2", "-q:v", "4", str(p)], capture_output=True)
        if p.exists():
            paths.append((t, p))
    return paths


def scene_times(video, s, e, scene, gap):
    """Moments of scene changes (+ first frame + every `gap` s at the latest); taken SETTLE s later so a transition frame is not blank/half-drawn."""
    sel = f"eq(n,0)+gt(scene,{scene})+gte(t-prev_selected_t,{gap})"
    r = subprocess.run([ffmpeg_exe(), "-hide_banner", "-ss", f"{s:.2f}", "-to", f"{e:.2f}", "-i", str(video), "-an",
                        "-vf", f"select='{sel}',showinfo", "-fps_mode", "vfr", "-f", "null", "-"], capture_output=True)
    return [min(s + float(x) + SETTLE, e - 0.05) for x in re.findall(rb"pts_time:([\d.]+)", r.stderr)]


def thumb(video, t):
    r = subprocess.run([ffmpeg_exe(), "-v", "error", "-ss", f"{t:.2f}", "-i", str(video), "-frames:v", "1",
                        "-vf", f"scale={THUMB}:{THUMB},format=gray", "-f", "rawvideo", "-"], capture_output=True)
    return r.stdout


def dedupe(cands, max_frames):
    """Drop frames that look like any earlier one (returning talking head), then thin out evenly to the cap."""
    kept = []
    for t, th in cands:
        if all(sum(abs(a - b) for a, b in zip(th, k)) / len(th) >= DUP_DIFF for _, k in kept):
            kept.append((t, th))
    if len(kept) > max_frames:
        step = len(kept) / max_frames
        kept = [kept[int(i * step)] for i in range(max_frames)]
    return [t for t, _ in kept]


def lib_key(info, source):
    if info:
        plat, vid = (info.get("extractor_key") or info.get("extractor") or "web"), str(info.get("id"))
    else:
        plat, vid = "local", Path(source).stem
    return re.sub(r"[^\w-]+", "_", f"{plat.lower()}-{vid}").strip("_")


def lib_write(lib, key, meta, transcript_src):
    """Record file + INDEX line; leaves an existing record alone (so the agent's summary/lessons are not lost)."""
    lib.mkdir(parents=True, exist_ok=True)
    f = lib / f"{key}.md"
    if not f.exists():
        f.write_text("\n".join([f"# {meta.get('title')}", "", f"- url: {meta.get('webpage_url') or '-'}",
                                f"- channel: {meta.get('channel') or '-'}", f"- length: {stamp(meta.get('duration') or 0)}",
                                f"- uploaded: {meta.get('upload_date') or '-'}", f"- watched: {datetime.date.today()}",
                                f"- transcript: {transcript_src or 'NONE'}", "", "## Summary", "", "", "## Lessons (with [m:ss] references)", "", ""]),
                     encoding="utf-8")
    idx = lib / "INDEX.md"
    lines = idx.read_text(encoding="utf-8").splitlines() if idx.exists() else ["# Video library", ""]
    if not any(f"]({key}.md)" in l for l in lines):
        lines.append(f"- [{meta.get('title')}]({key}.md) · {stamp(meta.get('duration') or 0)} · "
                     f"{meta.get('webpage_url') or '-'} · watched {datetime.date.today()}")
        idx.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return f


def main(argv=None):
    for st in (sys.stdout, sys.stderr):  # Windows console is cp1252: do not crash on non-Latin-1 characters
        st.reconfigure(encoding="utf-8", errors="replace")
    a = argparse.ArgumentParser()
    a.add_argument("source", nargs="?")
    a.add_argument("--out")
    a.add_argument("--every", type=float, help="fixed frame interval in s (scene mode if not given)")
    a.add_argument("--scene", type=float, default=0.3, help="scene change threshold 0-1 (lower = more frames)")
    a.add_argument("--max-frames", type=int, default=30)
    a.add_argument("--res", type=int, default=1024)
    a.add_argument("--start")
    a.add_argument("--end")
    a.add_argument("--at", help="only these moments: 0:42,1:15")
    a.add_argument("--lang", default="en,tr")
    a.add_argument("--no-frames", action="store_true")
    a.add_argument("--force", action="store_true", help="watch again even if the library has a record")
    a.add_argument("--list", action="store_true", help="list a channel/playlist without downloading")
    a.add_argument("--selftest", action="store_true")
    o = a.parse_args(argv)
    if o.selftest:
        return selftest()
    if not o.source:
        a.error("source is required")
    if o.list:
        return list_source(o.source)
    is_url = bool(re.match(r"https?://", o.source))
    info = url_info(o.source) if is_url else None
    key = lib_key(info, o.source)
    rec = LIB / f"{key}.md"
    if rec.exists() and not (o.force or o.at):  # --at cue frames also work for a recorded video
        print(f"[watch] already there: {rec} (--force to watch again)")
        return 0
    out = Path(o.out or Path.cwd() / "watch-output").resolve()
    out.mkdir(parents=True, exist_ok=True)
    langs = [l.strip() for l in o.lang.split(",") if l.strip()]

    if is_url:
        video = fetch(o.source, out, langs, info)
        meta = {k: info.get(k) for k in ("title", "channel", "duration", "upload_date", "webpage_url")}
    else:
        video, meta = Path(o.source).resolve(), {"title": Path(o.source).name}
    dur, has_audio = probe_duration(video)
    meta["duration"] = meta.get("duration") or round(dur)

    sub = pick_subs(out, langs)
    transcript_src = f"subtitles ({sub.name})" if sub else None
    if not sub and not has_audio:
        transcript_src = "NONE (the video has no audio)"
    if not sub and has_audio:
        sub = whisper(video, out, langs[0] if len(langs) == 1 else None)
        transcript_src = "whisper (local transcript)" if sub else None
    paras = parse_vtt(sub.read_text(encoding="utf-8", errors="replace")) if sub else []
    (out / "transcript.txt").write_text("\n".join(paras), encoding="utf-8")

    shots, mode = [], "none"
    if not o.no_frames and dur > 0:
        s, e = to_sec(o.start) or 0.0, min(to_sec(o.end) or dur, dur)
        times = []
        if o.at:
            times, mode = [to_sec(x) for x in o.at.split(",")], "cue moments"
        elif not o.every:
            cands = [(t, thumb(video, t)) for t in scene_times(video, s, e, o.scene, max((e - s) / o.max_frames * 3, 10.0))]
            times = dedupe(cands, o.max_frames)
            mode = f"scene ({len(cands)} candidates, {len(times)} unique)"
        if not times:  # --every, or scene detection found nothing
            step = o.every or max((e - s) / o.max_frames, 5.0)
            t, mode = s + step / 2, f"fixed {step:.1f} s"
            while t < e:
                times.append(t)
                t += step
        shots = frames(video, out, times, o.res)

    report = [f"# {meta.get('title')}", "", "```json", json.dumps(meta, ensure_ascii=False, indent=1), "```", "",
             f"Transcript: {transcript_src or 'NONE'} · {len(paras)} paragraphs · Frames: {len(shots)} ({mode})", "", "## Frames"]
    report += [f"- [{stamp(t)}] {p}" for t, p in shots]
    report += ["", "## Transcript"] + paras
    (out / "report.md").write_text("\n".join(report), encoding="utf-8")
    print(f"[watch] report: {out / 'report.md'}")
    print(f"[watch] transcript: {transcript_src or 'NONE'}, {len(paras)} paragraphs; frames: {len(shots)} ({mode})")
    if not o.at:
        print(f"[watch] library: {lib_write(LIB, key, meta, transcript_src)}")
    for t, p in shots:
        print(f"FRAME {stamp(t)} {p}")
    return 0


def selftest():
    vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nhello &gt;&gt; world\n\n00:00:02.000 --> 00:00:03.000\nhello &gt;&gt; world\n\n00:01:05.000 --> 00:01:06.000\n<c>next</c> line\n"
    p = parse_vtt(vtt)
    assert p == ["[0:01] hello >> world next line"], p
    assert stamp(3725) == "1:02:05" and stamp(65) == "1:05"
    assert to_sec("1:05") == 65 and to_sec("1:00:00") == 3600
    srt = "1\n00:00:04,500 --> 00:00:06,000\nhello\n"
    assert parse_vtt(srt) == ["[0:04] hello"], parse_vtt(srt)
    # duplicates: a frame that comes back is dropped, the cap is applied evenly
    A, B, C = bytes([10] * 4), bytes([200] * 4), bytes([100] * 4)
    assert dedupe([(0, A), (1, B), (2, A), (3, C)], 30) == [0, 1, 3]
    assert dedupe([(i, bytes([i * 20] * 4)) for i in range(10)], 5) == [0, 2, 4, 6, 8]
    assert lib_key({"extractor_key": "Instagram", "id": "Dg/x1"}, "u") == "instagram-Dg_x1"
    assert lib_key(None, "C:/a b/clip 1.mp4") == "local-clip_1"
    import tempfile
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        # scenes: red-blue-red (2 s each) -> 3 candidates, 2 unique
        vid = td / "s.mp4"
        src = "".join(f"color=c={c}:s=64x64:d=2:r=10[v{i}];" for i, c in enumerate(("red", "blue", "red")))
        subprocess.run([ffmpeg_exe(), "-v", "error", "-filter_complex", src + "[v0][v1][v2]concat=n=3:v=1[o]",
                        "-map", "[o]", str(vid)], check=True)
        c = [(t, thumb(vid, t)) for t in scene_times(vid, 0.0, 6.0, 0.3, 100.0)]
        assert [round(t - SETTLE) for t, _ in c] == [0, 2, 4], [t for t, _ in c]
        assert len(c[0][1]) == THUMB * THUMB
        assert len(dedupe(c, 30)) == 2
        # library: record + one INDEX line; a second write keeps the agent's note and does not repeat the line
        meta = {"title": "T", "webpage_url": "https://x/1", "duration": 70}
        f = lib_write(td / "lib", "web-1", meta, "whisper")
        assert "## Summary" in f.read_text(encoding="utf-8") and "## Lessons (with [m:ss] references)" in f.read_text(encoding="utf-8")
        f.write_text("agent note", encoding="utf-8")
        lib_write(td / "lib", "web-1", meta, "whisper")
        assert f.read_text(encoding="utf-8") == "agent note"
        assert (td / "lib" / "INDEX.md").read_text(encoding="utf-8").count("](web-1.md)") == 1
        # list: length/date can be missing; what is in the library is marked 'have'
        (td / "lib" / "youtube-abc.md").write_text("x", encoding="utf-8")
        info = {"extractor_key": "YoutubeTab", "entries": [
            {"ie_key": "Youtube", "id": "abc", "title": "A", "duration": 754.0, "url": "https://www.youtube.com/watch?v=abc"},
            {"ie_key": "Youtube", "id": "xyz", "title": "B", "url": "xyz", "webpage_url": "https://y/xyz"}]}
        assert list_rows(info, td / "lib") == [
            "001 · 12:34 · - · have · A · https://www.youtube.com/watch?v=abc", "002 · ? · - · new · B · https://y/xyz"]
    print("[watch] selftest ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
