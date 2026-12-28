const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const procs = [];
let shuttingDown = false;

function runNpm(args, useInherit = true) {
  if (process.platform === 'win32') {
    return spawn('cmd.exe', ['/c', 'npm.cmd', ...args], {
      cwd: root,
      stdio: useInherit ? 'inherit' : 'pipe',
    });
  }
  return spawn('npm', args, {
    cwd: root,
    stdio: useInherit ? 'inherit' : 'pipe',
  });
}

function ensureInstalled(dirName) {
  const pkgPath = path.join(root, dirName, 'package.json');
  const nmPath = path.join(root, dirName, 'node_modules');
  if (fs.existsSync(pkgPath) && !fs.existsSync(nmPath)) {
    console.log(`[SmartMart] Installing ${dirName} dependencies...`);
    if (process.platform === 'win32') {
      execFileSync('cmd.exe', ['/c', 'npm.cmd', '--prefix', dirName, 'install'], {
        cwd: root,
        stdio: 'inherit',
      });
    } else {
      execFileSync(npmCmd, ['--prefix', dirName, 'install'], {
        cwd: root,
        stdio: 'inherit',
      });
    }
  }
}

function ensureAiVenv() {
  const venvPy = process.platform === 'win32'
    ? path.join(root, 'ai-service', '.venv', 'Scripts', 'python.exe')
    : path.join(root, 'ai-service', '.venv', 'bin', 'python');
  if (fs.existsSync(venvPy)) return venvPy;

  const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
  console.log('[SmartMart] Creating ai-service/.venv and installing lightweight AI dependencies...');
  execFileSync(pyCmd, ['-m', 'venv', path.join(root, 'ai-service', '.venv')], { cwd: root, stdio: 'inherit' });
  execFileSync(
    venvPy,
    ['-m', 'pip', 'install', 'fastapi', 'uvicorn', 'pydantic-settings', 'httpx', 'python-multipart', 'pytest'],
    { cwd: root, stdio: 'inherit' }
  );
  return venvPy;
}

function findLocalGgufModel() {
  // 1. Check project-local ai-service/models/*.gguf first
  const localModelsDir = path.join(root, 'ai-service', 'models');
  if (fs.existsSync(localModelsDir)) {
    const gguf = fs.readdirSync(localModelsDir).find((f) => f.toLowerCase().endsWith('.gguf'));
    if (gguf) return path.join(localModelsDir, gguf);
  }

  // 2. Fallback to cached Qwen2.5-1.5B-Instruct GGUF blob
  const userProfile = process.env.USERPROFILE || process.env.HOME || '';
  const blobsDir = path.join(userProfile, '.ollama', 'models', 'blobs');
  const preferred = path.join(blobsDir, 'sha256-183715c435899236895da3869489cc30ac241476b4971a20285b1a462818a5b4');
  if (fs.existsSync(preferred)) return preferred;
  if (!fs.existsSync(blobsDir)) return null;

  let best = null;
  let bestSize = 100 * 1024 * 1024;
  for (const name of fs.readdirSync(blobsDir)) {
    const full = path.join(blobsDir, name);
    try {
      const st = fs.statSync(full);
      if (st.isFile() && st.size > bestSize) {
        best = full;
        bestSize = st.size;
      }
    } catch {
      // ignore
    }
  }
  return best;
}

const http = require('http');

