import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from app.agent.language import detect_language
from app.config import settings

try:
    from faster_whisper import WhisperModel

    HAS_WHISPER = True
except ImportError:
    HAS_WHISPER = False

AI_SERVICE_DIR = Path(__file__).resolve().parents[2]


def _find_whisper_cli() -> tuple[Path | None, Path | None]:
    cli_candidates = list((AI_SERVICE_DIR / "whisper-bin").rglob("whisper-cli.exe")) + list(
        (AI_SERVICE_DIR / "whisper-bin").rglob("whisper-cli")
    )
    models_dir = AI_SERVICE_DIR / "whisper-models"
    preferred = [models_dir / "ggml-base.bin", models_dir / "ggml-small.bin", models_dir / "ggml-tiny.bin"]
    model_bin = next((m for m in preferred if m.exists()), None)
    if model_bin is None:
        any_bins = list(models_dir.glob("*.bin"))
        model_bin = any_bins[0] if any_bins else None
    return (cli_candidates[0] if cli_candidates else None, model_bin)


class SpeechToTextEngine:
    """Offline multilingual STT powered by whisper.cpp (whisper-cli) or Faster-Whisper."""

    def __init__(self) -> None:
        self._model = None

    def is_available(self) -> bool:
        cli, model = _find_whisper_cli()
        return bool((cli and model) or HAS_WHISPER)

    def _get_model(self):
        if not HAS_WHISPER:
            raise RuntimeError("faster-whisper is not installed in this environment.")
        if self._model is None:
            self._model = WhisperModel(
                settings.whisper_model,
                device="cpu",
                compute_type="int8",
            )
        return self._model

    def transcribe_bytes(
        self,
        audio_bytes: bytes,
        filename: str = "audio.wav",
        language_hint: str | None = None,
        prompt_hint: str | None = None,
    ) -> dict[str, Any]:
        if not audio_bytes:
            raise ValueError("Empty audio payload.")

        suffix = Path(filename).suffix or ".wav"
        with tempfile.TemporaryDirectory() as tmpdir:
            src_path = Path(tmpdir) / f"input{suffix}"
            wav_path = Path(tmpdir) / "normalized.wav"
            src_path.write_bytes(audio_bytes)

            audio_input = src_path
            if shutil.which("ffmpeg") and suffix.lower() != ".wav":
                proc = subprocess.run(
                    [
                        "ffmpeg",
                        "-y",
                        "-i",
                        str(src_path),
                        "-ar",
                        "16000",
                        "-ac",
                        "1",
                        "-f",
                        "wav",
                        str(wav_path),
                    ],
                    capture_output=True,
                    text=True,
                    timeout=30,
                )
                if proc.returncode == 0 and wav_path.exists():
                    audio_input = wav_path

            cli, model_bin = _find_whisper_cli()
            if cli and model_bin:
                lang_flag = language_hint if language_hint in {"en", "ta"} else "auto"
                base_prompt = (
                    "Sree Murugan Stores ERP, Billing POS, Ponni Rice, India Gate Basmati, Tata Salt, "
                    "Supplier Management, Purchase Order, To Order, Delivery in Progress, Received, Verified, "
                    "Clear Verified, Expense, Electricity Bill, Rent, Quotation, Rack Map, Expiry, "
                    "Loyalty Points, Customer Credit, Attendance, Innaiku sales, Low stock"
                )
                full_prompt = f"{base_prompt}, {prompt_hint}" if prompt_hint else base_prompt
                cmd = [
                    str(cli),
                    "-m",
                    str(model_bin),
                    "-f",
                    str(audio_input),
                    "-l",
                    lang_flag,
                    "-bs",
                    "5",
                    "-bo",
                    "5",
                    "-tp",
                    "0.0",
                    "-nf",
                    "-sns",
                    "-t",
                    "4",
                    "--prompt",
                    full_prompt[:480],
                    "-nt",
                    "-np",
                ]
                proc = subprocess.run(
                    cmd,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    errors="ignore",
                    timeout=120,
                )
                if proc.returncode != 0:
                    raise RuntimeError(f"whisper-cli failed: {proc.stderr[-300:]}")
                raw_text = " ".join(line.strip() for line in proc.stdout.splitlines() if line.strip()).strip()
                text = re.sub(r"\[(?:BLANK_AUDIO|SILENCE|MUSIC|NOISE|INAUDIBLE)\]|\((?:silence|music|noise)\)", "", raw_text, flags=re.IGNORECASE).strip()
                detected_sms_lang = detect_language(text) if text else (language_hint or "en")
                return {
                    "text": text,
                    "language": detected_sms_lang,
                    "whisper_language": lang_flag,
                    "engine": "whisper.cpp",
                }

            model = self._get_model()
            lang_arg = language_hint if language_hint in {"en", "ta"} else None
            segments, info = model.transcribe(
                str(audio_input),
                language=lang_arg,
                vad_filter=True,
                beam_size=3,
            )
            text = " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()
            detected_sms_lang = detect_language(text) if text else (language_hint or "en")

            return {
                "text": text,
                "language": detected_sms_lang,
                "whisper_language": getattr(info, "language", None),
                "language_probability": round(float(getattr(info, "language_probability", 0.0)), 3),
                "duration_sec": round(float(getattr(info, "duration", 0.0)), 2),
                "engine": "faster-whisper",
            }
