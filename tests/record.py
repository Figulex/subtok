"""Records the screen while the real Subtok searches TikTok, with a real mouse.

python tests/record.py path/to/Subtok.exe out-folder "#hashtag" (or "@creator")
It never answers a sign-in or a human check: then it stops and says so.
"""
import base64, ctypes, json, os, subprocess, sys, time, traceback, urllib.request
from ctypes import wintypes
from pathlib import Path

EXE, OUT, TAG = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), sys.argv[3]
CREATOR = TAG.startswith("@")
TAG = TAG.lstrip("#@")
API = "http://127.0.0.1:47831/api/"
SONG = "https://raw.githubusercontent.com/librosa/data/main/audio/Karissa_Hobbs_-_Lets_Go_Fishin.hq.ogg"
OUT.mkdir(parents=True, exist_ok=True)
U = ctypes.windll.user32
U.SetProcessDPIAware()


def api(path, body=None):
    r = urllib.request.Request(API + path, data=None if body is None else json.dumps(body).encode(), headers={"x-lyric": "1", "content-type": "application/json"})
    with urllib.request.urlopen(r, timeout=300) as f:
        return json.load(f)


def picture(name):
    from PIL import ImageGrab
    im = ImageGrab.grab().convert("RGB")
    im.save(OUT / f"{name}.jpg", quality=70)


def move(x, y, secs=0.7):
    p = wintypes.POINT()
    U.GetCursorPos(ctypes.byref(p))
    n = int(secs * 60)
    for i in range(1, n + 1):
        k = i / n
        k = k * k * (3 - 2 * k)
        U.SetCursorPos(round(p.x + (x - p.x) * k), round(p.y + (y - p.y) * k))
        time.sleep(1 / 60)


def tap(page, loc):
    loc.wait_for(timeout=30000)
    loc.scroll_into_view_if_needed()
    time.sleep(0.4)
    b, r = loc.bounding_box(), page.evaluate("devicePixelRatio")
    o = wintypes.POINT(0, 0)
    U.ClientToScreen(U.FindWindowW(None, "Subtok"), ctypes.byref(o))
    move(round(o.x + (b["x"] + b["width"] / 2) * r), round(o.y + (b["y"] + b["height"] / 2) * r))
    time.sleep(0.2)
    U.mouse_event(2, 0, 0, 0, 0)
    time.sleep(0.06)
    U.mouse_event(4, 0, 0, 0, 0)
    time.sleep(0.5)


