import hashlib
import json
import re
from dataclasses import dataclass, asdict
from pathlib import Path
from typing import Any

from app.config import settings

try:
    import chromadb
    from chromadb.utils import embedding_functions

    HAS_CHROMA = True
except ImportError:
    HAS_CHROMA = False


ROUTE_RE = re.compile(r"""(?:path\s*=\s*["']([^"']+)["']|router\.(get|post|put|patch|delete)\s*\(\s*["']([^"']+)["'])""")
SUPABASE_TABLE_RE = re.compile(r"""\.from\(\s*["']([a-zA-Z0-9_]+)["']\s*\)""")
EXPORT_SYMBOL_RE = re.compile(r"""export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class)\s+([A-Za-z0-9_]+)""")
COMMONJS_EXPORT_RE = re.compile(r"""(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\(""")


@dataclass
class CodeChunk:
    chunk_id: str
    rel_path: str
    area: str
    module: str
    start_line: int
    end_line: int
    symbols: list[str]
    routes: list[str]
    tables: list[str]
    content: str
    file_hash: str


def _is_denied(path: Path, root: Path) -> bool:
    rel_parts = path.relative_to(root).parts
    for part in rel_parts[:-1]:
        if part in settings.denied_dir_names or part.startswith("."):
            return True
    name = path.name
    lower = name.lower()
    if lower.startswith(".env"):
        return True
    for pattern in settings.denied_file_patterns:
        if lower == pattern.lower() or lower.endswith(pattern.lower()):
            return True
    return False


def _classify_path(rel_path: str) -> tuple[str, str]:
    norm = rel_path.replace("\\", "/")
    parts = norm.split("/")
    if norm.startswith("frontend/src/modules/"):
        module = parts[3] if len(parts) > 3 else "frontend"
        return "frontend-module", module
    if norm.startswith("frontend/src/"):
        return f"frontend-{parts[2] if len(parts) > 2 else 'core'}", "frontend"
    if norm.startswith("backend/src/supabase/"):
        return "backend-supabase", "supabase"
    if norm.startswith("backend/src/"):
        return f"backend-{parts[2] if len(parts) > 2 else 'core'}", parts[2] if len(parts) > 2 else "backend"
    if norm.startswith("docs/"):
        return "docs", "docs"
    return "other", "other"


def _extract_metadata(text: str) -> tuple[list[str], list[str], list[str]]:
    routes: list[str] = []
    for m in ROUTE_RE.finditer(text):
        if m.group(1):
            routes.append(m.group(1))
        elif m.group(2) and m.group(3):
            routes.append(f"{m.group(2).upper()} {m.group(3)}")

    tables = sorted(set(SUPABASE_TABLE_RE.findall(text)))

    symbols = list(dict.fromkeys(EXPORT_SYMBOL_RE.findall(text) + COMMONJS_EXPORT_RE.findall(text)))
    return symbols[:25], list(dict.fromkeys(routes))[:25], tables[:25]


def _chunk_text(
    text: str,
    rel_path: str,
    area: str,
    module: str,
    file_hash: str,
    max_chars: int,
    overlap_chars: int,
) -> list[CodeChunk]:
    lines = text.splitlines()
    if not lines:
        return []

    chunks: list[CodeChunk] = []
    idx = 0
    chunk_num = 0
    total_lines = len(lines)

    while idx < total_lines:
        buf: list[str] = []
        char_count = 0
        start_line = idx + 1
        end_line = start_line

        while idx < total_lines:
            line = lines[idx]
            next_len = len(line) + 1
            if buf and char_count + next_len > max_chars:
                break
            buf.append(line)
            char_count += next_len
            end_line = idx + 1
            idx += 1

        chunk_body = "\n".join(buf)
        symbols, routes, tables = _extract_metadata(chunk_body)
        chunk_id = f"{rel_path}::L{start_line}-L{end_line}::{chunk_num}"
        chunks.append(
            CodeChunk(
                chunk_id=chunk_id,
                rel_path=rel_path,
                area=area,
                module=module,
                start_line=start_line,
                end_line=end_line,
                symbols=symbols,
                routes=routes,
                tables=tables,
                content=chunk_body,
                file_hash=file_hash,
            )
        )
        chunk_num += 1

        if idx >= total_lines:
            break

        # Step back for overlap
        overlap = 0
        back = idx - 1
        while back > start_line - 1 and overlap < overlap_chars:
            overlap += len(lines[back]) + 1
            back -= 1
        idx = max(back + 1, start_line)

    return chunks


