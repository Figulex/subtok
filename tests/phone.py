"""Uses the homelab version like someone on a phone would, from a new start to a saved video.

python tests/phone.py http://127.0.0.1:47831 code out-folder
"""
import sys, time, urllib.request
from pathlib import Path
import soundfile as sf
from playwright.sync_api import sync_playwright

URL, CODE, OUT = sys.argv[1].rstrip("/"), sys.argv[2], Path(sys.argv[3])
OUT.mkdir(parents=True, exist_ok=True)
# Karissa Hobbs, "Let's Go Fishin'", CC BY-NC-SA 4.0. Only downloaded for the test.
urllib.request.urlretrieve("https://raw.githubusercontent.com/librosa/data/main/audio/Karissa_Hobbs_-_Lets_Go_Fishin.hq.ogg", OUT / "song.ogg")
x, sr = sf.read(OUT / "song.ogg")
SONG = OUT / "Karissa Hobbs - Lets Go Fishin.wav"
sf.write(SONG, x[10 * sr:29 * sr], sr)
bad = 0


def check(name, ok, note=""):
    global bad
    bad += not ok
    print("PASS " if ok else "FAIL ", name, f"({note})" if note != "" else "", flush=True)


with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, accept_downloads=True)
    g = c.new_page()
    g.set_default_timeout(30000)
    errors = []
    g.on("pageerror", lambda e: errors.append(str(e)))
    check("nobody gets in without the code", [c.request.get(URL + u).status for u in ("/api/state", "/api/videos", "/app.js")] == [403] * 3)
    g.goto(URL)
    g.fill("input", CODE)
    g.click("button")
    try:
        t = time.time()
        g.locator(".choice", has_text="Quick").tap()
        g.get_by_role("button", name="Download", exact=True).tap()
        g.get_by_text("Drop a song here").wait_for(timeout=1500000)
        check("the models download", True, f"{time.time() - t:.0f} s")
        t = time.time()
        g.set_input_files("input[type=file]", str(SONG))
        g.get_by_role("button", name="None of these, listen instead").tap()
        g.locator(".list .w").first.wait_for(timeout=1500000)
        heard = " ".join(g.locator(".list .w").all_inner_texts()).lower()
        check("the song is heard", sum(w in heard for w in ("baby", "beautiful", "day", "sweet", "darling")) >= 4, f"{g.locator('.list .w').count()} words, {time.time() - t:.0f} s")
        g.screenshot(path=OUT / "words.png")
        for tab in ("Style", "Effects", "Clips", "Video"):
            g.locator(".rail button", has_text=tab).tap()
            g.wait_for_timeout(300)
            g.screenshot(path=OUT / f"{tab}.png")
        g.get_by_role("button", name="Full screen").tap()
        check("full screen hides the tools", not g.locator(".rail").is_visible())
        g.get_by_role("button", name="Leave full screen").tap()
        t = time.time()
        g.get_by_role("button", name="Export", exact=True).tap()
        g.get_by_role("button", name="720p", exact=True).tap()
        g.get_by_role("button", name="Make the video").tap()
        g.get_by_text("You can close this page").wait_for()
        g.close()
        g = c.new_page()
        g.goto(URL)
        g.get_by_role("button", name="Saved videos").tap()
        g.locator(".video").first.wait_for(timeout=1500000)
        took = time.time() - t
        with g.expect_download() as d:
            g.get_by_role("button", name="Save", exact=True).tap()
        d.value.save_as(OUT / "video.mp4")
        check("a video is made while the page is closed", (OUT / "video.mp4").stat().st_size > 100000, f"{(OUT / 'video.mp4').stat().st_size / 1e6:.1f} MB, {took:.0f} s")
    except Exception as e:
        g.screenshot(path=OUT / "stopped.png")
        check("the test ran to the end", False, str(e)[:600])
        print(g.locator("body").inner_text()[:800])
    check("no errors on the page", not errors, errors[:3] or "")
    b.close()
sys.exit(bool(bad))
