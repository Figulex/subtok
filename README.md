# Subtok

Turns a song into a word-by-word lyric video. Windows desktop app, written in Rust.

Parts 1 and 2 of 4: add a song, get the BPM and the lyrics, fix the words and their timing, choose a style and effects, and save the video. Background videos come in part 3.

## Start (Windows 10 or 11)
1. Download `Subtok-Windows` from the newest green run under Actions, and unzip it.
2. Open `Subtok.exe`.
3. Choose a speech model and press Download (once: about 4.1 GB for Accurate with an NVIDIA card, about 1.5 GB for Quick).

Saved videos are in `Videos\Subtok`. Songs, models and `log.txt` are in `%LOCALAPPDATA%\Subtok`. Everything runs on this PC. A lyrics search only sends the title and artist to lrclib.net.

## Keys in the editor
Space: play or pause. Left and right: previous and next word. Comma and dot: move the word 0.02 s. Enter: this word is correct. Ctrl+Z and Ctrl+Y: undo and redo.

## Build it yourself
`cargo build --release` in the source folder (Rust with the Visual Studio C++ tools). The program is then `target/release/subtok.exe`.
`--no-window` starts only the server, on http://127.0.0.1:47831.

## What it is built on
whisper.cpp (listening), Kim_Vocal_2 by the UVR community (vocal splitting), Omnilingual ASR by Meta (word timing), ONNX Runtime with DirectML, LRCLIB (lyrics), FFmpeg by the FFmpeg project, build by gyan.dev, GPL (saving videos), Archivo, Arimo, Anton and Courier Prime (fonts, SIL Open Font License, see `licenses`).
