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

# id: name, own name, whisper code, translation code, voices, a sentence for trying the voice.
# Only voices whose license clearly allows sharing and commercial use are listed.
S3 = ["supertonic"]
LANGS = {
    "en": ("English", "English", "en", "eng_Latn", S3, "Hello, how are you? It is good to see you again."),
    "hi": ("Hindi", "हिन्दी", "hi", "hin_Deva", S3, "नमस्ते, आप कैसे हैं? आपसे मिलकर बहुत अच्छा लगा।"),
    "te": ("Telugu", "తెలుగు", "te", "tel_Telu", ["te_IN-google-medium", "te_IN-venkatesh-medium"], "నమస్కారం, మీరు ఎలా ఉన్నారు? మిమ్మల్ని కలవడం చాలా సంతోషంగా ఉంది."),
    "ta": ("Tamil", "தமிழ்", "ta", "tam_Taml", ["ta_IN-google-medium"], "வணக்கம், நீங்கள் எப்படி இருக்கிறீர்கள்? உங்களைச் சந்தித்ததில் மகிழ்ச்சி."),
    "kn": ("Kannada", "ಕನ್ನಡ", "kn", None, ["kn_IN-google-medium"], "ನಮಸ್ಕಾರ, ನೀವು ಹೇಗಿದ್ದೀರಿ? ನಿಮ್ಮನ್ನು ಭೇಟಿಯಾಗಿ ಸಂತೋಷವಾಯಿತು."),
    "ml": ("Malayalam", "മലയാളം", "ml", None, ["ml_IN-google-medium"], "നമസ്കാരം, നിങ്ങൾക്ക് സുഖമാണോ? നിങ്ങളെ കണ്ടതിൽ സന്തോഷം."),
    "bn": ("Bengali", "বাংলা", "bn", "ben_Beng", ["bn_BD-google-medium"], "নমস্কার, আপনি কেমন আছেন? আপনার সঙ্গে দেখা হয়ে ভালো লাগল।"),
    "mr": ("Marathi", "मराठी", "mr", "mar_Deva", ["mr_IN-google-medium"], "नमस्कार, तुम्ही कसे आहात? तुम्हाला भेटून आनंद झाला."),
    "gu": ("Gujarati", "ગુજરાતી", "gu", "guj_Gujr", ["gu_IN-google-medium"], "નમસ્તે, તમે કેમ છો? તમને મળીને આનંદ થયો."),
    "pa": ("Punjabi", "ਪੰਜਾਬੀ", "pa", None, [], "ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਤੁਸੀਂ ਕਿਵੇਂ ਹੋ?"),
    "es": ("Spanish", "Español", "es", "spa_Latn", S3, "Hola, ¿cómo estás? Me alegra verte de nuevo."),
    "fr": ("French", "Français", "fr", "fra_Latn", S3, "Bonjour, comment allez-vous ? Je suis content de vous revoir."),
    "de": ("German", "Deutsch", "de", "deu_Latn", S3, "Hallo, wie geht es dir? Schön, dich wiederzusehen."),
    "ja": ("Japanese", "日本語", "ja", "jpn_Jpan", S3, "こんにちは、お元気ですか。またお会いできてうれしいです。"),
    "ko": ("Korean", "한국어", "ko", "kor_Hang", S3, "안녕하세요, 어떻게 지내세요? 다시 만나서 반갑습니다."),
    "ar": ("Arabic", "العربية", "ar", "arb_Arab", S3, "مرحبا، كيف حالك؟ سعيد برؤيتك مرة أخرى."),
}
MT = {"id": "translation", "name": "Translation, 33 languages", "url": f"{K2}/mt-models/sherpa-onnx-voxnexus-mt-0.6b-int4.tar.bz2", "strip": 1,
      "license": "VoxNexus MT Community License 1.0 and Gemma Terms of Use", "license_url": "https://huggingface.co/voxnexusai/VoxNexus-MT-0.6B/blob/main/LICENSE",
      "terms": "Free for personal, academic and non-commercial use. A business with yearly revenue up to 1 million US dollars must register with VoxNexus first. A larger one needs a paid license."}



