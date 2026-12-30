"""Rico AI taqdimotchi serveri (Modal): bitta rasm + bitta ovoz bo'lagi -> gapiradigan video.

Model: EchoMimicV3-Flash (Apache-2.0), asos Wan2.1-Fun-V1.1-1.3B-InP (Apache-2.0), chinese-wav2vec2-base (MIT).
Soch va chet niqobi: BiRefNet-portrait (MIT). Hammasi reklamada (tijoratda) ishlatishga ruxsat beradi.

    modal run  cloud/avatar_app.py::download                     og'irliklar Volume'ga (bir marta)
    modal secret create rico-avatar-key RICO_ACCESS_KEY=...      kirish kaliti
    modal deploy cloud/avatar_app.py                             serverni chiqarish
    modal run  cloud/avatar_app.py --photo F --audio F --out F   bir martalik sinov

HTTP (hammasi "Authorization: Bearer <kalit>" bilan) — ilovadagi src/avatar/model.ts protokoli:
    GET  /v1/ping           kalit to'g'riligini tekshirish
    POST /v1/jobs           multipart: image, audio (WAV 16 kHz mono), prompt, seed, quality -> {"id"}
    POST /v1/matte          multipart: image -> {"id"} (natija PNG niqob)
    GET  /v1/jobs/{id}      202 {"status": "pending"} yoki 200 video/mp4 | image/png
"""
import io
import json
import os
import sys
import time
import wave
from pathlib import Path

import modal

COMMIT = "7e89489ca51c0d008fc1963ec6c03fc5bd0b9397"  # antgroup/echomimic_v3, 2026-03-18
BASE = "/weights/Wan2.1-Fun-V1.1-1.3B-InP"  # nom muhim: TeaCache koeffitsiyenti nom bo'yicha tanlanadi
FLASH = "/weights/flash/echomimicv3-flash-pro/diffusion_pytorch_model.safetensors"
WAV2VEC = "/weights/chinese-wav2vec2-base"
MATTE = "/weights/birefnet-portrait"
MATTE_REVISION = "e91ff64c3d4c3b10e661db76f05ee45c18e938a8"  # repo kodi ishga tushadi: versiya qotirilgan
FPS = 25
STEPS = 8
MAX_SECONDS = 8.2
MAX_IMAGE = 8_000_000
DAILY_LIMIT = 120  # kalit oshkor bo'lib qolsa ham kunlik xarajat cheklanadi
# chiqish maydoni: manba rasm shu maydongacha kichraytiriladi (768x1344 -> 576x1008 yoki 768x1344)
QUALITY = {"standart": 768, "yuqori": 1024}
DEFAULT_PROMPT = ("A person is speaking directly to the camera, eyes open and looking at the viewer, with natural head "
                  "and shoulder movements and a slight friendly smile. Static camera.")
ORIGINS = r"https://([a-z0-9]+-)?rico-ai-video\.rico-video-creator\.workers\.dev|http://(localhost|127\.0\.0\.1):\d+"

app = modal.App("rico-avatar")
weights = modal.Volume.from_name("rico-echomimic-weights", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("git", "ffmpeg", "libgl1", "libglib2.0-0")
    .pip_install(
        "torch==2.6.0", "torchvision==0.21.0", "diffusers==0.32.2", "transformers==4.46.3", "accelerate==1.2.1",
        "huggingface_hub<1", "einops", "safetensors", "omegaconf", "sentencepiece", "pillow", "numpy<2", "scipy",
        "decord", "librosa", "pyloudnorm", "moviepy==2.2.1", "imageio[ffmpeg]", "opencv-python-headless",
        "ftfy", "timm", "kornia==0.8.1",
    )
    .run_commands(f"git clone https://github.com/antgroup/echomimic_v3 /em3 && git -C /em3 checkout -q {COMMIT}")
)
web_image = modal.Image.debian_slim(python_version="3.11").pip_install("fastapi[standard]")


@app.function(image=image, volumes={"/weights": weights}, timeout=3600)
def download():
    from huggingface_hub import snapshot_download

    snapshot_download("alibaba-pai/Wan2.1-Fun-V1.1-1.3B-InP", local_dir=BASE)
    snapshot_download("BadToBest/EchoMimicV3", allow_patterns=["echomimicv3-flash-pro/*"], local_dir="/weights/flash")
    snapshot_download("TencentGameMate/chinese-wav2vec2-base",
                      allow_patterns=["config.json", "preprocessor_config.json", "pytorch_model.bin"], local_dir=WAV2VEC)
    snapshot_download("ZhengPeng7/BiRefNet-portrait", revision=MATTE_REVISION,
                      allow_patterns=["*.py", "config.json", "model.safetensors"], local_dir=MATTE)
    weights.commit()