class CodebaseIndexer:
    """Allowlist-based local codebase indexer with incremental refresh and vector retrieval."""

    def __init__(
        self,
        workspace_root: str | None = None,
        persist_dir: str | None = None,
        use_vector_db: bool = True,
    ) -> None:
        self.workspace_root = Path(workspace_root or settings.erp_workspace_root).resolve()
        self.persist_dir = Path(persist_dir or settings.chroma_persist_dir).resolve()
        self.manifest_path = self.persist_dir / "index_manifest.json"
        self.chunks_cache_path = self.persist_dir / "chunks_cache.json"
        self.use_vector_db = use_vector_db and HAS_CHROMA

        self._collection = None
        self._chunks: dict[str, CodeChunk] = {}
        self._manifest: dict[str, dict[str, Any]] = {}

        self.persist_dir.mkdir(parents=True, exist_ok=True)
        self._load_state()

    def _get_collection(self):
        if not self.use_vector_db:
            return None
        if self._collection is None:
            client = chromadb.PersistentClient(path=str(self.persist_dir / "chroma"))
            ef = embedding_functions.DefaultEmbeddingFunction()
            self._collection = client.get_or_create_collection(
                name="sms_erp_codebase",
                embedding_function=ef,
                metadata={"hnsw:space": "cosine"},
            )
        return self._collection

    def _load_state(self) -> None:
        if self.manifest_path.exists():
            try:
                self._manifest = json.loads(self.manifest_path.read_text(encoding="utf-8"))
            except Exception:
                self._manifest = {}
        if self.chunks_cache_path.exists():
            try:
                raw = json.loads(self.chunks_cache_path.read_text(encoding="utf-8"))
                self._chunks = {c["chunk_id"]: CodeChunk(**c) for c in raw}
            except Exception:
                self._chunks = {}

    def _save_state(self) -> None:
        self.manifest_path.write_text(json.dumps(self._manifest, indent=2), encoding="utf-8")
        self.chunks_cache_path.write_text(
            json.dumps([asdict(c) for c in self._chunks.values()], ensure_ascii=False),
            encoding="utf-8",
        )

    def discover_files(self) -> list[Path]:
        discovered: list[Path] = []
        for rel_dir in settings.allowed_dirs:
            base = self.workspace_root / rel_dir
            if not base.exists() or not base.is_dir():
                continue
            for path in base.rglob("*"):
                if not path.is_file():
                    continue
                if path.suffix.lower() not in settings.allowed_extensions:
                    continue
                if _is_denied(path, self.workspace_root):
                    continue
                if path.stat().st_size > settings.max_file_bytes:
                    continue
                discovered.append(path)
        return sorted(discovered)

    def refresh(self, force: bool = False) -> dict[str, Any]:
        files = self.discover_files()
        seen_rel_paths: set[str] = set()
        added_files = 0
        updated_files = 0
        skipped_files = 0
        removed_files = 0

        collection = self._get_collection()

        for path in files:
            rel_path = path.relative_to(self.workspace_root).as_posix()
            seen_rel_paths.add(rel_path)

            raw_bytes = path.read_bytes()
            file_hash = hashlib.sha256(raw_bytes).hexdigest()
            prev = self._manifest.get(rel_path)

            if not force and prev and prev.get("hash") == file_hash:
                skipped_files += 1
                continue

            if prev:
                updated_files += 1
                old_ids = prev.get("chunk_ids", [])
                for cid in old_ids:
                    self._chunks.pop(cid, None)
                if collection is not None and old_ids:
                    collection.delete(ids=old_ids)
            else:
                added_files += 1

            text = raw_bytes.decode("utf-8", errors="ignore")
            area, module = _classify_path(rel_path)
            chunks = _chunk_text(
                text=text,
                rel_path=rel_path,
                area=area,
                module=module,
                file_hash=file_hash,
                max_chars=settings.chunk_max_chars,
                overlap_chars=settings.chunk_overlap_chars,
            )

            chunk_ids: list[str] = []
            if chunks:
                for c in chunks:
                    self._chunks[c.chunk_id] = c
                    chunk_ids.append(c.chunk_id)

                if collection is not None:
                    docs = [
                        f"File: {c.rel_path} (L{c.start_line}-L{c.end_line}) | Area: {c.area} | Module: {c.module}\n"
                        f"Symbols: {', '.join(c.symbols)}\nRoutes: {', '.join(c.routes)}\nTables: {', '.join(c.tables)}\n\n"
                        f"{c.content}"
                        for c in chunks
                    ]
                    metas = [
                        {
                            "rel_path": c.rel_path,
                            "area": c.area,
                            "module": c.module,
                            "start_line": c.start_line,
                            "end_line": c.end_line,
                        }
                        for c in chunks
                    ]
                    collection.upsert(ids=chunk_ids, documents=docs, metadatas=metas)

            self._manifest[rel_path] = {
                "hash": file_hash,
                "area": area,
                "module": module,
                "chunk_ids": chunk_ids,
            }

        # Prune deleted files
        stale_paths = [p for p in list(self._manifest.keys()) if p not in seen_rel_paths]
        for rel_path in stale_paths:
            removed_files += 1
            old_ids = self._manifest.pop(rel_path, {}).get("chunk_ids", [])
            for cid in old_ids:
                self._chunks.pop(cid, None)
            if collection is not None and old_ids:
                collection.delete(ids=old_ids)

        self._save_state()

        return {
            "total_files": len(seen_rel_paths),
            "added_files": added_files,
            "updated_files": updated_files,
            "skipped_files": skipped_files,
            "removed_files": removed_files,
            "total_chunks": len(self._chunks),
            "vector_db_active": collection is not None,
        }

    def search(self, query: str, top_k: int = 5, module: str | None = None) -> list[dict[str, Any]]:
        if not self._chunks:
            self.refresh()

        collection = self._get_collection()
        if collection is not None and self._chunks:
            where = {"module": module} if module else None
            res = collection.query(query_texts=[query], n_results=top_k, where=where)
            ids = (res.get("ids") or [[]])[0]
            distances = (res.get("distances") or [[]])[0]
            results: list[dict[str, Any]] = []
            for cid, dist in zip(ids, distances):
                chunk = self._chunks.get(cid)
                if not chunk:
                    continue
                results.append(
                    {
                        "chunk_id": chunk.chunk_id,
                        "rel_path": chunk.rel_path,
                        "area": chunk.area,
                        "module": chunk.module,
                        "start_line": chunk.start_line,
                        "end_line": chunk.end_line,
                        "symbols": chunk.symbols,
                        "routes": chunk.routes,
                        "tables": chunk.tables,
                        "score": round(1.0 - float(dist), 4),
                        "snippet": chunk.content[:600],
                    }
                )
            return results

        # Lightweight lexical fallback when ChromaDB is unavailable
        tokens = [t for t in re.findall(r"[a-zA-Z0-9_]+", query.lower()) if len(t) > 1]
        scored: list[tuple[float, CodeChunk]] = []
        for chunk in self._chunks.values():
            if module and chunk.module != module:
                continue
            haystack = f"{chunk.rel_path} {' '.join(chunk.symbols)} {' '.join(chunk.routes)} {chunk.content}".lower()
            unique_hits = sum(10.0 for tok in tokens if tok in haystack)
            freq_hits = sum(min(haystack.count(tok), 3) for tok in tokens)
            hits = unique_hits + freq_hits
            if hits > 0:
                scored.append((float(hits), chunk))

        scored.sort(key=lambda pair: pair[0], reverse=True)
        return [
            {
                "chunk_id": c.chunk_id,
                "rel_path": c.rel_path,
                "area": c.area,
                "module": c.module,
                "start_line": c.start_line,
                "end_line": c.end_line,
                "symbols": c.symbols,
                "routes": c.routes,
                "tables": c.tables,
                "score": score,
                "snippet": c.content[:600],
            }
            for score, c in scored[:top_k]
        ]

    def stats(self) -> dict[str, Any]:
        by_area: dict[str, int] = {}
        for info in self._manifest.values():
            area = info.get("area", "other")
            by_area[area] = by_area.get(area, 0) + 1
        return {
            "workspace_root": str(self.workspace_root),
            "indexed_files": len(self._manifest),
            "total_chunks": len(self._chunks),
            "by_area": by_area,
            "vector_db_active": self.use_vector_db,
        }
