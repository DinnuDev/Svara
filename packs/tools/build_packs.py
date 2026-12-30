#!/usr/bin/env python3
"""Builds the voice files and writes one JSON file per language into packs/.

The app reads packs/index.json from this repository, then downloads only the parts a person asks for.
Run by .github/workflows/packs.yml. Everything a manifest points to is pinned by size and SHA-256.
"""
import concurrent.futures as cf, hashlib, json, os, pathlib, subprocess, sys, tarfile, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = pathlib.Path(os.environ.get("VOICE_OUT", "voice-files")); OUT.mkdir(parents=True, exist_ok=True)
REPO, TAG = os.environ.get("GITHUB_REPOSITORY", "DinnuDev/Svara"), "voices-1"
K2 = "https://github.com/k2-fsa/sherpa-onnx/releases/download"
FF = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1"
HF = "https://huggingface.co/rhasspy/piper-voices/resolve/main"

# id: name, own name, whisper code, translation code, voices
S3 = ["supertonic"]
LANGS = {
    "en": ("English", "English", "en", "eng_Latn", S3), "hi": ("Hindi", "हिन्दी", "hi", "hin_Deva", S3 + ["hi_IN-pratham-medium", "hi_IN-priyamvada-medium"]),
    "te": ("Telugu", "తెలుగు", "te", "tel_Telu", ["te_IN-google-medium", "te_IN-maya-medium", "te_IN-venkatesh-medium"]),
    "ta": ("Tamil", "தமிழ்", "ta", "tam_Taml", ["ta_IN-google-medium"]), "kn": ("Kannada", "ಕನ್ನಡ", "kn", None, ["kn_IN-google-medium"]),
    "ml": ("Malayalam", "മലയാളം", "ml", None, ["ml_IN-google-medium", "ml_IN-meera-medium", "ml_IN-arjun-medium"]),
    "bn": ("Bengali", "বাংলা", "bn", "ben_Beng", ["bn_BD-google-medium"]), "mr": ("Marathi", "मराठी", "mr", "mar_Deva", ["mr_IN-google-medium"]),
    "gu": ("Gujarati", "ગુજરાતી", "gu", "guj_Gujr", ["gu_IN-google-medium"]), "pa": ("Punjabi", "ਪੰਜਾਬੀ", "pa", None, []),
    "es": ("Spanish", "Español", "es", "spa_Latn", S3), "fr": ("French", "Français", "fr", "fra_Latn", S3), "de": ("German", "Deutsch", "de", "deu_Latn", S3),
    "ja": ("Japanese", "日本語", "ja", "jpn_Jpan", S3), "ko": ("Korean", "한국어", "ko", "kor_Hang", S3),
    "zh": ("Chinese", "中文", "zh", "zho_Hans", ["zh_CN-huayan-medium"]), "ar": ("Arabic", "العربية", "ar", "arb_Arab", S3),
}
MT = {"id": "translation", "name": "Translation, 33 languages", "url": f"{K2}/mt-models/sherpa-onnx-voxnexus-mt-0.6b-int4.tar.bz2", "strip": 1,
      "license": "VoxNexus MT Community License 1.0 and Gemma Terms of Use", "license_url": "https://huggingface.co/voxnexusai/VoxNexus-MT-0.6B/blob/main/LICENSE",
      "terms": "Free for personal, academic and non-commercial use. A business with yearly revenue up to 1 million US dollars must register with VoxNexus first. A larger one needs a paid license."}


def fetch(url, dest):
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "svara-packs"}), timeout=120) as r, open(dest, "wb") as f:
                while b := r.read(1 << 20): f.write(b)
            return dest
        except Exception as e:
            if i == 3: raise SystemExit(f"{url}: {e}")