@app.cls(image=image, gpu="L40S", volumes={"/weights": weights}, memory=32768, timeout=900, retries=0,
         scaledown_window=60, max_containers=3)
class Presenter:
    """infer_flash.py bilan bir xil hisob; farqi: model bir marta yuklanadi."""

    @modal.enter()
    def load(self):
        os.chdir("/em3")
        sys.path.insert(0, "/em3")
        import torch
        from omegaconf import OmegaConf
        from safetensors.torch import load_file
        from transformers import AutoTokenizer, Wav2Vec2FeatureExtractor

        from src.cache_utils import get_teacache_coefficients
        from src.fm_solvers_unipc import FlowUniPCMultistepScheduler
        from src.pipeline_wan_fun_inpaint_audio_2512 import WanFunInpaintAudioPipeline
        from src.utils import filter_kwargs
        from src.wan_image_encoder import CLIPModel
        from src.wan_text_encoder import WanT5EncoderModel
        from src.wan_transformer3d_audio_2512 import WanTransformerAudioMask3DModel
        from src.wan_vae import AutoencoderKLWan
        from src.wav2vec2 import Wav2Vec2Model

        config = OmegaConf.load("config/config.yaml")
        section = lambda name: OmegaConf.to_container(config[name])
        dtype = torch.bfloat16
        self.matter = None

        self.audio_encoder = Wav2Vec2Model.from_pretrained(WAV2VEC, local_files_only=True).to("cpu").eval()
        self.audio_encoder.feature_extractor._freeze_parameters()
        self.extractor = Wav2Vec2FeatureExtractor.from_pretrained(WAV2VEC, local_files_only=True)

        kw = section("transformer_additional_kwargs")
        transformer = WanTransformerAudioMask3DModel.from_pretrained(
            os.path.join(BASE, kw.get("transformer_subpath", "transformer")), transformer_additional_kwargs=kw,
            low_cpu_mem_usage=True, torch_dtype=dtype)
        missing, unexpected = transformer.load_state_dict(load_file(FLASH), strict=False)
        if unexpected:
            raise RuntimeError(f"transformer og'irliklari mos emas: {len(unexpected)} ta ortiqcha kalit")

        kw = section("vae_kwargs")
        self.vae = AutoencoderKLWan.from_pretrained(os.path.join(BASE, kw["vae_subpath"]), additional_kwargs=kw).to(dtype)
        kw = section("text_encoder_kwargs")
        tokenizer = AutoTokenizer.from_pretrained(os.path.join(BASE, kw["tokenizer_subpath"]))
        text_encoder = WanT5EncoderModel.from_pretrained(
            os.path.join(BASE, kw["text_encoder_subpath"]), additional_kwargs=kw, low_cpu_mem_usage=True,
            torch_dtype=dtype).eval()
        kw = section("image_encoder_kwargs")
        clip = CLIPModel.from_pretrained(os.path.join(BASE, kw["image_encoder_subpath"])).to(dtype).eval()
        scheduler_kwargs = section("scheduler_kwargs")
        scheduler_kwargs["shift"] = 1
        scheduler = FlowUniPCMultistepScheduler(**filter_kwargs(FlowUniPCMultistepScheduler, scheduler_kwargs))

        self.pipeline = WanFunInpaintAudioPipeline(
            transformer=transformer, vae=self.vae, tokenizer=tokenizer, text_encoder=text_encoder,
            scheduler=scheduler, clip_image_encoder=clip)
        self.pipeline.to("cuda")
        coefficients = get_teacache_coefficients(BASE)
        if coefficients is not None:
            self.pipeline.transformer.enable_teacache(coefficients, STEPS, 0.1, num_skip_start_steps=5, offload=False)

    @modal.method()
    def matte(self, photo: bytes) -> dict:
        """Odam niqobi (oq — odam), manba rasm o'lchamida."""
        import torch
        from PIL import Image
        from torchvision.transforms import functional as F

        if self.matter is None:
            from transformers import AutoModelForImageSegmentation

            self.matter = AutoModelForImageSegmentation.from_pretrained(
                MATTE, trust_remote_code=True, local_files_only=True).to("cuda").eval().half()
        picture = Image.open(io.BytesIO(photo)).convert("RGB")
        small = F.to_tensor(picture.resize((1024, 1024), Image.BILINEAR))
        small = F.normalize(small, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225])[None].to("cuda").half()
        with torch.no_grad():
            alpha = self.matter(small)[-1].sigmoid()[0, 0].float().cpu()
        out = io.BytesIO()
        F.to_pil_image(alpha).resize(picture.size, Image.BILINEAR).save(out, "PNG")
        return {"image": out.getvalue()}

    @modal.method()
    def generate(self, photo: bytes, audio: bytes, prompt: str, seed: int = 43, quality: str = "standart",
                 audio_cfg: float = 4.5) -> dict:
        import imageio
        import librosa
        import numpy as np
        import pyloudnorm
        import torch
        from einops import rearrange
        from PIL import Image

        from src.utils import color_transfer, get_image_to_video_latent2

        started = time.perf_counter()
        dtype = torch.bfloat16
        picture = Image.open(io.BytesIO(photo)).convert("RGB")
        speech, _ = librosa.load(io.BytesIO(audio), sr=16000)
        if not 0.2 <= len(speech) / 16000 <= MAX_SECONDS:
            raise ValueError(f"ovoz bo'lagi 0.2..{MAX_SECONDS} s bo'lishi kerak")

        # kadrlar soni 4k+1; ovoz kesilmasligi uchun yuqoriga yaxlitlanadi va jimlik bilan to'ldiriladi
        frames = (max(1, int(np.ceil(len(speech) / 16000 * FPS)) - 1) + 3) // 4 * 4 + 1
        speech = np.pad(speech, (0, max(0, int(np.ceil(frames / FPS * 16000)) - len(speech))))
        meter = pyloudnorm.Meter(16000)
        loudness = meter.integrated_loudness(speech)
        if abs(loudness) <= 100:
            speech = pyloudnorm.normalize.loudness(speech, loudness, -23)
        speech = speech[: int(frames / FPS * 16000)]

        with torch.no_grad():
            values = np.squeeze(self.extractor(speech, sampling_rate=16000).input_values)
            hidden = self.audio_encoder(torch.from_numpy(values).float()[None], seq_len=frames,
                                        output_hidden_states=True).hidden_states
            embeds = rearrange(torch.stack(hidden[1:], dim=1).squeeze(0), "b s d -> s b d").to("cuda", dtype)
            index = torch.arange(frames)[:, None] + (torch.arange(5) - 2)[None]
            embeds = embeds[torch.clamp(index, 0, embeds.shape[0] - 1)][None]

            area = QUALITY.get(quality, QUALITY["standart"]) ** 2
            width, height = picture.size
            if area < width * height:
                ratio = (width * height / area) ** 0.5
                width, height = width / ratio, height / ratio
            width, height = int(width // 16 * 16), int(height // 16 * 16)
            video, mask, clip_image = get_image_to_video_latent2(picture, None, video_length=frames,
                                                                 sample_size=[height, width])
            sample = self.pipeline(
                prompt or DEFAULT_PROMPT, num_frames=frames, negative_prompt="", audio_embeds=embeds, audio_scale=1.0,
                ip_mask=None, use_un_ip_mask=False, height=height, width=width,
                generator=torch.Generator(device="cuda").manual_seed(int(seed)), neg_scale=1.0, neg_steps=0,
                use_dynamic_cfg=False, use_dynamic_acfg=False, guidance_scale=6.0,
                audio_guidance_scale=float(audio_cfg), num_inference_steps=STEPS, video=video, mask_video=mask,
                clip_image=clip_image, cfg_skip_ratio=0.0, shift=5.0).videos

        pictures = [(frame.permute(1, 2, 0).numpy() * 255).astype(np.uint8)
                    for frame in rearrange(sample[0, :, :frames], "c t h w -> t c h w")]
        # ranglar kadrdan kadrga suzib ketmasin (EchoMimic'ning o'z usuli)
        pictures = [pictures[0]] + [np.asarray(color_transfer(p, pictures[0]), dtype=np.uint8) for p in pictures[1:]]
        out = f"/tmp/{os.getpid()}-{time.monotonic_ns()}.mp4"
        imageio.mimsave(out, pictures, fps=FPS, codec="libx264", quality=None,
                        output_params=["-crf", "15", "-preset", "medium", "-pix_fmt", "yuv420p"])
        data = Path(out).read_bytes()
        os.remove(out)
        return {"video": data, "seconds": round(time.perf_counter() - started, 1), "width": width, "height": height,
                "frames": frames, "vram_mb": torch.cuda.max_memory_allocated() // 2**20}


@app.function(image=web_image, secrets=[modal.Secret.from_name("rico-avatar-key")], max_containers=1,
              scaledown_window=120, timeout=60)
@modal.concurrent(max_inputs=40)
@modal.asgi_app()
def api():
    import hmac
    from datetime import datetime, timezone

    from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
    from fastapi.middleware.cors import CORSMiddleware
    from fastapi.responses import JSONResponse, Response

    key = os.environ["RICO_ACCESS_KEY"]
    usage = modal.Dict.from_name("rico-avatar-usage", create_if_missing=True)
    web = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    web.add_middleware(CORSMiddleware, allow_origin_regex=ORIGINS, allow_methods=["GET", "POST"],
                       allow_headers=["authorization"], max_age=86400)

    def check(authorization: str):
        if not hmac.compare_digest(authorization.encode(), f"Bearer {key}".encode()):
            raise HTTPException(401, "kalit noto'g'ri")

    @web.get("/v1/ping")
    def ping(authorization: str = Header("")):
        check(authorization)
        return {"ok": True, "name": "EchoMimicV3-Flash", "maxSeconds": MAX_SECONDS, "qualities": list(QUALITY)}

    async def picture(upload: UploadFile) -> bytes:
        data = await upload.read(MAX_IMAGE + 1)
        if len(data) > MAX_IMAGE or not (data[:8] == b"\x89PNG\r\n\x1a\n" or data[:3] == b"\xff\xd8\xff"):
            raise HTTPException(400, "rasm PNG yoki JPEG, 8 MB gacha bo'lsin")
        return data

    async def count():
        day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        used = await usage.get.aio(day, 0)
        if used >= DAILY_LIMIT:
            raise HTTPException(429, "kunlik chegara tugadi")
        await usage.put.aio(day, used + 1)

    @web.post("/v1/matte")
    async def matte(image: UploadFile = File(...), authorization: str = Header("")):
        check(authorization)
        photo = await picture(image)
        await count()
        call = await Presenter().matte.spawn.aio(photo)
        return {"id": call.object_id}

    @web.post("/v1/jobs")
    async def create(image: UploadFile = File(...), audio: UploadFile = File(...), prompt: str = Form(""),
                     seed: int = Form(43), quality: str = Form("standart"), authorization: str = Header("")):
        check(authorization)
        photo = await picture(image)
        speech = await audio.read(int(MAX_SECONDS * 32000) + 4096)
        try:
            with wave.open(io.BytesIO(speech)) as w:
                if (w.getframerate(), w.getnchannels(), w.getsampwidth()) != (16000, 1, 2):
                    raise ValueError
                seconds = w.getnframes() / 16000
        except (wave.Error, ValueError, EOFError):
            raise HTTPException(400, "ovoz WAV 16 kHz mono 16 bit bo'lsin") from None
        if not 0.2 <= seconds <= MAX_SECONDS:
            raise HTTPException(400, f"ovoz bo'lagi 0.2..{MAX_SECONDS} s bo'lsin")
        if quality not in QUALITY or len(prompt) > 600:
            raise HTTPException(400, "noto'g'ri sozlama")
        await count()
        call = await Presenter().generate.spawn.aio(photo, speech, prompt, seed, quality)
        return {"id": call.object_id}

    @web.get("/v1/jobs/{job_id}")
    async def job(job_id: str, authorization: str = Header("")):
        check(authorization)
        try:
            result = await modal.FunctionCall.from_id(job_id).get.aio(timeout=0)
        except TimeoutError:
            return JSONResponse({"status": "pending"}, status_code=202)
        except Exception as error:  # generatsiya xatosi yoki muddati o'tgan natija
            return JSONResponse({"status": "failed", "error": type(error).__name__}, status_code=500)
        kind, media_type = ("video", "video/mp4") if "video" in result else ("image", "image/png")
        return Response(result[kind], media_type=media_type, headers={"Cache-Control": "no-store"})

    return web


@app.local_entrypoint()
def main(photo: str, audio: str, out: str, quality: str = "standart", prompt: str = "", seed: int = 43,
         audio_cfg: float = 4.5):
    result = Presenter().generate.remote(Path(photo).read_bytes(), Path(audio).read_bytes(), prompt, seed, quality,
                                         audio_cfg)
    Path(out).write_bytes(result.pop("video"))
    print(json.dumps(result))
