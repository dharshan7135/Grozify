# SMS AI Assistant — Architecture & Operations Guide

## 1. Architecture Overview
The **SMS (Sree Murugan Stores) AI Assistant** is a 100% local, zero-cost, Docker-free intelligent ERP operator built across three layers:

1. **Frontend (`frontend/src/components/sms/`)**:
   - `SmsAssistant.jsx`: Floating chat & voice companion with Astra-style live step replay, Top Action HUD, manual audio recording with replay/remove before sending, Stop button, Model/Credits info card, PDF bill download (`downloadSaleInvoicePdf`), and Owner Confirmation cards.
   - `PickingModal.jsx`: Rack-sorted order picking checklist for invoices and online orders.
   - `ErpLayout.jsx`: Listens to `smartmart:db-updated` (`source: 'sms'`) to dynamically refresh any active ERP module after SMS mutations.
2. **Backend Gateway (`backend/src/supabase/`)**:
   - `smsGateway.js`: Enforces RBAC (`TOOL_PERMISSIONS`), executes read/proposal tools against Supabase, builds verified `actionTimeline` & `finalReply`, and executes confirmed mutations (`handleSmsConfirm`) with idempotency keys, FEFO batch stock deduction, and audit logs.
   - `supabaseApi.js`: Exposes `/api/sms/status`, `/api/sms/chat`, `/api/sms/confirm`, `/api/sms/voice/stt`, and `/api/sms/voice/tts` alongside `/api/picking/*`.
3. **AI Service (`ai-service/app/`)**:
   - `main.py`: FastAPI service on `:8000`.
   - `indexer/codebase_indexer.py`: Allowlisted codebase RAG indexer (excludes `.env*`, `node_modules`, `.git`, `dist`, seed files) generating `chunks_cache.json` and `erp_architecture_map.json`.
   - `registry/erp_registry.py`: Typed registry of all ERP modules and 35+ tools (`required_permission`, `requires_confirmation`).
   - `agent/orchestrator.py`: Connects to local `llama-server` (`:11435`, `qwen2.5:1.5b-instruct`) or Ollama (`:11434`), retrieves multi-turn RAG context, normalizes tool calls, and grounds actions + replies.
   - `voice/stt.py` & `voice/tts.py`: Offline `whisper-cli.exe` (`ggml-base.bin`) STT and Piper TTS.

## 2. Single-Command Startup
Run from the project root:
```bash
npm run dev
```
`scripts/dev.js` automatically ensures dependencies and starts:
- Local LLM (`llama-server.exe` on `http://127.0.0.1:11435`)
- AI Service (`uvicorn app.main:app --reload --reload-dir app` on `http://127.0.0.1:8000`)
- Supabase-only Backend (`backend/src/server.js` on `http://localhost:5000`)
- Frontend (`vite` on `http://localhost:5173`)

## 3. Environment Variables
- `backend/.env`: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `JWT_SECRET`, `CLIENT_URL`, `PORT`
- `frontend/.env`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`

## 4. Testing & Evaluation
- **AI Service & Evaluation Suite**:
  ```bash
  cd ai-service
  .\.venv\Scripts\python.exe -m pytest -v
  ```
- **Backend Tests**:
  ```bash
  cd backend
  npm test
  ```
- **Frontend Production Build**:
  ```bash
  npm --prefix frontend run build
  ```

## 5. Refreshing the Codebase Index
Whenever major files are added or changed:
```bash
cd ai-service
.\.venv\Scripts\python.exe -c "from app.indexer.codebase_indexer import CodebaseIndexer; print(CodebaseIndexer().refresh(force=True))"
```
