from pathlib import Path
import tempfile

from app.indexer.codebase_indexer import CodebaseIndexer
from app.registry.erp_registry import ERP_MODULES, ERP_TOOLS, get_tool


def test_indexer_excludes_secrets_and_node_modules():
    with tempfile.TemporaryDirectory() as tmpdir:
        indexer = CodebaseIndexer(persist_dir=tmpdir, use_vector_db=False)
        files = indexer.discover_files()
        rel_paths = [p.relative_to(indexer.workspace_root).as_posix() for p in files]

        assert len(rel_paths) > 10, "Should discover ERP source and doc files"
        for rp in rel_paths:
            assert "node_modules" not in rp
            assert ".git" not in rp
            assert ".env" not in rp.lower()
            assert not rp.endswith("mockSeedData.js")
            assert not rp.endswith("seedData.js")


def test_indexer_incremental_refresh_and_search():
    with tempfile.TemporaryDirectory() as tmpdir:
        indexer = CodebaseIndexer(persist_dir=tmpdir, use_vector_db=False)
        first = indexer.refresh()
        assert first["total_files"] > 10
        assert first["added_files"] == first["total_files"]
        assert first["total_chunks"] > 20

        # Second refresh without file changes should skip all files
        second = indexer.refresh()
        assert second["added_files"] == 0
        assert second["updated_files"] == 0
        assert second["skipped_files"] == first["total_files"]

        # Search for rack map and supplier diagram
        rack_hits = indexer.search("RackMapPage locate", top_k=5)
        assert len(rack_hits) > 0
        assert any("rackMap" in hit["rel_path"] or "StockInventoryPage" in hit["rel_path"] for hit in rack_hits)

        sb_hits = indexer.search("loadDbFromSupabase products", top_k=5)
        assert len(sb_hits) > 0
        assert any("supabase" in hit["rel_path"].lower() for hit in sb_hits)


def test_erp_registry_permissions_and_confirmations():
    assert len(ERP_MODULES) >= 10
    assert len(ERP_TOOLS) >= 10

    for name in ("finalize_bill", "create_purchase_orders", "adjust_inventory_stock"):
        tool = get_tool(name)
        assert tool is not None
        assert tool["requires_confirmation"] is True

    nav = get_tool("navigate_erp")
    assert nav is not None
    assert nav["requires_confirmation"] is False
    assert nav["required_permission"] is None