def pin(c):
    """Downloads a component once to record its exact size and checksum."""
    tmp = OUT.parent / ("pin-" + hashlib.sha1(c["url"].encode()).hexdigest()); fetch(c["url"], tmp)
    c["size"], c["sha256"] = tmp.stat().st_size, hashlib.sha256(tmp.read_bytes()).hexdigest(); tmp.unlink(); print("pinned", c["id"], c["size"] // 1000000, "MB", flush=True); return c

def voice(key):
    """Converts one Piper voice to the form the speech library loads, and packs it with its licence card."""
    import onnx
    loc, name, q = key.split("-"); base = f"{HF}/{loc.split('_')[0]}/{loc}/{name}/{q}"; d = OUT / key; d.mkdir(exist_ok=True)
    fetch(f"{base}/{key}.onnx", d / "model.onnx"); fetch(f"{base}/{key}.onnx.json", d / "voice.json"); fetch(f"{base}/MODEL_CARD", d / "MODEL_CARD.txt")
    cfg = json.loads((d / "voice.json").read_text("utf-8"))
    (d / "tokens.txt").write_text("".join(f"{s} {i[0]}\n" for s, i in cfg["phoneme_id_map"].items() if len(s) == 1 and s != "\n"), "utf-8")
    pinyin = cfg.get("phoneme_type") == "pinyin"; m = onnx.load(str(d / "model.onnx")); del m.metadata_props[:]
    for k, v in {"model_type": "vits", "comment": "piper", "language": cfg.get("language", {}).get("name_english", loc), "voice": cfg.get("lang_code") or cfg["espeak"]["voice"], "version": 1, "has_espeak": int(not pinyin), "has_g2pw": int(pinyin), "n_speakers": cfg["num_speakers"], "sample_rate": cfg["audio"]["sample_rate"]}.items():
        p = m.metadata_props.add(); p.key, p.value = k, str(v)
    onnx.save(m, str(d / "model.onnx"))
    f = OUT / f"svara-voice-{key}.tar.bz2"
    with tarfile.open(f, "w:bz2") as t: t.add(d, arcname=key)
    card = (d / "MODEL_CARD.txt").read_text("utf-8", "replace"); lic = next((l.split(":", 1)[1].strip() for l in card.splitlines() if "license" in l.lower() and ":" in l), "See the model card")
    print("built", key, cfg["num_speakers"], "speakers |", lic, flush=True)
    return {"id": f"voice-{key}", "name": f"Voice: {name.replace('_', ' ').capitalize()}", "url": f"https://github.com/{REPO}/releases/download/{TAG}/{f.name}", "strip": 1, "size": f.stat().st_size, "sha256": hashlib.sha256(f.read_bytes()).hexdigest(),
            "license": lic, "license_url": f"https://huggingface.co/rhasspy/piper-voices/blob/main/{loc.split('_')[0]}/{loc}/{name}/{q}/MODEL_CARD"}, cfg["num_speakers"]

def write(name, obj): (ROOT / name).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", "utf-8")

def main():
    ex = cf.ThreadPoolExecutor(4); keys = sorted({v for l in LANGS.values() for v in l[4] if v != "supertonic"}); built = dict(zip(keys, map(voice, keys)))
    super3 = {"id": "voice-supertonic3", "name": "Voices: 10 speakers, shared by 8 languages", "url": f"{K2}/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2", "strip": 1, "license": "OpenRAIL-M", "license_url": "https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE"}
    espeak = {"id": "espeak-data", "name": "Pronunciation rules", "url": f"{K2}/tts-models/espeak-ng-data.tar.bz2", "strip": 1, "license": "GPL-3.0", "license_url": "https://github.com/espeak-ng/espeak-ng/blob/master/COPYING"}
    def lib(plat, f): return {"id": "speech-library", "platform": plat, "name": "Speech library", "url": f"{K2}/v2.0.4/sherpa-onnx-v2.0.4-{f}.tar.bz2", "strip": 1, "license": "Apache-2.0, includes eSpeak NG (GPL-3.0)", "license_url": "https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE"}
    def ff(plat, t, f, exe=""): return {"id": t, "platform": plat, "name": "FFmpeg" if t == "ffmpeg" else "FFprobe", "url": f"{FF}/{t}-{f}", "file": t + exe, "license": "GPL-3.0", "license_url": "https://github.com/eugeneware/ffmpeg-static/blob/master/LICENSE"}
    core = [lib("linux-x86_64", "linux-x64-shared-lib"), lib("macos-aarch64", "osx-universal2-shared-lib"), lib("macos-x86_64", "osx-universal2-shared-lib"), lib("windows-x86_64", "win-x64-shared-MT-Release-lib")]
    for t in ("ffmpeg", "ffprobe"): core += [ff("linux-x86_64", t, "linux-x64"), ff("macos-aarch64", t, "darwin-arm64"), ff("macos-x86_64", t, "darwin-x64"), ff("windows-x86_64", t, "win32-x64", ".exe")]
    core += [
        {"id": "asr-turbo", "name": "Speech recognition, accurate", "url": f"{K2}/asr-models/sherpa-onnx-whisper-turbo.tar.bz2", "strip": 1, "license": "MIT", "license_url": "https://github.com/openai/whisper/blob/main/LICENSE"},
        {"id": "asr-base", "name": "Speech recognition, fast", "optional": True, "url": f"{K2}/asr-models/sherpa-onnx-whisper-base.tar.bz2", "strip": 1, "license": "MIT", "license_url": "https://github.com/openai/whisper/blob/main/LICENSE"},
        {"id": "speakers-segment", "name": "Speaker detection", "url": f"{K2}/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2", "strip": 1, "license": "MIT", "license_url": "https://huggingface.co/pyannote/segmentation-3.0"},
        {"id": "speakers-embed", "name": "Speaker comparison", "url": f"{K2}/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx", "file": "model.onnx", "license": "Apache-2.0", "license_url": "https://github.com/modelscope/3D-Speaker/blob/main/LICENSE"},
        {"id": "separate", "name": "Voice and background separation", "url": f"{K2}/source-separation-models/sherpa-onnx-spleeter-2stems-fp16.tar.bz2", "strip": 1, "license": "MIT", "license_url": "https://github.com/deezer/spleeter/blob/master/LICENSE"}]
    pinned = {}
    for c in ex.map(pin, [*{c["url"]: c for c in [*core, super3, espeak, MT]}.values()]): pinned[c["url"]] = (c["size"], c["sha256"])
    for c in [*core, super3, espeak, MT]: c["size"], c["sha256"] = pinned[c["url"]]
    write("core.json", {"format": 1, "components": core})
    index = []
    for lid, (name, native, asr, mt, vs) in LANGS.items():
        comps, voices = [], []
        for v in vs:
            if v == "supertonic": comps.append(super3); voices.append({"component": super3["id"], "engine": "supertonic", "lang": lid, "speakers": 10})
            else: c, n = built[v]; comps.append(c); voices.append({"component": c["id"], "engine": "vits", "speakers": n})
        if any(x["engine"] == "vits" for x in voices): comps.append(espeak)
        if mt: comps.append(MT)
        write(f"{lid}.json", {"format": 1, "id": lid, "name": name, "native": native, "recognize": asr, "translate": mt, "voices": voices, "components": comps})
        index.append({"id": lid, "name": name, "native": native, "file": f"{lid}.json", "recognize": bool(asr), "translate": bool(mt), "voice": bool(voices), "size": sum(c["size"] for c in comps)})
    write("index.json", {"format": 1, "core": "core.json", "languages": index})

if __name__ == "__main__": main()
