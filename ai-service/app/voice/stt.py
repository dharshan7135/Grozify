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


class SpeechToTextEngine:
    """Offline multilingual STT powered by Faster-Whisper (Tamil, English, Tanglish)."""

    def __init__(self) -> None:
        self._model = None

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
        filename: str = "audio.webm",
        language_hint: str | None = None,
    ) -> dict[str, Any]:
        if not audio_bytes:
            raise ValueError("Empty audio payload.")

        suffix = Path(filename).suffix or ".webm"
        with tempfile.TemporaryDirectory() as tmpdir:
            src_path = Path(tmpdir) / f"input{suffix}"
            wav_path = Path(tmpdir) / "normalized.wav"
            src_path.write_bytes(audio_bytes)

            audio_input = src_path
            if shutil.which("ffmpeg"):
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
            }
