import tempfile
import pytest

from app.agent.language import detect_language
from app.agent.orchestrator import SmsOrchestrator
from app.indexer.codebase_indexer import CodebaseIndexer


def test_language_detection_en_ta_tanglish():
    assert detect_language("Show today's sales") == "en"
    assert detect_language("இன்றைய விற்பனை எவ்வளவு?") == "ta"
    assert detect_language("Innaiku sales evlo?") == "tanglish"
    assert detect_language("Indha product ku bill podu") == "tanglish"


def test_orchestrator_initializes_without_hardcoded_replies():
    with tempfile.TemporaryDirectory() as tmpdir:
        idx = CodebaseIndexer(persist_dir=tmpdir, use_vector_db=False)
        orch = SmsOrchestrator(idx)
        assert not hasattr(orch, "_deterministic_plan")