def pitch(x, rate):
    """Median pitch in Hz, so the app can suggest a voice close to the original speaker's."""
    import numpy as np
    x = np.asarray(x, dtype=np.float32); w = rate // 25; lo, hi = rate // 400, rate // 65; loud = float(np.sqrt((x ** 2).mean())); out = []
    for i in range(0, len(x) - w - hi, w * 2):
        a = x[i:i + w]
        if np.sqrt((a ** 2).mean()) < loud * .7: continue
        c = np.array([a @ x[i + k:i + k + w] / np.sqrt((a @ a) * (x[i + k:i + k + w] @ x[i + k:i + k + w]) + 1e-9) for k in range(lo, hi)]); top = c.max()
        if top < .7: continue
        k = next((k for k in range(1, len(c) - 1) if c[k] > top * .9 and c[k] >= c[k - 1] and c[k] >= c[k + 1]), None)
        if k: out.append(rate / (lo + k))
    return round(float(np.median(out))) if len(out) > 4 else None

def measure(model, text, count, extra=None):
    import sherpa_onnx as so
    tts = so.OfflineTts(so.OfflineTtsConfig(model=model)); out = []
    for sid in range(count):
        g = so.GenerationConfig(); g.sid = sid; g.num_steps = 5; g.speed = 1.0; g.silence_scale = .2
        if extra: g.extra = extra
        a = tts.generate(text, g); out.append({"sid": sid, "pitch": pitch(a.samples, a.sample_rate)})
    return out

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

def voice(key, text, espeak):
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
    import sherpa_onnx as so
    who = measure(so.OfflineTtsModelConfig(vits=so.OfflineTtsVitsModelConfig(model=str(d / "model.onnx"), tokens=str(d / "tokens.txt"), data_dir=str(espeak)), num_threads=4), text, cfg["num_speakers"])
    print("built", key, who, "|", lic, flush=True)
    return {"id": f"voice-{key}", "name": f"Voice: {name.replace('_', ' ').capitalize()}", "url": f"https://github.com/{REPO}/releases/download/{TAG}/{f.name}", "strip": 1, "size": f.stat().st_size, "sha256": hashlib.sha256(f.read_bytes()).hexdigest(),
            "license": lic, "license_url": f"https://huggingface.co/rhasspy/piper-voices/blob/main/{loc.split('_')[0]}/{loc}/{name}/{q}/MODEL_CARD"}, who

def write(name, obj): (ROOT / name).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", "utf-8")

def unpack(c, where):
    f = OUT.parent / (c["id"] + ".tar.bz2"); fetch(c["url"], f); where.mkdir(parents=True, exist_ok=True)
    with tarfile.open(f) as t: t.extractall(where, filter="data")
    return next(where.iterdir())

