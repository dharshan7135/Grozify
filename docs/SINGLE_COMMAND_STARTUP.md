# How to Run the Whole Project in a Single Command (No Docker Required)

The entire **Sree Murugan Stores ERP + SMS AI Companion** runs independently without Docker or external AI apps using one command from the project root:

```bash
npm run dev
```

---

## What `npm run dev` Starts Automatically

`scripts/dev.js` launches all 4 project services together:

1. **Local LLM (`http://127.0.0.1:11435`)**
   - Uses the bundled `ai-service/llama-bin/llama-server.exe` with the local `qwen2.5:1.5b-instruct` GGUF model (no Docker, no Ollama daemon, no paid API keys).
2. **SMS AI Service (`http://127.0.0.1:8000`)**
   - Uses the project-local `ai-service/.venv` Python environment (created automatically on first run if missing) running FastAPI + Codebase Indexer.
3. **Backend (`http://localhost:5000`)**
   - Runs `npm --prefix backend run dev` (Express + Supabase + SMS Gateway + Picking Service).
4. **Frontend (`http://localhost:5173`)**
   - Runs `npm --prefix frontend run dev` (React + Vite, automatically proxying `/api/*` to `:5000`).

Pressing **`Ctrl + C`** in the terminal cleanly stops all 4 processes together.
