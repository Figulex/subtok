# Subtok: notes for Claude Code

Subtok makes word-by-word lyric videos for TikTok ("brat style" and other looks). Windows app in Rust first; a web version (Docker, homelab) and its phone layout come later.

## Working with the owner
- Before building something new, ask when to build it and whether they want a mockup first. Say clearly when a task is done.
- Keep answers short: next action first, numbered steps, no filler. Plain words, no jargon.
- Text in the program is plain English for someone who doesn't know the technique.

## Status
**Part 1 is built:** import, BPM, vocal splitting, listening, online lyrics, word timing, editor, songs screen, settings, first-start download.
**Part 2 is built:** Style, Effects and Video tabs, effects per word, saved styles, picking part of the song, export (MP4, transparent MOV, green MP4). 
**Part 3 is built:** Clips tab (own files, Pixabay, Coverr, TikTok through yt-dlp), clips on the beat, transitions, Look and Camera (Handheld, VHS), a video as import, and recognising a song that was edited before. Not tried with a real Pixabay or Coverr key yet.
**Part 4, first half, is built:** the homelab version (`SUBTOK_WEB`, Docker) and the phone layout with full screen.
**Still to do:**
- Part 4, second half: sync between PC and homelab, old versions, and the question when a song was edited in two places. The mockup is the Design canvas "Subtok on your phone".

**First job on the owner's PC (RTX 4070 Super):** build, run, and import a song. Check in `%LOCALAPPDATA%\Subtok\log.txt` that the graphics card is really used: a line "graphics card failed..." means it fell back to the processor. Splitting uses DirectML, listening uses CUDA. Neither has ever run on a real card.

## How it is made
One process: a small axum server on 127.0.0.1:47831 plus a WebView2 window (tao + wry) that shows `ui/`. The same server becomes the web version. No JavaScript build step or framework: `ui/app.js` is plain JavaScript.

| File | Job |
|---|---|
| `src/app.rs` | songs on disk, the job steps, import and redo |
| `src/setup.rs` | pinned downloads with size and SHA-256, resume |
| `src/audio.rs`, `beat.rs`, `split.rs` | decoding, BPM, vocal splitting (Kim_Vocal_2, ONNX) |
| `src/whisper.rs` | runs whisper-cli and reads its JSON |
| `src/lyrics.rs` | LRCLIB search, LRC reading |
| `src/align.rs` | matches lyrics to heard words, then CTC forced alignment for word times |
| `ui/render.js` | draws one moment of the video on a canvas; preview and export share it, so change looks only here |
| `src/clips.rs` | the clip library, video sites, yt-dlp |
| `src/same.rs` | recognises the same recording, also a part of it |
| `src/export.rs`, `fonts.rs` | feeds pictures from the window to ffmpeg, lists installed fonts |
| `src/web.rs` | homelab only: the code and device keys, the hidden Chromium that draws exports, the saved videos |
| `src/server.rs`, `window.rs` | API with a Host and `x-lyric` header guard, the window |

