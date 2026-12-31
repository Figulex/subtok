"""Drives the real Subtok window on Windows, like a user would.

python tests/windows.py path/to/Subtok.exe out-folder [--accurate]
Needs: pip install playwright pillow soundfile
"""
import base64, http.server, json, os, re, subprocess, sys, threading, time, traceback, urllib.request
from pathlib import Path

EXE, OUT, ACCURATE = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), "--accurate" in sys.argv
API = "http://127.0.0.1:47831/api/"
# Karissa Hobbs, "Let's Go Fishin'", CC BY-NC-SA 4.0. Only downloaded for the test.
SONG = "https://raw.githubusercontent.com/librosa/data/main/audio/Karissa_Hobbs_-_Lets_Go_Fishin.hq.ogg"
EXPECT = {"baby", "beautiful", "day", "call", "work", "sweet", "darling", "time", "hands", "spend", "little", "man"}
OUT.mkdir(parents=True, exist_ok=True)
results = []


# A stand-in for TikTok's hashtag page, built like the real one: more videos appear at the end of the page.
PAGE = '''<!doctype html><title>#rainynight</title><h1>#rainynight</h1><div id="g"></div><script>
let n = 0; const add = () => { for (let k = 0; k < 6; k++, n++) { const u = `https://www.tiktok.com/@maker.${n}/video/77000000000000000${10 + n}`;
document.querySelector('#g').insertAdjacentHTML('beforeend', `<div style="height:300px"><a href="${u}"><img width="150" height="200" src="/pic.png" alt="Rain ${n} #rain created by Maker with a song"><div><a href="/@maker.${n}">Maker</a></div></a><a href="${u}">Rain ${n} <strong>#rain</strong></a></div>`); } };
setTimeout(add, 800); addEventListener('scroll', () => { if (n === 6 && scrollY + innerHeight > document.documentElement.scrollHeight - 50) add(); });
</script>'''


class Site(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        ok = self.path == "/tag/rainynight"
        pic = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
        body = PAGE.encode() if ok else pic
        self.send_response(200)
        self.send_header("content-type", "text/html" if ok else "image/png")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def check(name, ok, note=""):
    results.append((name, bool(ok), str(note)))
    print(("PASS  " if ok else "FAIL  ") + name + (f"  ({note})" if note != "" else ""), flush=True)


def api(path):
    with urllib.request.urlopen(API + path, timeout=60) as r:
        return json.load(r)


def grab(name):
    try:
        from PIL import ImageGrab
        ImageGrab.grab().save(OUT / f"{name}-desktop.png")
    except Exception as e:
        print("no desktop picture:", e)


def show(name):
    """Prints a small desktop picture into the log, for when the screenshots can't be downloaded."""
    import base64, io
    try:
        from PIL import ImageGrab
        im = ImageGrab.grab().convert("RGB")
        im.thumbnail((900, 700))
        b = io.BytesIO()
        im.save(b, "JPEG", quality=45)
        print(f"PICTURE {name} {base64.b64encode(b.getvalue()).decode()}", flush=True)
    except Exception as e:
        print("no picture:", e)


def explain():
    for u in ("http://127.0.0.1:9333/json/version", "http://127.0.0.1:9333/json/list", API + "ping"):
        try:
            print(u, urllib.request.urlopen(u, timeout=5).read().decode()[:1500])
        except Exception as e:
            print(u, repr(e))
    ps = "Get-CimInstance Win32_Process | ? { $_.Name -match 'subtok|msedgewebview2' } | select ProcessId,Name,CommandLine | fl; Get-Process | ? MainWindowTitle | select Name,MainWindowTitle | fl"
    print(subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True).stdout[:6000])


def make_song():
    import soundfile as sf
    raw = OUT / "song.ogg"
    urllib.request.urlretrieve(SONG, raw)
    x, sr = sf.read(raw)
    wav = OUT / "Karissa Hobbs - Lets Go Fishin.wav"
    sf.write(wav, x[10 * sr:29 * sr], sr)
    return wav


def words_heard(song):
    heard = {re.sub(r"\W", "", w["t"].lower()) for w in song["words"]}
    return len(EXPECT & heard)