def main():
    import soundfile as sf
    from playwright.sync_api import sync_playwright
    raw, wav, data = OUT / "song.ogg", OUT / "Karissa Hobbs - Lets Go Fishin.wav", OUT / "data"
    urllib.request.urlretrieve(SONG, raw)
    x, sr = sf.read(raw)
    sf.write(wav, x[10 * sr:29 * sr], sr)
    app = subprocess.Popen([str(EXE)], env={**os.environ, "SUBTOK_DATA": str(data), "SUBTOK_DEBUG_PORT": "9333", "SUBTOK_VIDEOS": str(OUT / "videos")})
    rec = None
    try:
        with sync_playwright() as p:
            page = None
            for _ in range(60):
                time.sleep(1)
                try:
                    b = p.chromium.connect_over_cdp("http://127.0.0.1:9333")
                    page = next(q for c in b.contexts for q in c.pages if "47831" in q.url)
                    break
                except Exception:
                    pass
            page.locator(".choice", has_text="Quick").click(timeout=30000)
            page.get_by_role("button", name="Download", exact=True).click()
            page.wait_for_selector(".empty", timeout=1500000)
            page.set_input_files("input[type=file]", str(wav))
            page.wait_for_selector(".dialog .hit, .dialog .hits p:not(:text('Looking...'))", timeout=60000)
            page.get_by_role("button", name="None of these, listen instead").click()
            page.wait_for_selector(".editor .w", timeout=1200000)
            api("clips/tiktok", {})
            page.reload()
            page.locator(".song .open").first.click(timeout=30000)
            page.wait_for_selector(".editor .w")
            U.ShowWindow(U.FindWindowW(None, "Subtok"), 3)
            time.sleep(1.5)
            ff = next(data.rglob("ffmpeg.exe"))
            log = open(OUT / "ffmpeg.txt", "w")
            rec = subprocess.Popen([str(ff), "-y", "-f", "gdigrab", "-framerate", "20", "-i", "desktop", "-vf", "crop=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "25", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(OUT / "recording.mp4")], stdin=subprocess.PIPE, stdout=log, stderr=log)
            began = time.time()
            time.sleep(2)
            tap(page, page.locator(".rail button", has_text="Clips"))
            tap(page, page.get_by_role("button", name="TikTok", exact=True))
            tap(page, page.get_by_text("allow others to use them"))
            if CREATOR:
                tap(page, page.get_by_role("button", name="Creator", exact=True))
            box = page.locator('input[aria-label="TikTok creator\'s name"]' if CREATOR else 'input[aria-label="Hashtag"]')
            tap(page, box)
            box.press_sequentially(("@" if CREATOR else "#") + TAG, delay=130)
            time.sleep(0.4)
            t, hits = time.time(), []
            if CREATOR:
                with page.expect_response(lambda r: "clips/tiktok?" in r.url, timeout=90000) as r:
                    tap(page, page.get_by_role("button", name="List videos"))
                hits = r.value.json() if r.value.ok else []
                if not hits:
                    print("INFO  answer:", r.value.text()[:300])
            else:
                tap(page, page.get_by_role("button", name="Find", exact=True))
                while time.time() - t < 45 and not hits:
                    time.sleep(0.5)
                    hits = api("clips/hashtag")["hits"]
            print("INFO  videos in the list:", len(hits), f"after {time.time() - t:.0f} s", flush=True)
            if not hits:
                time.sleep(2)
                picture("no-list")
                print("STOP  TikTok showed no list. See the picture.")
                return
            time.sleep(3)
            tiles, start = page.locator(".vids .vt > button:first-child"), time.time()
            print("INFO  times:", "clicking at", round(start - began, 1), flush=True)
            have = lambda: {i["key"] for i in api("clips")["items"]}
            nxt = 0
            while len(have()) < 3 and nxt < min(8, len(hits)):
                for n in range(nxt, min(nxt + 3 - len(have()), len(hits))):
                    tap(page, tiles.nth(n))
                    print("INFO  click", n, hits[n]["name"][:60], "|", hits[n]["dur"] if "dur" in hits[n] else "", round(time.time() - began, 1), flush=True)
                    nxt = n + 1
                t = time.time()
                while time.time() - t < 240 and any(not q["error"] for q in api("clips")["busy"]):
                    time.sleep(0.4)
                print("INFO  ready:", len(have()), [q["error"] for q in api("clips")["busy"]], round(time.time() - began, 1), flush=True)
            time.sleep(1.5)
            for m in range(tiles.count()):
                v = page.locator(".vids .vt").nth(m)
                if v.locator(".mark").count() and "on" not in (v.get_attribute("class") or "").split():
                    tap(page, v.locator("button").first)
            tap(page, page.get_by_role("button", name="Fill the video with"))
            time.sleep(1.5)
            tap(page, page.get_by_role("button", name="Play", exact=True))
            time.sleep(14)
            picture("end")
    finally:
        if rec:
            try:
                rec.communicate(b"q", timeout=60)
            except Exception:
                rec.kill()
        if app.poll() is None:
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(app.pid)], capture_output=True)


try:
    main()
except Exception:
    traceback.print_exc()
    picture("error")
for f in sorted(OUT.glob("*.jpg")) + [OUT / "recording.mp4"]:
    if f.exists():
        d = base64.b64encode(f.read_bytes()).decode()
        print("INFO  file", f.name, f.stat().st_size)
        for i in range(0, len(d), 60000):
            print(f"FILE {f.name} {d[i:i + 60000]}", flush=True)
