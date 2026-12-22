---
name: video-watch
description: Rule for really watching a video (picture and sound together). Read FIRST when the user gives a video link or file and says "watch", "look at this", "analyze", "what is it about", "is it fake", or calls /watch. The tool is armada-watch. YouTube, Instagram Reels, TikTok, X, local mp4.
---

# Watch a video

Goal: understand the video not from subtitles alone but from the three together: **frames + audio transcript + on-screen text**. The tool is `armada-watch` (`~/.claude/skills/armada-watch/watch.py`); this skill says how to use it. The `watch` plugin crashes on Windows, do not use it.

## Prohibitions
- Answering from the transcript alone is **forbidden** (`--no-frames` only if the user explicitly says "transcript only").
- Do not answer without reading the frames. Read **every** `FRAME` line the tool lists, in parallel in a single message with `Read`.
- Do not settle for "Transcript: NONE": if there is audio, say why whisper failed (stderr) and fix it; if there is no audio, state that in the answer.

## Steps
1. Library first: if the tool says `already there: <path>`, read that record; if the summary/lessons answer the question do not watch again, if not use `--force`.
2. Keep the working folder in the scratchpad (the video does not go into the repo):
   `python -I ~/.claude/skills/armada-watch/watch.py "<url|file>" --out "<scratch>/watch-<short-name>"`
   - The default scene mode catches slide/screen changes and drops duplicate frames. If there is text, code, slides or UI on screen: `--res 1280`.
   - For a video longer than 10 min, if the question is about a specific part, `--start/--end`.
3. Transcript order is in the tool: subtitles > local whisper (`whisper-ctranslate2`). If the language is known, `--lang en` / `--lang tr`.
4. If the transcript has cue moments like "look here", "on this screen", take extra frames at those seconds:
   `... watch.py "<url>" --at 0:42,1:15 --res 1280 --out "<scratch>/watch-<short-name>-cue"`
5. Build the answer from three sources and give timestamps: what is said (transcript), what is shown (frame), what is written on screen (text in the frame). If the picture and the speech contradict, say so separately.
6. Write the summary and the lessons with `[m:ss]` citations to the library file the tool gives (`armada-watch` "Next").

## If the download fails
- If Instagram/TikTok asks for a login: `yt-dlp --cookies-from-browser firefox -o "<out-dir>/video.%(ext)s" "<url>"` (Chrome cookies often cannot be read on Windows), then `watch.py "<out-dir>/video.mp4"` with the local file.
- If the error comes from yt-dlp, first update it (`python -m pip install -U yt-dlp`); if it still fails, tell the user; do not look for a copy on another site.

## If a "sales or teaching?" analysis is requested
Count these signs from the frames and the transcript, and give a timestamp for each:
- Are token/cost figures or failed attempts shown?
- Is the headline the number of agents / "unattended hours", or is a verification step (tests, acceptance criteria) shown?
- Is there a link to a course, community, "stack" instead of a repo/docs?
- Is it a demo to-do / landing page / clone, or a long-lived codebase?
- Is the main idea a pile of MCPs/plugins?
- Is there a comparison with a single agent, a duration, a real output?

## Cleanup
If the user will not ask follow-up questions, delete the `<out-dir>` folder. Video files never go into the repo.
