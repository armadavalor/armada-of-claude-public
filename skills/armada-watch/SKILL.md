---
name: armada-watch
description: Video watching tool (replaces the watch plugin, which crashes on Windows). Use when the user gives a YouTube/X/TikTok/Instagram link or a local video and says "watch", "look at this", "analyze", "what does it say". Downloads it, gets the subtitles or a local whisper transcript, and produces timestamped frames and report.md.
---

# Armada watch

Why it exists: the watch plugin assumes macOS (`yt-dlp`, `ffmpeg`, `ffprobe` on PATH; suggests `brew`) and crashes on Windows. This tool needs only Python modules: `yt_dlp`, `imageio_ffmpeg` (if one is missing it prints the install command). The rules (no answer without reading the frames, three sources) are in the `video-watch` skill; this is the tool.

## Usage
Send the output to the scratchpad, never to the repo:
```
python -I ~/.claude/skills/armada-watch/watch.py "<url|file>" --out "<scratch>/watch-<short-name>"
```
- Frame selection defaults to **scene mode**: 0.5 s after each cut/slide change + a fallback frame every few seconds at the latest; frames that look alike (a talking head that keeps coming back) are dropped, with a `--max-frames 30` cap. If you get too few frames use `--scene 0.2`; for a fixed interval `--every 20` (s). For a long video `--start 3:00 --end 6:00`.
- Cue moments ("look here"): `--at 0:42,1:15` with a separate `--out` (frames of those moments only; an existing library record does not block it and is not touched).
- Channel/playlist: `--list` downloads nothing; it prints number, length, date, whether it is in the library, title, url. Give `@channel/videos`, not the channel root.
- If there is text/UI on screen use `--res 1280`. Language: `--lang en,tr` (each language is tried separately; if `tr` returns 429 the other one still stands).
- Transcript order: manual subtitles > `-orig` automatic > local whisper (`whisper-ctranslate2`, small, CPU). If the video has no audio it says "no audio".

Output: `report.md` (meta + frame list + timestamped transcript), `transcript.txt`, `frames/NNN_m-ss.jpg`, and `FRAME m:ss <path>` lines on stdout.

## Video library
Each watch creates a `~/.claude/video-library/<platform>-<id>.md` record (meta + url + empty "Summary" and "Lessons (with [m:ss] references)") and one line in `INDEX.md`. Personal content: it stays outside the kit.
- If a record exists the tool does not download and says `already there: <path>`: read that file first, and if it answers the question do not watch again. If needed, `--force` (the existing record and notes are kept).
- Channel/collection learning tasks (`/learn-from` etc.) use this folder as their shared source.

## Afterwards
1. Read `report.md`, then `Read` the frames from the `FRAME` lines in parallel in one message (all of them; if you skip any, say so in the answer).
2. Build the answer from transcript + frames + on-screen text, with timestamps.
3. In the library file, write 2-4 sentences under "Summary" and actionable lessons under "Lessons", each item with a `[m:ss]` reference (the `library:` path the tool printed; if you watched again with `--force`, update what is there).
4. If you learned something about a tool, write it to "Video notes" in `~/.claude/tools/<tool>.md` (`tool-routes`).
5. If the user will not continue, delete the `--out` folder.

Self-test: `python -I watch.py --selftest`. Run it after changing the script.

## Ideas for later
- A choice of whisper model for Turkish, transcribing long videos in parts.
