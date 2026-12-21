import os
import subprocess
import tempfile
from pathlib import Path


class VoiceModelUnavailableError(RuntimeError):
    """Raised when local Piper or Indic-TTS voice model files are not provisioned yet."""


class TextToSpeechEngine:
    """Offline TTS using Piper (English) and AI4Bharat Indic-TTS (Tamil)."""

    def __init__(self) -> None:
        self.piper_model = os.getenv("PIPER_VOICE_PATH", "/data/voices/en_US-lessac-medium.onnx")
        self.indic_tts_model = os.getenv("INDIC_TTS_MODEL_PATH", "/data/voices/indic_tts_ta/model.pth")
        self.indic_tts_config = os.getenv("INDIC_TTS_CONFIG_PATH", "/data/voices/indic_tts_ta/config.json")

    def synthesize(self, text: str, language: str = "en") -> bytes:
        clean = (text or "").strip()
        if not clean:
            raise ValueError("Text is required for TTS.")

        if language == "ta":
            return self._synthesize_tamil_indic_tts(clean)
        return self._synthesize_english_piper(clean)

    def _synthesize_english_piper(self, text: str) -> bytes:
        model_path = Path(self.piper_model)
        if not model_path.exists():
            raise VoiceModelUnavailableError(
                f"Piper English voice model not found at {model_path}. "
                "Download a Piper .onnx voice to /data/voices/ or set PIPER_VOICE_PATH."
            )

        with tempfile.TemporaryDirectory() as tmpdir:
            out_wav = Path(tmpdir) / "speech.wav"
            proc = subprocess.run(
                ["piper", "--model", str(model_path), "--output_file", str(out_wav)],
                input=text,
                text=True,
                capture_output=True,
                timeout=30,
            )
            if proc.returncode != 0 or not out_wav.exists():
                raise RuntimeError(f"Piper TTS failed: {proc.stderr[-300:]}")
            return out_wav.read_bytes()

    def _synthesize_tamil_indic_tts(self, text: str) -> bytes:
        model_path = Path(self.indic_tts_model)
        config_path = Path(self.indic_tts_config)
        if not model_path.exists() or not config_path.exists():
            raise VoiceModelUnavailableError(
                f"AI4Bharat Indic-TTS Tamil model not found at {model_path}. "
                "Provision Indic-TTS Tamil weights to /data/voices/indic_tts_ta/."
            )

        with tempfile.TemporaryDirectory() as tmpdir:
            out_wav = Path(tmpdir) / "speech_ta.wav"
            # Uses standard Coqui/TTS CLI compatible with AI4Bharat Indic-TTS VITS checkpoints
            proc = subprocess.run(
                [
                    "tts",
                    "--text",
                    text,
                    "--model_path",
                    str(model_path),
                    "--config_path",
                    str(config_path),
                    "--out_path",
                    str(out_wav),
                ],
                capture_output=True,
                text=True,
                timeout=45,
            )
            if proc.returncode != 0 or not out_wav.exists():
                raise RuntimeError(f"Indic-TTS failed: {proc.stderr[-300:]}")
            return out_wav.read_bytes()