function checkHttp(url, timeoutMs = 1200) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForLlmReady(url, maxAttempts = 30) {
  for (let i = 0; i < maxAttempts; i += 1) {
    if (shuttingDown) return;
    const ok = await checkHttp(url, 1000);
    if (ok) {
      console.log('[Local LLM] Model loaded and ready on http://127.0.0.1:11435');
      return;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

async function startLocalLlm() {
  if (process.env.SKIP_AI === 'true') return;
  if (await checkHttp('http://127.0.0.1:11435/health')) {
    console.log('[SmartMart] Local LLM already running on http://127.0.0.1:11435');
    return;
  }

  const llamaServer = path.join(
    root,
    'ai-service',
    'llama-bin',
    process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'
  );
  const gguf = findLocalGgufModel();
  if (!fs.existsSync(llamaServer) || !gguf) {
    if (await checkHttp('http://127.0.0.1:11434/api/tags')) {
      console.log('[SmartMart] Using running Ollama on http://127.0.0.1:11434');
      return;
    }
    console.warn('[SmartMart] Local LLM binary or .gguf model not found; attempting Ollama fallback...');
    const ollamaProc = spawn('ollama', ['serve'], { stdio: 'ignore' });
    ollamaProc.on('error', () => {
      console.warn('[SmartMart] Ollama not installed. Place a .gguf model in ai-service/models/.');
    });
    procs.push(ollamaProc);
    return;
  }

  console.log(`[SmartMart] Starting self-contained Local LLM (http://127.0.0.1:11435) using ${path.basename(gguf)}...`);
  const llmProc = spawn(
    llamaServer,
    ['-m', gguf, '--host', '127.0.0.1', '--port', '11435', '-c', '4096'],
    { cwd: path.join(root, 'ai-service', 'llama-bin'), stdio: ['ignore', 'ignore', 'pipe'] }
  );
  if (llmProc.stderr) {
    llmProc.stderr.on('data', (chunk) => {
      const msg = chunk.toString();
      if (/error|failed/i.test(msg)) {
        console.error(`[Local LLM] ${msg.trim()}`);
      }
    });
  }
  llmProc.on('exit', (code) => {
    if (!shuttingDown && code && code !== 0) {
      console.error(`[SmartMart] Local LLM exited with code ${code}`);
    }
  });
  procs.push(llmProc);
  waitForLlmReady('http://127.0.0.1:11435/health');
}

async function startAiService() {
  if (process.env.SKIP_AI === 'true') return;
  if (await checkHttp('http://127.0.0.1:8000/health')) {
    console.log('[SmartMart] SMS AI Service already running on http://127.0.0.1:8000');
    return;
  }
  const venvPy = ensureAiVenv();
  console.log('[SmartMart] Starting SMS AI Service (http://127.0.0.1:8000)...');
  const aiProc = spawn(
    venvPy,
    ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000', '--reload', '--reload-dir', 'app'],
    {
      cwd: path.join(root, 'ai-service'),
      stdio: 'inherit',
    }
  );
  aiProc.on('exit', (code) => {
    if (!shuttingDown && code && code !== 0) {
      console.error(`[SmartMart] AI Service exited with code ${code}`);
    }
  });
  procs.push(aiProc);
}

function startService(name, dirName) {
  const child = runNpm(['--prefix', dirName, 'run', 'dev'], true);
  child.on('exit', (code) => {
    if (!shuttingDown && code && code !== 0) {
      console.error(`[SmartMart] ${name} exited with code ${code}`);
    }
  });
  procs.push(child);
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const p of procs) {
    if (!p.pid) continue;
    try {
      p.kill('SIGTERM');
      if (process.platform === 'win32') {
        const killer = spawn('taskkill', ['/pid', String(p.pid), '/t', '/f'], { stdio: 'ignore' });
        killer.on('error', () => {});
      }
    } catch {
      // ignore already exited processes
    }
  }
  setTimeout(() => process.exit(0), 250);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

(async () => {
  ensureInstalled('backend');
  ensureInstalled('frontend');

  console.log('[SmartMart] Starting Sree Murugan Stores ERP (Zero-Docker, Single Command):');
  console.log('  - Local LLM:   http://127.0.0.1:11435');
  console.log('  - AI Service:  http://127.0.0.1:8000');
  console.log('  - Backend:     http://localhost:5000');
  console.log('  - Frontend:    http://localhost:5173');

  await startLocalLlm();
  await startAiService();
  if (process.env.SKIP_BACKEND !== 'true') {
    if (await checkHttp('http://127.0.0.1:5000/api/health')) {
      console.log('[SmartMart] Backend already running on http://localhost:5000');
    } else {
      startService('Backend', 'backend');
    }
  }
  startService('Frontend', 'frontend');
})();