def main():
    for f in ROOT.glob("*.json"): f.unlink()
    ex = cf.ThreadPoolExecutor(4)
    super3 = {"id": "voice-supertonic3", "name": "Voices: 10 speakers, shared by 9 languages", "url": f"{K2}/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2", "strip": 1, "license": "OpenRAIL-M", "license_url": "https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE"}
    espeak = {"id": "espeak-data", "name": "Pronunciation rules", "url": f"{K2}/tts-models/espeak-ng-data.tar.bz2", "strip": 1, "license": "GPL-3.0", "license_url": "https://github.com/espeak-ng/espeak-ng/blob/master/COPYING"}
    keys = {v: l[5] for l in LANGS.values() for v in l[4] if v != "supertonic"}; rules = unpack(espeak, OUT.parent / "espeak"); built = {k: voice(k, t, rules) for k, t in keys.items()}
    import sherpa_onnx as so
    m = unpack(super3, OUT.parent / "super3"); ten = measure(so.OfflineTtsModelConfig(supertonic=so.OfflineTtsSupertonicModelConfig(**{k: str(m / f) for k, f in {"duration_predictor": "duration_predictor.int8.onnx", "text_encoder": "text_encoder.int8.onnx", "vector_estimator": "vector_estimator.int8.onnx", "vocoder": "vocoder.int8.onnx", "tts_json": "tts.json", "unicode_indexer": "unicode_indexer.bin", "voice_style": "voice.bin"}.items()}), num_threads=4), LANGS["en"][5], 10, {"lang": "en"}); print("supertonic", ten)
    # Two versions on purpose: 2.0.4 hears better, 1.13.8 still knows how to pronounce text for the voices.
    def lib(plat, f, id="speech-library", v="2.0.4"): return {"id": id, "platform": plat, "name": "Speech library" if id == "speech-library" else "Voice library", "url": f"{K2}/v{v}/sherpa-onnx-v{v}-{f}.tar.bz2", "strip": 1, "license": "Apache-2.0" if id == "speech-library" else "Apache-2.0, includes eSpeak NG (GPL-3.0)", "license_url": "https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE"}
    def ff(plat, t, f, exe=""): return {"id": t, "platform": plat, "name": "FFmpeg" if t == "ffmpeg" else "FFprobe", "url": f"{FF}/{t}-{f}", "file": t + exe, "license": "GPL-3.0", "license_url": "https://github.com/eugeneware/ffmpeg-static/blob/master/LICENSE"}
    libs = {"linux-x86_64": "linux-x64-shared-lib", "macos-aarch64": "osx-universal2-shared-lib", "macos-x86_64": "osx-universal2-shared-lib", "windows-x86_64": "win-x64-shared-MT-Release-lib"}
    core = [lib(p, f, *v) for v in ((), ("voice-library", "1.13.8")) for p, f in libs.items()]
    for t in ("ffmpeg", "ffprobe"): core += [ff("linux-x86_64", t, "linux-x64"), ff("macos-aarch64", t, "darwin-arm64"), ff("macos-x86_64", t, "darwin-x64"), ff("windows-x86_64", t, "win32-x64", ".exe")]
    core += [
        {"id": "asr-turbo", "name": "Speech recognition", "url": f"{K2}/asr-models/sherpa-onnx-whisper-turbo.tar.bz2", "strip": 1, "license": "MIT", "license_url": "https://github.com/openai/whisper/blob/main/LICENSE"},
        {"id": "speakers-segment", "name": "Speaker detection", "url": f"{K2}/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2", "strip": 1, "license": "MIT", "license_url": "https://huggingface.co/pyannote/segmentation-3.0"},
        {"id": "speakers-embed", "name": "Speaker comparison", "url": f"{K2}/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx", "file": "model.onnx", "license": "Apache-2.0", "license_url": "https://github.com/modelscope/3D-Speaker/blob/main/LICENSE"},
        {"id": "separate", "name": "Voice and background separation", "url": f"{K2}/source-separation-models/sherpa-onnx-spleeter-2stems-fp16.tar.bz2", "strip": 1, "license": "MIT", "license_url": "https://github.com/deezer/spleeter/blob/master/LICENSE"}]
    pinned = {}
    for c in ex.map(pin, [*{c["url"]: c for c in [*core, super3, espeak, MT]}.values()]): pinned[c["url"]] = (c["size"], c["sha256"])
    for c in [*core, super3, espeak, MT]: c["size"], c["sha256"] = pinned[c["url"]]
    write("core.json", {"format": 1, "components": core})
    index = []
    for lid, (name, native, asr, mt, vs, sample) in LANGS.items():
        comps, voices = [], []
        for v in vs:
            if v == "supertonic": comps.append(super3); voices.append({"component": super3["id"], "engine": "supertonic", "lang": lid, "speakers": ten})
            else: c, n = built[v]; comps.append(c); voices.append({"component": c["id"], "engine": "vits", "speakers": n})
        if any(x["engine"] == "vits" for x in voices): comps.append(espeak)
        if mt: comps.append(MT)
        write(f"{lid}.json", {"format": 1, "id": lid, "name": name, "native": native, "recognize": asr, "translate": mt, "sample": sample, "voices": voices, "components": comps})
        index.append({"id": lid, "name": name, "native": native, "file": f"{lid}.json", "recognize": bool(asr), "translate": bool(mt), "voice": bool(voices), "size": sum(c["size"] for c in comps)})
    write("index.json", {"format": 1, "core": "core.json", "languages": index})

if __name__ == "__main__": main()
