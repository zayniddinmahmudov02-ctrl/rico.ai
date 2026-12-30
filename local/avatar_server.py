"""Rico AI taqdimotchi serveri — shu kompyuterda (zaxira model).

Model: ampixa/talkinghead (Apache-2.0; Ditto va LivePortrait asosida). Videokartada DirectML bilan ishlaydi.
Bulut modelidan soddaroq: asosan lab, ko'z va bosh harakatlanadi, yelka va gavda qimirlamaydi.
Rasm ham, ovoz ham kompyuterdan chiqmaydi.

Ilovadagi src/avatar/model.ts protokoli, faqat 127.0.0.1 da, "Authorization: Bearer <kalit>" bilan:
    GET  /v1/ping        -> {ok, name, maxSeconds}
    POST /v1/jobs        multipart: image, audio (WAV 16 kHz mono), seed, align -> {"id"}
    GET  /v1/jobs/{id}   202 tayyor emas, 200 video/mp4, 500 xato
    /v1/matte yo'q (404): ilova fonni brauzerda o'zi ajratadi.

Ishga tushirish: boshlash.bat (birinchi marta o'zi o'rnatadi).
"""
import hashlib
import hmac
import io
import json
import os
import queue
import random
import re
import secrets
import shutil
import threading
import traceback
import uuid
import wave
from collections import OrderedDict
from email.parser import BytesParser
from email.policy import HTTP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
os.environ.setdefault("AMPIXA_TH_CACHE", str(HERE / "weights"))
os.environ.setdefault("HF_HOME", str(HERE / "cache" / "hf"))
os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

PORT = int(os.environ.get("RICO_PORT", "8717"))
RENDERER = os.environ.get("RICO_RENDERER", "onnx-directml")
NAME = "Lokal (ampixa talkinghead)"
MAX_SECONDS = 8.2
MAX_IMAGE = 8_000_000
MAX_BODY = 10_000_000
KEEP = 40  # xotirada turadigan natijalar
FPS = 25
LIPS = [6, 12, 14, 17, 19, 20]  # modelning lab nuqtalari
ORIGIN = re.compile(r"https://([a-z0-9]+-)?rico-ai-video\.rico-video-creator\.workers\.dev|http://(localhost|127\.0\.0\.1):\d+")


def closing_weights(align, frames):
    """Har kadr uchun lab rasmdagi yopiq holatga qanchalik qaytarilishi (0..1): b, p, m va pauzalarda."""
    weights = [0.0] * frames
    for char, start, end in align:
        if char.lower() not in ("b", "p", "m"):
            continue
        first, last = round(start * FPS), round(end * FPS)
        for i in range(max(0, first - 1), min(frames, last + 2)):
            weights[i] = max(weights[i], 1.0 if first <= i <= last else 0.25)
    letters = [x for x in align if x[0].strip()]  # bo'shliqlar ham vaqtga ega
    if not letters:
        return weights
    # pauzalar: (oldingi harf tugashi, keyingi harf boshi); bosh va oxiridagi jimlik ham
    gaps = [(-1.0, letters[0][1])]
    gaps += [(a[2], b[1]) for a, b in zip(letters, letters[1:]) if b[1] - a[2] >= 0.2]
    gaps.append((letters[-1][2], frames / FPS + 1.0))
    for before, after in gaps:
        for i in range(max(0, int(before * FPS)), min(frames, int(after * FPS) + 2)):
            t = i / FPS
            ramp = (min(1.0, max(0.0, (t - before - 0.02) / 0.12))
                    * min(1.0, max(0.0, (after - 0.02 - t) / 0.12)))
            weights[i] = max(weights[i], ramp)
    return weights


