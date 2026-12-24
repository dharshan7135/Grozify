from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel

from app.agent import SmsOrchestrator
from app.agent.orchestrator import OllamaUnavailableError
from app.config import settings
from app.indexer import CodebaseIndexer
from app.registry import list_modules, list_tools, get_tool
from app.voice import SpeechToTextEngine, TextToSpeechEngine
from app.voice.tts import VoiceModelUnavailableError

app = FastAPI(
    title="SMS — Smart AI Companion Service",
    description="Offline-first local AI, codebase RAG, voice STT/TTS, and ERP planning service for Sree Murugan Stores.",
    version="0.2.0",
)

indexer = CodebaseIndexer()
orchestrator = SmsOrchestrator(indexer)
stt_engine = SpeechToTextEngine()
tts_engine = TextToSpeechEngine()


class IndexRefreshRequest(BaseModel):
    force: bool = False


class AgentChatRequest(BaseModel):
    message: str
    permissions: list[str] = []
    history: list[dict[str, str]] = []
    erp_snapshot: dict | None = None


class TtsRequest(BaseModel):
    text: str
    language: str = "en"


@app.get("/health")
async def health():
    ollama = await orchestrator.check_ollama()
    return {
        "status": "ok",
        "service": "sms-ai-service",
        "ollama": ollama,
        "stt_available": stt_engine.is_available(),
        "index": indexer.stats(),
    }


@app.post("/agent/chat")
async def agent_chat(req: AgentChatRequest):
    try:
        plan = await orchestrator.plan(
            message=req.message,
            permissions=req.permissions,
            history=req.history,
            erp_snapshot=req.erp_snapshot,
        )
        return {"success": True, "data": plan}
    except OllamaUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/voice/stt")
async def voice_stt(
    audio: UploadFile = File(...),
    language_hint: str | None = Form(None),
    prompt_hint: str | None = Form(None),
):
    raw = await audio.read()
    try:
        result = stt_engine.transcribe_bytes(
            audio_bytes=raw,
            filename=audio.filename or "audio.webm",
            language_hint=language_hint,
            prompt_hint=prompt_hint,
        )
        return {"success": True, "data": result}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/voice/tts")
async def voice_tts(req: TtsRequest):
    try:
        wav_bytes = tts_engine.synthesize(text=req.text, language=req.language)
        return Response(content=wav_bytes, media_type="audio/wav")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except VoiceModelUnavailableError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/index/refresh")
def refresh_index(req: IndexRefreshRequest | None = None):
    force = req.force if req else False
    result = indexer.refresh(force=force)
    return {"success": True, "data": result}


@app.get("/index/search")
def search_index(
    q: str = Query(..., min_length=1, description="Search query over the ERP codebase"),
    top_k: int = Query(5, ge=1, le=20),
    module: str | None = Query(None),
):
    results = indexer.search(query=q, top_k=top_k, module=module)
    return {"success": True, "query": q, "count": len(results), "results": results}


@app.get("/index/stats")
def index_stats():
    return {"success": True, "data": indexer.stats()}


@app.get("/registry/tools")
def registry_tools():
    tools = list_tools()
    return {"success": True, "count": len(tools), "tools": tools}


@app.get("/registry/tools/{tool_name}")
def registry_tool_detail(tool_name: str):
    tool = get_tool(tool_name)
    if not tool:
        return {"success": False, "message": f"Tool '{tool_name}' not found."}
    return {"success": True, "tool": tool}


@app.get("/registry/modules")
def registry_modules():
    modules = list_modules()
    return {"success": True, "count": len(modules), "modules": modules}
