# SMS — Smart AI Companion Setup & Deployment Guide

## Architecture Summary
- **Frontend (`frontend/`)**: React + Vite ERP with floating `SmsAssistant` and voice-guided `PickingModal`.
- **Backend (`backend/src/supabase/`)**: Express + Supabase gateway (`supabaseApi.js`, `smsGateway.js`, `pickingService.js`).
- **AI Service (`ai-service/`)**: Dockerized Python 3.11 + FastAPI + Ollama + ChromaDB + Faster-Whisper + Piper/Indic-TTS.

---

## 1. Start the AI Service (Docker Compose)
1. Start **Docker Desktop**.
2. Build and start `ollama` and `sms-ai-service`:
   ```bash
   docker compose -f ai-service/docker-compose.yml up -d --build
   ```
3. Pull the local instruct model into Ollama (one-time):
   ```bash
   docker exec -it sms-ollama ollama pull qwen2.5:7b-instruct
   ```
4. Build/refresh the local codebase index:
   ```bash
   curl -X POST http://localhost:8000/index/refresh
   ```

### Optional: Local Voice Weights (Piper & Indic-TTS)
- **English (Piper)**: Place a `.onnx` + `.onnx.json` voice model at `/data/voices/en_US-lessac-medium.onnx` (or set `PIPER_VOICE_PATH`).
- **Tamil (AI4Bharat Indic-TTS)**: Place Tamil model & config at `/data/voices/indic_tts_ta/model.pth` and `config.json` (or set `INDIC_TTS_MODEL_PATH` / `INDIC_TTS_CONFIG_PATH`).
- If voice weights are not mounted, the UI automatically falls back to browser Web Speech synthesis (`en-IN` / `ta-IN`).

---

## 2. Start the ERP Backend & Frontend
From the repository root:
- Start backend (`http://localhost:5000`):
  ```bash
  npm run dev:backend
  ```
- Start frontend (`http://localhost:5173`, proxies `/api` to `:5000`):
  ```bash
  npm run dev:frontend
  ```

---

## 3. Security & Operational Controls
- **Read-Only Codebase Mount**: `ai-service/docker-compose.yml` mounts the ERP repo as `:ro`, preventing runtime code modification.
- **Secret Exclusion**: `.env*`, `node_modules/`, `.git/`, `dist/`, keys, and seed data files are excluded by `ai-service/app/config.py`.
- **RBAC & Confirmation Gates**: Every SMS tool checks `staffProfile.permissions` from `backend/src/config/permissions.js`. Consequential actions (billing, purchase orders, stock adjustments, online order status changes) require explicit confirmation and use `idempotencyKey` to prevent duplicates.
- **Audit Logging**: Confirmed SMS actions and picking sessions are recorded in Supabase `activity_logs`.