class Engine:
    """Modelni yuklab turadi; bitta oqimdan chaqiriladi."""

    def __init__(self):
        from ampixa_talkinghead import Avatar
        from ampixa_talkinghead import avatar as avatar_module
        from ampixa_talkinghead.ops import motion_stitch

        self.Avatar = Avatar
        self.avatars = OrderedDict()  # rasm xeshi -> tayyor yuz
        self.shared = None  # yuklangan tarmoqlar va renderer: har yangi rasmda qayta yuklanmaydi
        self.align = []
        self.source_exp = None
        gestures, control = avatar_module.gesture_offsets, motion_stitch.ctrl_motion

        def gestures_with_closing(spec, n, fps=FPS):
            frames = gestures(spec, n, fps)
            for frame, weight in zip(frames, closing_weights(self.align, n)):
                if weight > 0:
                    frame["close"] = float(weight)
            return frames

        def control_with_closing(x_d_info, **kwargs):
            x = control(x_d_info, **kwargs)
            weight = kwargs.get("close", 0)
            if weight:
                exp = x["exp"].reshape(21, 3).copy()
                exp[LIPS] = (1 - weight) * exp[LIPS] + weight * self.source_exp[LIPS]
                x["exp"] = exp.reshape(1, 63).astype(x["exp"].dtype)
            return x

        avatar_module.gesture_offsets = gestures_with_closing
        motion_stitch.ctrl_motion = control_with_closing

    def avatar_for(self, image, folder):
        key = hashlib.sha256(image).hexdigest()
        found = self.avatars.get(key)
        if found:
            self.avatars.move_to_end(key)
            return found
        path = folder / ("kadr.png" if image[:4] == b"\x89PNG" else "kadr.jpg")
        path.write_bytes(image)
        avatar = self.Avatar(path, renderer=RENDERER, network_backend="onnx")
        avatar.kw["delta_eye_arr"] = avatar.kw["delta_eye_arr"] * 1.2  # ko'z to'liqroq yumilsin
        if self.shared:
            avatar._networks, avatar._render, avatar.backend = self.shared
        # modelning ~45 ms kechikishi: harakat bir kadr oldinga suriladi
        motion = avatar._motion_seq

        def earlier(features, emotion):
            sequence = motion(features, emotion)
            return list(sequence[1:]) + [sequence[-1]]

        avatar._motion_seq = earlier
        self.avatars[key] = avatar
        while len(self.avatars) > 4:
            self.avatars.popitem(last=False)
        return avatar

    def generate(self, image, audio, align, seed):
        folder = HERE / "cache" / "tmp" / uuid.uuid4().hex
        folder.mkdir(parents=True)
        try:
            avatar = self.avatar_for(image, folder)
            self.align = align
            self.source_exp = avatar.info["x_s_info_lst"][0]["exp"].reshape(21, 3).copy()
            # pirpirash: birinchisi ~1 s da, keyin har 3–6 s da (kadrlarda, 25 kadr/s)
            rng = random.Random(seed)
            avatar.kw["delta_eye_open_n"] = [rng.randint(20, 40), *(rng.randint(75, 150) for _ in range(6)), 20]
            (folder / "ovoz.wav").write_bytes(audio)
            out = folder / "video.mp4"
            avatar.speak(folder / "ovoz.wav", out, gestures="auto", seed=seed)
            self.shared = (avatar._networks, avatar._render, avatar.backend)
            return out.read_bytes()
        finally:
            shutil.rmtree(folder, ignore_errors=True)


jobs = OrderedDict()  # id -> None (navbatda) | bytes (video) | str (xato)
todo = queue.Queue()


def worker():
    engine = None
    while True:
        job_id, request = todo.get()
        try:
            engine = engine or Engine()
            jobs[job_id] = engine.generate(**request)
            print(f"tayyor: {job_id[:8]}")
        except Exception as error:
            traceback.print_exc()
            jobs[job_id] = ("Rasmda yuz topilmadi." if "no usable frontal face" in str(error)
                            else f"Lokal model xatosi: {type(error).__name__}")
        while len(jobs) > KEEP and next(iter(jobs.values())) is not None:
            jobs.popitem(last=False)


def load_key():
    path = HERE / "kalit.txt"
    if path.exists():
        key = path.read_text(encoding="utf-8").strip()
        if len(key) >= 20:
            return key
    key = secrets.token_urlsafe(32)
    path.write_text(key, encoding="utf-8")
    return key


KEY = ""


def parts(content_type, body):
    """multipart/form-data -> {nom: baytlar}"""
    message = BytesParser(policy=HTTP).parsebytes(b"Content-Type: " + content_type.encode("latin-1") + b"\r\n\r\n" + body)
    if not message.is_multipart():
        return {}
    return {part.get_param("name", header="content-disposition"): part.get_payload(decode=True)
            for part in message.iter_parts()}


