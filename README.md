# Subtok

Turns a song into a word-by-word lyric video. Windows desktop app, written in Rust.

Parts 1 to 3 of 4: add a song or a video, get the BPM and the lyrics, fix the words and their timing, choose a style and effects, put videos behind the words, and save the result. The web and phone version comes in part 4.

## Start (Windows 10 or 11)
1. Download `Subtok-Windows` from the newest green run under Actions, and unzip it.
2. Open `Subtok.exe`.
3. Choose a speech model and press Download (once: about 4.1 GB for Accurate with an NVIDIA card, about 1.5 GB for Quick).

Saved videos are in `Videos\Subtok`. Songs, models and `log.txt` are in `%LOCALAPPDATA%\Subtok`. Everything runs on this PC. A lyrics search only sends the title and artist to lrclib.net. A video search only sends your search words and your own key to Pixabay or Coverr. A TikTok hashtag search opens the real TikTok page in a second window, so TikTok sees that visit like in a browser. Only use TikTok videos of creators who allow it.

## Keys in the editor
Space: play or pause. Left and right: previous and next word. Comma and dot: move the word 0.02 s. Enter: this word is correct. Ctrl+Z and Ctrl+Y: undo and redo.

## Build it yourself
`cargo build --release` in the source folder (Rust with the Visual Studio C++ tools). The program is then `target/release/subtok.exe`.
`--no-window` starts only the server, on http://127.0.0.1:47831.

## What it is built on
whisper.cpp (listening), Kim_Vocal_2 by the UVR community (vocal splitting), Omnilingual ASR by Meta (word timing), ONNX Runtime with DirectML, LRCLIB (lyrics), Pixabay and Coverr (videos, with your own free key), yt-dlp (TikTok videos), FFmpeg by the FFmpeg project, build by gyan.dev, GPL (saving videos), Archivo, Arimo, Anton and Courier Prime (fonts, SIL Open Font License, see `licenses`).

## On your homelab
Subtok also runs as a website for your phone, in Docker. Use it at home or through a private network such as Tailscale. Don't open it to the internet.

1. Copy [`compose.yaml`](compose.yaml) to your server and change the code in it.
2. Run `docker compose up -d`. The first time takes a while: it builds the program.
3. Open `http://your-server:47831` on your phone, type your code and pick the "Quick" speech model.

Songs, models and videos are in the volume `subtok`. To update: `docker compose build --pull --no-cache && docker compose up -d`. For saving straight to Photos on an iPhone, the address has to start with https, for example with `tailscale serve --bg 47831`.