Things that were hard to find out:
- The timing model (Omnilingual ASR CTC) wants the raw 16 kHz sound. Normalising it gives empty output. Token 0 is blank, 4 is space.
- whisper-cli gets relative paths with the data folder as working folder, so odd letters in the user name can't break it.
- `-mc 0` for whisper stops it from repeating lines in songs.
- `render.js` must give the same picture for the same time: no `Math.random`, no clock.
- Clips: every video gets a light `preview.webm` for the editor. The export reads exact pictures from the original through `/api/clips/item/{id}/frames` (JPEGs in a row) and never uses a `<video>` element.
- `view.clips` is a list of `{id, b, off, tr}`: length in beats, start inside the video, own transition. It starts on the last beat before the video starts and repeats when it is too short. `view.footage` is one video from start to end.
- TikTok hashtags: yt-dlp can't list them, so `window.rs` opens the real page in a second WebView2 window and `ui/tiktok-list.js` reads the video links there. Messages from it are untrusted (`clips::tag_found` checks everything). If TikTok asks for a check or a sign-in, the user does that in the window; never automate it. If the list stays empty, TikTok probably changed its page. `SUBTOK_TIKTOK` puts a stand-in page there for tests.
- A song keeps its look in `view` (style, looks, shape, bg, pulse, trim, clips, footage, every, cut, grade) and word effects in the words (`fx`, `n`, `sp`, `c`, `z`). Saved styles are in the settings.
- Phone layout: `PHONE` in `ui/app.js` switches `buildPhone` and `drawPhone` on. They show the same cards as the PC, one part at a time (`PARTS`), so add a new card in both places. Full screen is only the class `big`.
- On the homelab, `web::make` opens `/?make=<song>` in a hidden Chromium. That page uses the same `record()` as the PC. The owner's homelab is an i5-7260U (2 cores, 16 GB) behind Tailscale. Hashtag search needs the Windows window, so the website hides it.
- The .exe needs the manifest in `res/` (common controls v6), or it may not start.
- `SUBTOK_DATA`, `SUBTOK_LYRICS` and `SUBTOK_MIRROR` change the data folder, lyrics site and download place for tests, and `SUBTOK_VIDEOS` the folder for videos. `SUBTOK_FIND` replaces the video sites. `SUBTOK_DEBUG_PORT` opens a port that lets the test drive the window. `--no-window` starts only the server.

## Tests
`cargo test` for the logic. `tests/windows.py` drives the real window; GitHub Actions runs it on every push. Put `[accurate]` in a commit message to test the 3 GB model too. Never commit songs, lyrics or models.

## Decisions for the design
**Layout:** five tabs on PC and phone: Lyrics, Style, Effects, Clips, Video. Grey is the main colour, never blue; the user picks another in Settings. Settings is a popup. "Cinema" (dark, around #3d0d32) may become an optional theme later.

**Text (part 2)**
- Brat style: Arial Narrow (else Arimo squeezed to 0.82), small letters, justified, slight blur, words appear one by one. Words per screen and lines are set by the user.
- More styles, such as movie subtitle. No "scatter" style: it was removed on purpose.
- Installed fonts in a dropdown that previews each font; size, outline, letter spacing, alignment (left, centre, right, justify), letter case (as typed, ABC, abc, Abc), glow, shadow. Colours use a colour picker.
- Saved styles that can also be removed. How words appear and disappear, and how long.
- Effects on the whole text or single words: Pixelated, Compressed (like heavy JPEG damage), Blurry, Flicker (very fast, with a speed slider), Stretch (taller, loses its shape). Colour and size per word. An icon on the timeline shows words with effects.
- Fast words: fade in and fade out share the time on screen, or the word never becomes visible. If words get too big, shrink the whole screen of text, so words never move to another screen.
- Beat effects, TikTok safe area guide, moving the text on the video, picking part of the song.

**Export (part 2):** frame rate and resolution are choices. Text only: transparent MOV or green MP4.

**Clips (part 3)**
- Search by theme on Pixabay and Coverr. No Pexels. The user's own videos too. Clips switch on the beat; change length, add, remove, replace.
- Transitions per clip or for all: cut, fade, black, slide, zoom, blur. Camera looks: Handheld and VHS with optional date. Typical searches: rainy night, night walk, VHS party.
- TikTok downloads only from creators who allow reuse (idea: yt-dlp, see github.com/Dinoosauro/tiktok-to-ytdlp). Keep a list of downloaded clips and never download one twice.
- A video can be imported instead of a song. If its sound matches a song that was already edited, ask whether to bring over lyrics, timing and style.

**Web and phone (part 4)**
- Docker on the homelab, project sync with old versions, and a question when a project was edited in two places.
- Windows fonts may not be copied to the web server. Missing font: search and download a free one, wait for the PC, upload, or pick another.
- The phone version is its own layout with five bottom tabs, not a squeezed PC page.