def job_request(fields):
    """Tekshirilgan so'rov; yaroqsiz bo'lsa ValueError."""
    image = fields.get("image") or b""
    if len(image) > MAX_IMAGE or not (image[:8] == b"\x89PNG\r\n\x1a\n" or image[:3] == b"\xff\xd8\xff"):
        raise ValueError("rasm PNG yoki JPEG, 8 MB gacha bo'lsin")
    audio = fields.get("audio") or b""
    try:
        with wave.open(io.BytesIO(audio)) as w:
            if (w.getframerate(), w.getnchannels(), w.getsampwidth()) != (16000, 1, 2):
                raise ValueError
            seconds = w.getnframes() / 16000
    except (wave.Error, ValueError, EOFError):
        raise ValueError("ovoz WAV 16 kHz mono 16 bit bo'lsin") from None
    if not 0.2 <= seconds <= MAX_SECONDS:
        raise ValueError(f"ovoz bo'lagi 0.2..{MAX_SECONDS} s bo'lsin")
    align = []
    if fields.get("align"):
        raw = json.loads(fields["align"])
        if not isinstance(raw, list) or len(raw) > 2000:
            raise ValueError("align noto'g'ri")
        align = [(str(c)[:1], float(a), float(b)) for c, a, b in raw]
    return {"image": image, "audio": audio, "align": align, "seed": int(fields.get("seed") or 43) % 2**31}


class Handler(BaseHTTPRequestHandler):
    server_version = "RicoLocal"

    def log_message(self, *args):
        pass  # sarlavhalar (kalit) jurnalga tushmasin

    def reply(self, code, body=b"", kind="application/json"):
        if isinstance(body, dict):
            body = json.dumps(body).encode()
        self.send_response(code)
        origin = self.headers.get("Origin", "")
        if ORIGIN.fullmatch(origin):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        if self.command == "OPTIONS":
            self.send_header("Access-Control-Allow-Methods", "GET, POST")
            self.send_header("Access-Control-Allow-Headers", "authorization")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Max-Age", "86400")
        if body:
            self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        """Boshqa sayt nomi orqali (DNS rebinding) kelgan so'rov rad etiladi."""
        return self.headers.get("Host") in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")

    def authorized(self):
        return hmac.compare_digest(self.headers.get("Authorization", "").encode(), f"Bearer {KEY}".encode())

    def do_OPTIONS(self):
        ok = self.allowed() and ORIGIN.fullmatch(self.headers.get("Origin", ""))
        self.reply(204 if ok else 403)

    def do_GET(self):
        if not self.allowed():
            return self.reply(403)
        if not self.authorized():
            return self.reply(401, {"detail": "kalit noto'g'ri"})
        if self.path == "/v1/ping":
            return self.reply(200, {"ok": True, "name": NAME, "maxSeconds": MAX_SECONDS})
        job_id = self.path.removeprefix("/v1/jobs/")
        if job_id == self.path or job_id not in jobs:
            return self.reply(404, {"detail": "topilmadi"})
        result = jobs[job_id]
        if result is None:
            return self.reply(202, {"status": "pending"})
        if isinstance(result, str):
            return self.reply(500, {"status": "failed", "error": result})
        self.reply(200, result, "video/mp4")

    def do_POST(self):
        if not self.allowed():
            return self.reply(403)
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self.reply(411)
        if not 0 <= length <= MAX_BODY:
            self.close_connection = True
            return self.reply(413)
        body = self.rfile.read(length)
        if not self.authorized():
            return self.reply(401, {"detail": "kalit noto'g'ri"})
        if self.path != "/v1/jobs":
            return self.reply(404, {"detail": "topilmadi"})
        try:
            request = job_request(parts(self.headers.get("Content-Type", ""), body))
        except (ValueError, TypeError) as error:
            return self.reply(400, {"detail": str(error)})
        job_id = uuid.uuid4().hex
        jobs[job_id] = None
        todo.put((job_id, request))
        self.reply(200, {"id": job_id})


def main():
    global KEY
    KEY = load_key()
    shutil.rmtree(HERE / "cache" / "tmp", ignore_errors=True)
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=worker, daemon=True).start()
    print(f"Rico AI lokal server ishlayapti: http://127.0.0.1:{PORT}")
    if not os.environ.get("RICO_QUIET"):
        print("\nIlovada «Matn» bo'limi -> «AI taqdimotchi» -> «Ulanish kodi» ga shuni qo'ying:")
        print(f"\n    http://127.0.0.1:{PORT}#{KEY}\n")
    print("To'xtatish: shu oynani yoping yoki Ctrl+C.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