def main():
    from playwright.sync_api import sync_playwright
    song = make_song()
    data = OUT / "data ü"
    site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    env = {**os.environ, "SUBTOK_DATA": str(data), "SUBTOK_TIKTOK": f"http://127.0.0.1:{site.server_port}", "SUBTOK_DEBUG_PORT": "9333", "SUBTOK_VIDEOS": str(OUT / "videos ü")}
    app = subprocess.Popen([str(EXE)], env=env)
    try:
        with sync_playwright() as p:
            page, why = None, None
            for _ in range(60):
                time.sleep(1)
                try:
                    b = p.chromium.connect_over_cdp("http://127.0.0.1:9333")
                    page = next(q for c in b.contexts for q in c.pages if "47831" in q.url)
                    break
                except Exception as e:
                    why = e
                    if app.poll() is not None:
                        break
            check("the window opens", page is not None, "" if page else f"exit code {app.poll()}")
            grab("1-start")
            if not page:
                print("last error:", repr(why)[:600])
                explain()
                show("start")
                return
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.wait_for_selector(".choice", timeout=30000)
            page.screenshot(path=OUT / "1-setup.png")

            t = time.time()
            page.locator(".choice", has_text="Quick").click()
            page.get_by_role("button", name="Download", exact=True).click()
            page.wait_for_selector(".empty", timeout=1500000)
            check("the Quick download", api("state")["ready"], f"{time.time() - t:.0f} s")

            t = time.time()
            page.set_input_files("input[type=file]", str(song))
            page.wait_for_selector(".dialog .hit, .dialog .hits p:not(:text('Looking...'))", timeout=60000)
            time.sleep(1)
            check("lyrics popup answers", True, f"{page.locator('.dialog .hit').count()} results")
            page.get_by_role("button", name="None of these, listen instead").click()
            time.sleep(3)
            page.screenshot(path=OUT / "2-busy.png")
            page.wait_for_selector(".editor .w", timeout=1200000)
            sid = api("state")["songs"][0]["id"]
            s = api("songs/" + sid)
            check("import with the Quick model", len(s["words"]) > 15, f"{len(s['words'])} words, {s['bpm']} BPM, {time.time() - t:.0f} s")
            check("the Quick model hears the right words", words_heard(s) >= 8, f"{words_heard(s)} of {len(EXPECT)}")
            check("words are in order", all(a["s"] < b["s"] for a, b in zip(s["words"], s["words"][1:])))

            page.keyboard.press("Space")
            time.sleep(4)
            now = page.evaluate("document.querySelector('#audio').currentTime")
            page.screenshot(path=OUT / "3-editor.png")
            grab("3-editor")
            page.keyboard.press("Space")
            check("the song plays", now > 2, f"{now:.1f} s")

            n = len(s["words"])
            page.get_by_role("button", name="Delete", exact=True).click()
            time.sleep(0.8)
            less = len(api("songs/" + sid)["words"])
            page.get_by_role("button", name="Undo", exact=True).click()
            time.sleep(0.8)
            check("delete and undo are saved", less == n - 1 and len(api("songs/" + sid)["words"]) == n)

            ff = next(data.rglob("ffmpeg.exe"))
            films = []
            for name, src in (("bars", "testsrc2=s=1280x720:r=30:d=6"), ("tall", "mandelbrot=s=540x960:r=24")):
                films.append(OUT / f"{name}.mp4")
                subprocess.run([str(ff), "-v", "error", "-y", "-f", "lavfi", "-i", src, "-t", "6", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(films[-1])], check=True)
            t = time.time()
            page.locator(".rail button", has_text="Clips").click()
            page.set_input_files('input[accept^="video"]', [str(f) for f in films])
            page.locator(".vt.on").nth(1).wait_for(timeout=120000)
            page.get_by_role("button", name="Fill the video with these 2").click()
            page.get_by_role("button", name="Fade", exact=True).click()
            time.sleep(2)
            page.locator(".rail button", has_text="Video").click()
            page.locator('input[aria-label="VHS"]').fill("60")
            page.evaluate("document.querySelector('#audio').currentTime = 3")
            time.sleep(1.5)
            page.screenshot(path=OUT / "5-clips.png")
            seen = page.evaluate("(() => { const c = document.querySelector('.stage canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, 40).data; let m = 0; for (let i = 0; i < d.length; i += 4) m = Math.max(m, d[i], d[i + 1], d[i + 2]); return m })()")
            time.sleep(0.6)
            view = api("songs/" + sid)["view"]
            check("clips play behind the words", len(view["clips"]) > 3 and seen > 60, f"{len(view['clips'])} clips, {time.time() - t:.0f} s")
            page.locator(".rail button", has_text="Clips").click()
            page.get_by_role("button", name="TikTok", exact=True).click()
            page.get_by_role("button", name="Download yt-dlp").click()
            page.locator('input[aria-label="Hashtag"]').wait_for(timeout=180000)
            check("the TikTok helper downloads", api("state")["tiktok"])
            page.get_by_text("allow others to use them").click()
            page.locator('input[aria-label="Hashtag"]').fill("#Rainy Night")
            page.get_by_role("button", name="Find", exact=True).click()
            try:
                page.get_by_text("#rainynight: 6 videos").wait_for(timeout=40000)
                grab("6-hashtag")
                page.screenshot(path=OUT / "6-hashtag.png")
                page.get_by_role("button", name="Show more").click()
                page.get_by_text("#rainynight: 12 videos").wait_for(timeout=20000)
                page.get_by_role("button", name="Close the TikTok window").click()
                page.get_by_text("The TikTok window is closed").wait_for(timeout=10000)
                check("the hashtag window lists videos", True)
            except Exception as e:
                grab("6-hashtag")
                show("hashtag")
                check("the hashtag window lists videos", False, f"{api('clips/hashtag')} {str(e)[:200]}")
            try:  # TikTok often blocks test machines, so this doesn't count
                hits = api("clips/tiktok?who=tiktok")
                print("INFO  TikTok list:", len(hits), "videos")
                req = urllib.request.Request(API + "clips/take", data=json.dumps({"keys": [hits[-1]["key"]]}).encode(), headers={"x-lyric": "1", "content-type": "application/json"})
                urllib.request.urlopen(req).read()
                for _ in range(90):
                    time.sleep(1)
                    c = api("clips")
                    if not any(not b["error"] for b in c["busy"]):
                        break
                got = [i for i in c["items"] if i["key"] == hits[-1]["key"]]
                print("INFO  TikTok download:", f"{got[0]['dur']} s of video" if got else c["busy"])
            except Exception as e:
                print("INFO  TikTok list:", getattr(e, "read", lambda: e)())

            fonts = api("fonts")
            check("installed fonts are found", "Arial" in fonts and len(fonts) > 20, f"{len(fonts)} fonts, Arial Narrow: {'Arial Narrow' in fonts}")
            for style in ("karaoke", "glitch", "brat style"):
                page.locator(".rail button", has_text="Style").click()
                page.locator(".st", has_text=style).first.click()
                page.evaluate("document.querySelector('#audio').currentTime = 3")
                time.sleep(0.5)
                page.screenshot(path=OUT / f"4-{style}.png")
            page.evaluate("document.querySelector('#audio').currentTime = 6")
            time.sleep(0.2)
            page.get_by_role("button", name="End here", exact=True).click()
            for kind, back, codec in (("Full video", None, b"avc1"), ("Text only", "Transparent", b"ap4h")):
                t = time.time()
                page.get_by_role("button", name="Export video", exact=True).click()
                page.get_by_role("button", name=kind, exact=True).click()
                if back:
                    page.get_by_role("button", name=back, exact=True).click()
                page.locator(".dialog .go").click()
                page.wait_for_selector("text=Your video is saved.", timeout=400000)
                f = Path(page.locator(".dialog p").inner_text())
                d = f.read_bytes() if f.exists() else b""
                check(f"export: {kind}", codec in d and (back or b"mp4a" in d), f"{f.name}, {len(d) / 1e6:.1f} MB, {time.time() - t:.0f} s for 6 s of video")
                page.locator(".dialog").get_by_role("button", name="Close").click()
            page.locator(".rail button", has_text="Lyrics").click()

            try:
                hits = api("search?title=Yesterday&artist=The%20Beatles&duration=125")
                check("the real lyrics site", len(hits) > 0, f"{len(hits)} results, {sum(h['timed'] for h in hits)} with line times")
            except Exception as e:
                check("the real lyrics site", False, getattr(e, "read", lambda: e)())

            if ACCURATE:
                t = time.time()
                page.get_by_role("button", name="‹ My songs").click()
                page.get_by_role("button", name="Settings", exact=True).click()
                page.get_by_role("button", name="Change", exact=True).click()
                page.locator(".choice", has_text="Accurate").click()
                page.get_by_role("button", name="Download", exact=True).click()
                page.wait_for_selector(".song", timeout=2400000)
                check("the Accurate download", api("state")["settings"]["model"] == "accurate", f"{time.time() - t:.0f} s")
                t = time.time()
                page.locator(".song .open").first.click()
                page.wait_for_selector(".w")
                page.get_by_role("button", name="Listen again").first.click()
                page.locator(".go", has_text="Listen again").click()
                page.wait_for_selector(".jobline", timeout=20000)
                page.wait_for_selector(".editor .w", timeout=2400000)
                time.sleep(1)
                s = api("songs/" + sid)
                check("the Accurate model hears the right words", words_heard(s) >= 8, f"{words_heard(s)} of {len(EXPECT)}, {len(s['words'])} words, {time.time() - t:.0f} s")
                page.screenshot(path=OUT / "4-accurate.png")

            again = subprocess.run([str(EXE)], env=env, timeout=30)
            check("opening it twice shows the first window", again.returncode == 0 and app.poll() is None)
            check("no errors on the page", not errors, errors[:3] or "")
        subprocess.run(["taskkill", "/PID", str(app.pid)], capture_output=True)
        try:
            app.wait(20)
            check("the window closes cleanly", app.returncode == 0, app.returncode)
        except subprocess.TimeoutExpired:
            check("the window closes cleanly", False, "still running")
    finally:
        if app.poll() is None:
            grab("9-end")
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(app.pid)], capture_output=True)
        log = data / "log.txt"
        if log.exists():
            print("--- log.txt\n" + log.read_text("utf8", "replace"))


try:
    main()
except Exception:
    traceback.print_exc()
    show("error")
    grab("9-error")
    check("the test ran to the end", False, "see above")
bad = [r for r in results if not r[1]]
table = "| Test | Result | Note |\n|---|---|---|\n" + "\n".join(f"| {n} | {'pass' if ok else '**FAIL**'} | {note} |" for n, ok, note in results)
if os.environ.get("GITHUB_STEP_SUMMARY"):
    Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a", encoding="utf8").write(table + "\n")
print(f"\n{len(results) - len(bad)} of {len(results)} passed")
sys.exit(bool(bad))
