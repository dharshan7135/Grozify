import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  StickyNote,
  Plus,
  Search,
  Pin,
  Trash2,
  Link2,
  Network,
  Download,
  Hash,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Highlighter,
  Palette,
  Undo2,
  Redo2,
  RemoveFormatting,
  GripVertical,
  BarChart3,
  ReceiptText,
  RefreshCw,
  Radio,
  Lock,
  ExternalLink,
} from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { Button } from '../../components/ui/Button';
import { api } from '../../services/api';
import { formatINR } from '../../utils/formatters';
import { useToast } from '../../contexts/ToastContext';
import { useLanguage } from '../../contexts/LanguageContext';

const STORAGE_KEY = 'smartmart_zettelkasten_notes_v1';

const ZETTEL_TYPES = {
  fleeting: { label: 'Quick Note', color: '#d97706' },
  permanent: { label: 'Idea', color: '#16a34a' },
  literature: { label: 'Reference', color: '#0284c7' },
  sop: { label: 'Store Rule', color: '#7c3aed' },
};

const TEXT_COLORS = ['#15291D', '#dc2626', '#2563eb', '#16a34a', '#d97706', '#7c3aed'];
const HIGHLIGHT_COLORS = ['transparent', '#fef08a', '#bbf7d0', '#bfdbfe', '#fecaca', '#e9d5ff'];

function stripHtml(html) {
  if (!html) return '';
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeNoteHtml(raw) {
  if (!raw) return '';
  const str = String(raw);
  // If legacy plain/markdown text without HTML tags, convert basic line breaks to <p>
  if (!/<[a-z][\s\S]*>/i.test(str)) {
    return str
      .split('\n')
      .map((line) => {
        const t = line.trim();
        if (!t) return '<p><br></p>';
        if (t.startsWith('### ')) return `<h3>${t.slice(4)}</h3>`;
        if (t.startsWith('## ')) return `<h2>${t.slice(3)}</h2>`;
        if (t.startsWith('# ')) return `<h1>${t.slice(2)}</h1>`;
        return `<p>${t
          .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
          .replace(/\*([^*]+)\*/g, '<em>$1</em>')
          .replace(/\[\[([^\]]+)\]\]/g, '<span class="zettel-link" data-zettel-link="$1" contenteditable="false">$1</span>')}</p>`;
      })
      .join('');
  }
  return str
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}

function extractWikiLinks(html) {
  const seen = new Set();
  const out = [];
  const str = String(html || '');

  for (const m of str.matchAll(/data-zettel-link="([^"]+)"/gi)) {
    const title = m[1].trim();
    if (title && !seen.has(title.toLowerCase())) {
      seen.add(title.toLowerCase());
      out.push(title);
    }
  }
  for (const m of str.matchAll(/\[\[([^\]]+)\]\]/g)) {
    const title = m[1].trim();
    if (title && !seen.has(title.toLowerCase())) {
      seen.add(title.toLowerCase());
      out.push(title);
    }
  }
  return out;
}

function extractTags(html, manualTags = []) {
  const set = new Set(manualTags.map((t) => String(t).replace(/^#/, '').toLowerCase()).filter(Boolean));
  const plain = stripHtml(html);
  for (const m of plain.matchAll(/(?:^|\s)#([a-zA-Z0-9_-]{2,30})/g)) {
    set.add(m[1].toLowerCase());
  }
  return Array.from(set);
}

function makeZettelId(existingNotes) {
  const now = new Date();
  const prefix = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const todayCount = existingNotes.filter((n) => String(n.zettelId || '').startsWith(prefix)).length;
  return `${prefix}-${String(todayCount + 1).padStart(3, '0')}`;
}

function buildMetricDisplay(kind, ref, live) {
  const kpis = live?.kpis || {};
  const exp = live?.expiry || {};
  const products = live?.products || [];
  const invoices = live?.invoices || [];

  switch (kind) {
    case 'expiry_alerts': {
      const expired = exp.expiredCount ?? 0;
      const soon = (exp.within7DaysCount ?? 0) + (exp.within15DaysCount ?? 0) + (exp.within30DaysCount ?? 0);
      return `⏳ Expiry Alerts (30d): ${expired} expired, ${soon} expiring`;
    }
    case 'expired_batches':
      return `🚨 Expired Batches: ${exp.expiredCount ?? 0}`;
    case 'low_stock':
      return `📦 Low-Stock Products: ${kpis.lowStockCount ?? 0}`;
    case 'today_sales':
      return `💰 Today's Sales: ${formatINR(kpis.todaySales ?? 0)} (${kpis.todayInvoices ?? 0} bills)`;
    case 'pending_orders':
      return `🛒 Pending Online Orders: ${kpis.pendingOrdersCount ?? 0}`;
    case 'product_stock': {
      const prod = products.find((p) => String(p.id) === String(ref));
      if (!prod) return null;
      return `📦 ${prod.name}: ${prod.availableStock ?? 0} in stock (${formatINR(prod.sellingPrice ?? 0)})`;
    }
    case 'invoice': {
      const inv = invoices.find(
        (s) => String(s.id) === String(ref) || String(s.invoiceNumber) === String(ref)
      );
      if (!inv) return null;
      return `🧾 ${inv.invoiceNumber || `#${inv.id}`} · ${formatINR(inv.grandTotal ?? inv.totalAmount ?? 0)} · ${inv.status || 'COMPLETED'}`;
    }
    default:
      return null;
  }
}

function syncDynamicMetricsInHtml(html, live) {
  if (!html || !String(html).includes('data-metric-kind')) return html;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return html;
    let changed = false;
    const chips = root.querySelectorAll('[data-metric-kind]');
    chips.forEach((el) => {
      const mode = el.getAttribute('data-metric-mode') || 'dynamic';
      if (mode !== 'dynamic') return;
      const kind = el.getAttribute('data-metric-kind');
      const ref = el.getAttribute('data-metric-ref') || '';
      const nextText = buildMetricDisplay(kind, ref, live);
      if (nextText) {
        const badge = '<span class="zettel-mode-tag">LIVE</span>';
        const nextHtml = `${badge} ${nextText}`;
        if (el.innerHTML !== nextHtml) {
          el.innerHTML = nextHtml;
          changed = true;
        }
      }
    });
    return changed ? root.innerHTML : html;
  } catch {
    return html;
  }
}

function buildStarterNotes() {
  const ts = new Date().toISOString();
  return [
    {
      id: 'z-1',
      zettelId: '20270102-001',
      title: 'Store Knowledge Index',
      type: 'permanent',
      pinned: true,
      tags: ['index'],
      content:
        '<h3>Welcome to Notes</h3><p>Write and style your store notes just like <strong>Microsoft Word</strong> — use <strong>Bold</strong>, <em>Italic</em>, <u>Underline</u>, colors, headings, and lists.</p><ul><li>Click <strong>Link Note</strong> above to connect notes together.</li><li>Type <strong>#tags</strong> like #suppliers or #expiry anywhere to organize.</li></ul><p><strong>Quick Links:</strong> <span class="zettel-link" data-zettel-link="Supplier Credit &amp; Reorder Rules" contenteditable="false">Supplier Credit &amp; Reorder Rules</span> &nbsp; <span class="zettel-link" data-zettel-link="Daily Opening &amp; Expiry Check" contenteditable="false">Daily Opening &amp; Expiry Check</span></p>',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'z-2',
      zettelId: '20270102-002',
      title: 'Supplier Credit & Reorder Rules',
      type: 'sop',
      pinned: false,
      tags: ['suppliers', 'pricing'],
      content:
        '<h3>Reorder Guidelines</h3><ul><li>Keep fast-moving staples (<strong>Ponni Rice</strong>, <strong>Cooking Oil</strong>, <strong>Toor Dal</strong>) above minimum stock.</li><li>Review supplier POs every morning before <strong>10:30 AM</strong>.</li></ul><p>Related: <span class="zettel-link" data-zettel-link="Store Knowledge Index" contenteditable="false">Store Knowledge Index</span></p>',
      createdAt: ts,
      updatedAt: ts,
    },
    {
      id: 'z-3',
      zettelId: '20270102-003',
      title: 'Daily Opening & Expiry Check',
      type: 'fleeting',
      pinned: false,
      tags: ['expiry', 'daily-ops'],
      content:
        '<h3>Morning Routine</h3><ol><li>Check <strong>Expiry Alerts</strong> for batches expiring within <strong>7 days</strong>.</li><li>Run 10–15% clearance discount on near-expiry items.</li></ol><p>See also: <span class="zettel-link" data-zettel-link="Store Knowledge Index" contenteditable="false">Store Knowledge Index</span></p>',
      createdAt: ts,
      updatedAt: ts,
    },
  ];
}

function loadInitialNotes() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((n) => ({ ...n, content: sanitizeNoteHtml(n.content) }));
      }
    }
  } catch {
    // ignore
  }
  return buildStarterNotes();
}

function ZettelGraphView({ notes, activeNoteId, onSelectNote }) {
  const width = 680;
  const height = 400;
  const cx = width / 2;
  const cy = height / 2;

  const { nodes, edges } = useMemo(() => {
    const count = Math.max(notes.length, 1);
    const radiusX = Math.min(230, 105 + count * 14);
    const radiusY = Math.min(145, 80 + count * 9);
    const positioned = notes.map((n, idx) => {
      if (count === 1) return { ...n, x: cx, y: cy };
      const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
      return { ...n, x: cx + Math.cos(angle) * radiusX, y: cy + Math.sin(angle) * radiusY };
    });
    const byTitle = new Map(positioned.map((n) => [n.title.trim().toLowerCase(), n]));
    const linkEdges = [];
    for (const src of positioned) {
      for (const targetTitle of extractWikiLinks(src.content)) {
        const dst = byTitle.get(targetTitle.toLowerCase());
        if (dst && dst.id !== src.id) linkEdges.push({ from: src, to: dst });
      }
    }
    return { nodes: positioned, edges: linkEdges };
  }, [notes]);

  return (
    <div className="erp-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold flex items-center gap-1.5">
          <Network className="h-4 w-4" />
          Connected Notes ({nodes.length} notes · {edges.length} links)
        </span>
        <span className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
          Click any dot to open that note
        </span>
      </div>
      <div className="w-full overflow-hidden rounded-xl border" style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}>
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-[320px] sm:h-[400px]">
          {edges.map((e, idx) => (
            <line
              key={idx}
              x1={e.from.x}
              y1={e.from.y}
              x2={e.to.x}
              y2={e.to.y}
              stroke="#16a34a"
              strokeWidth={1.6}
              strokeOpacity={0.45}
            />
          ))}
          {nodes.map((node) => {
            const meta = ZETTEL_TYPES[node.type] || ZETTEL_TYPES.fleeting;
            const isActive = node.id === activeNoteId;
            const r = isActive ? 13 : 9;
            return (
              <g key={node.id} className="cursor-pointer" onClick={() => onSelectNote(node.id)}>
                <circle cx={node.x} cy={node.y} r={r} fill={meta.color} stroke="#fff" strokeWidth={isActive ? 2.5 : 1.5} />
                <text
                  x={node.x}
                  y={node.y + r + 14}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight={isActive ? '700' : '500'}
                  fill="currentColor"
                  style={{ color: 'var(--color-ink)' }}
                >
                  {node.title.length > 22 ? `${node.title.slice(0, 20)}…` : node.title}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function NotesPage() {
  const toast = useToast();
  const { lang } = useLanguage();
  const navigate = useNavigate();
  const [notes, setNotes] = useState(loadInitialNotes);
  const [activeId, setActiveId] = useState(() => loadInitialNotes()[0]?.id || null);
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [showGraph, setShowGraph] = useState(false);
  const [mobileShowList, setMobileShowList] = useState(false);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [dataMenuOpen, setDataMenuOpen] = useState(null); // 'metric' | 'invoice' | null
  const [insertMode, setInsertMode] = useState('dynamic'); // 'dynamic' | 'static'
  const [dataSearch, setDataSearch] = useState('');
  const [liveData, setLiveData] = useState({ kpis: {}, expiry: {}, products: [], invoices: [] });
  const [syncingLive, setSyncingLive] = useState(false);
  const [selectedChip, setSelectedChip] = useState(null); // { uid, kind, mode, ref }
  const [colorMenu, setColorMenu] = useState(null); // 'text' | 'bg' | null
  const [draggedNoteId, setDraggedNoteId] = useState(null);
  const [dropZone, setDropZone] = useState(null); // { type: 'note'|'section', key: string }
  const editorRef = useRef(null);

  const refreshLiveErp = useCallback(async (silent = false) => {
    setSyncingLive(true);
    try {
      const [dashRes, expRes, salesRes, prodRes] = await Promise.allSettled([
        api.get('/analytics/dashboard'),
        api.get('/expiry/dashboard'),
        api.get('/pos/sales?limit=25'),
        api.get('/products?limit=40'),
      ]);
      const nextLive = {
        kpis: dashRes.status === 'fulfilled' ? dashRes.value?.data?.data?.kpis || {} : {},
        expiry: expRes.status === 'fulfilled' ? expRes.value?.data?.data?.summary || {} : {},
        invoices: salesRes.status === 'fulfilled' ? salesRes.value?.data?.data?.items || salesRes.value?.data?.data || [] : [],
        products: prodRes.status === 'fulfilled' ? prodRes.value?.data?.data?.items || prodRes.value?.data?.data || [] : [],
      };
      setLiveData(nextLive);
      setNotes((prev) =>
        prev.map((n) => {
          const synced = syncDynamicMetricsInHtml(n.content, nextLive);
          return synced !== n.content ? { ...n, content: synced } : n;
        })
      );
      if (!silent) toast.success('Live ERP data synced into dynamic notes');
    } catch {
      if (!silent) toast.error('Could not refresh live ERP data');
    } finally {
      setSyncingLive(false);
    }
  }, [toast]);

  useEffect(() => {
    refreshLiveErp(true);
  }, [refreshLiveErp]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
    } catch {
      // ignore
    }
  }, [notes]);

  const activeNote = useMemo(
    () => notes.find((n) => n.id === activeId) || notes[0] || null,
    [notes, activeId]
  );

  // Sync editor DOM when switching active note or after live dynamic chip refresh
  useEffect(() => {
    if (editorRef.current && activeNote) {
      const safe = sanitizeNoteHtml(activeNote.content);
      const isFocused = document.activeElement === editorRef.current;
      if (!isFocused && editorRef.current.innerHTML !== safe) {
        editorRef.current.innerHTML = safe;
      }
    }
  }, [activeNote?.id, activeNote?.content, showGraph, mobileShowList]);

  const notesByTitleLower = useMemo(
    () => new Map(notes.map((n) => [n.title.trim().toLowerCase(), n])),
    [notes]
  );

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter((n) => {
      const noteTags = extractTags(n.content, n.tags);
      if (tagFilter && !noteTags.includes(tagFilter)) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        stripHtml(n.content).toLowerCase().includes(q) ||
        noteTags.some((tg) => tg.includes(q))
      );
    });
  }, [notes, search, tagFilter]);

  const pinnedNotes = useMemo(() => filteredNotes.filter((n) => Boolean(n.pinned)), [filteredNotes]);
  const normalNotes = useMemo(() => filteredNotes.filter((n) => !n.pinned), [filteredNotes]);

  const moveNote = (dragId, targetId = null, targetPinned = null) => {
    if (!dragId || dragId === targetId) return;
    setNotes((prev) => {
      const dragIndex = prev.findIndex((n) => n.id === dragId);
      if (dragIndex === -1) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(dragIndex, 1);

      let nextPinned = Boolean(moved.pinned);
      if (targetId) {
        const targetObj = copy.find((n) => n.id === targetId);
        if (targetObj) nextPinned = Boolean(targetObj.pinned);
      } else if (typeof targetPinned === 'boolean') {
        nextPinned = targetPinned;
      }

      const updated = { ...moved, pinned: nextPinned, updatedAt: new Date().toISOString() };
      if (targetId) {
        const insertIdx = copy.findIndex((n) => n.id === targetId);
        if (insertIdx !== -1) {
          copy.splice(insertIdx, 0, updated);
          return copy;
        }
      }
      copy.push(updated);
      return copy;
    });
  };

  const { outgoingLinks, backlinks } = useMemo(() => {
    if (!activeNote) return { outgoingLinks: [], backlinks: [] };
    const out = extractWikiLinks(activeNote.content).map((title) => ({
      title,
      note: notesByTitleLower.get(title.toLowerCase()) || null,
    }));
    const activeTitleLower = activeNote.title.trim().toLowerCase();
    const back = notes.filter(
      (n) =>
        n.id !== activeNote.id &&
        extractWikiLinks(n.content).some((t) => t.toLowerCase() === activeTitleLower)
    );
    return { outgoingLinks: out, backlinks: back };
  }, [activeNote, notes, notesByTitleLower]);

  const createNote = (presetTitle = '', presetType = 'fleeting') => {
    const nowIso = new Date().toISOString();
    const id = `z-${Date.now()}`;
    const newNote = {
      id,
      zettelId: makeZettelId(notes),
      title: presetTitle || 'New Note',
      type: presetType,
      pinned: false,
      tags: [],
      content: presetTitle ? `<h3>${presetTitle}</h3><p><br></p>` : '<p><br></p>',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setNotes((prev) => [newNote, ...prev]);
    setActiveId(id);
    setShowGraph(false);
    setMobileShowList(false);
    return newNote;
  };

  const updateActiveNote = (patch) => {
    if (!activeNote) return;
    setNotes((prev) =>
      prev.map((n) =>
        n.id === activeNote.id ? { ...n, ...patch, updatedAt: new Date().toISOString() } : n
      )
    );
  };

  const deleteNote = (id) => {
    const remaining = notes.filter((n) => n.id !== id);
    setNotes(remaining);
    if (activeId === id) setActiveId(remaining[0]?.id || null);
    toast.success('Note deleted');
  };

  const handleOpenOrCreateLink = (title) => {
    const existing = notesByTitleLower.get(title.trim().toLowerCase());
    if (existing) {
      setActiveId(existing.id);
      setShowGraph(false);
      setMobileShowList(false);
    } else {
      createNote(title.trim(), 'permanent');
      toast.success(`Created "${title.trim()}"`);
    }
  };

  const execFormat = (command, value = null) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    document.execCommand(command, false, value);
    updateActiveNote({ content: editorRef.current.innerHTML });
  };

  const insertNoteLinkChip = (targetTitle) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    const safeTitle = targetTitle.replace(/"/g, '&quot;');
    const html = `<span class="zettel-link" data-zettel-link="${safeTitle}" contenteditable="false">${targetTitle}</span>&nbsp;`;
    document.execCommand('insertHTML', false, html);
    updateActiveNote({ content: editorRef.current.innerHTML });
    setLinkPickerOpen(false);
  };

  const insertMetricChip = (kind, ref = '', fallbackText = '') => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    const uid = `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const display = buildMetricDisplay(kind, ref, liveData) || fallbackText || kind;
    const modeLabel = insertMode === 'dynamic' ? 'LIVE' : 'STATIC';
    const safeRef = String(ref || '').replace(/"/g, '&quot;');
    const html = `<span class="zettel-metric" data-metric-uid="${uid}" data-metric-kind="${kind}" data-metric-mode="${insertMode}" data-metric-ref="${safeRef}" contenteditable="false"><span class="zettel-mode-tag">${modeLabel}</span> ${display}</span>&nbsp;`;
    document.execCommand('insertHTML', false, html);
    updateActiveNote({ content: editorRef.current.innerHTML });
    setDataMenuOpen(null);
    setDataSearch('');
  };

  const toggleSelectedChipMode = (uid) => {
    if (!editorRef.current || !activeNote) return;
    const chip = editorRef.current.querySelector(`[data-metric-uid="${uid}"]`);
    if (!chip) return;
    const curMode = chip.getAttribute('data-metric-mode') || 'dynamic';
    const nextMode = curMode === 'dynamic' ? 'static' : 'dynamic';
    chip.setAttribute('data-metric-mode', nextMode);
    const kind = chip.getAttribute('data-metric-kind');
    const ref = chip.getAttribute('data-metric-ref') || '';
    const tagEl = chip.querySelector('.zettel-mode-tag');
    if (tagEl) tagEl.textContent = nextMode === 'dynamic' ? 'LIVE' : 'STATIC';
    if (nextMode === 'dynamic') {
      const updated = buildMetricDisplay(kind, ref, liveData);
      if (updated) chip.innerHTML = `<span class="zettel-mode-tag">LIVE</span> ${updated}`;
    }
    updateActiveNote({ content: editorRef.current.innerHTML });
    setSelectedChip((s) => (s ? { ...s, mode: nextMode } : null));
    toast.success(`Marked as ${nextMode === 'dynamic' ? 'Dynamic (Live)' : 'Static (Frozen)'}`);
  };

  const exportWordDoc = () => {
    if (!activeNote) return;
    const htmlDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${activeNote.title}</title><style>body{font-family:Calibri,Arial,sans-serif;line-height:1.5;color:#111827;padding:24px;}h1,h2,h3{color:#15291D;}</style></head><body><h1>${activeNote.title}</h1>${activeNote.content}</body></html>`;
    const blob = new Blob([htmlDoc], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeNote.title.replace(/[^a-z0-9]+/gi, '-') || 'note'}.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <style>{`
        .zettel-wysiwyg h1 { font-size: 1.45rem; font-weight: 800; margin: 0.45rem 0; color: var(--color-ink); }
        .zettel-wysiwyg h2 { font-size: 1.2rem; font-weight: 700; margin: 0.4rem 0; color: var(--color-ink); }
        .zettel-wysiwyg h3 { font-size: 1.05rem; font-weight: 700; margin: 0.35rem 0; color: var(--color-accent-text, var(--color-ink)); }
        .zettel-wysiwyg p { margin: 0.25rem 0; }
        .zettel-wysiwyg ul { list-style: disc; padding-left: 1.35rem; margin: 0.35rem 0; }
        .zettel-wysiwyg ol { list-style: decimal; padding-left: 1.35rem; margin: 0.35rem 0; }
        .zettel-wysiwyg .zettel-link {
          display: inline-flex;
          align-items: center;
          padding: 1px 7px;
          border-radius: 6px;
          font-size: 0.78rem;
          font-weight: 600;
          background: rgba(22, 163, 74, 0.14);
          color: #15803d;
          border: 1px solid rgba(22, 163, 74, 0.35);
          cursor: pointer;
          user-select: none;
        }
        .zettel-wysiwyg .zettel-metric {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 2px 8px;
          border-radius: 8px;
          font-size: 0.78rem;
          font-weight: 600;
          cursor: pointer;
          user-select: none;
          margin: 1px 2px;
        }
        .zettel-wysiwyg .zettel-metric[data-metric-mode="dynamic"] {
          background: rgba(2, 132, 199, 0.12);
          color: #0369a1;
          border: 1px solid rgba(2, 132, 199, 0.35);
        }
        .zettel-wysiwyg .zettel-metric[data-metric-mode="static"] {
          background: rgba(100, 116, 139, 0.14);
          color: #334155;
          border: 1px solid rgba(100, 116, 139, 0.35);
        }
        .zettel-wysiwyg .zettel-mode-tag {
          font-size: 0.62rem;
          font-weight: 800;
          letter-spacing: 0.04em;
          padding: 1px 4px;
          border-radius: 4px;
          background: rgba(255, 255, 255, 0.85);
          color: inherit;
        }
      `}</style>

      <PageHeader
        breadcrumbs={[{ label: 'Workspace' }, { label: lang === 'ta' ? 'குறிப்புகள்' : 'Notes' }]}
        title={lang === 'ta' ? 'குறிப்புகள்' : 'Notes'}
        subtitle="Simple MS Word-style rich notes — format visually, add #tags, and link notes together."
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={showGraph ? 'primary' : 'secondary'}
              onClick={() => setShowGraph((v) => !v)}
            >
              <Network className="h-3.5 w-3.5" />
              <span>{showGraph ? 'Back to Notes' : 'Graph'}</span>
            </Button>
            <Button size="sm" onClick={() => createNote()}>
              <Plus className="h-3.5 w-3.5" />
              <span>New Note</span>
            </Button>
          </div>
        }
      />

      {showGraph ? (
        <ZettelGraphView
          notes={notes}
          activeNoteId={activeNote?.id}
          onSelectNote={(id) => {
            setActiveId(id);
            setShowGraph(false);
            setMobileShowList(false);
          }}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Mobile Toggle Bar (< lg) */}
          <div className="flex lg:hidden items-center justify-between gap-2">
            <Button size="sm" variant="secondary" onClick={() => setMobileShowList((v) => !v)}>
              <StickyNote className="h-3.5 w-3.5" />
              <span>{mobileShowList ? 'Back to Editor' : `All Notes (${filteredNotes.length})`}</span>
            </Button>
            {tagFilter && (
              <button type="button" onClick={() => setTagFilter('')} className="text-xs font-semibold text-red-600 cursor-pointer">
                Clear #{tagFilter} ×
              </button>
            )}
          </div>

          {/* Left: Clean Note List */}
          <aside className={`lg:col-span-4 space-y-2.5 ${mobileShowList ? 'block' : 'hidden lg:block'}`}>
            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--color-ink-muted)' }} />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search notes or #tags..."
                className="w-full rounded-xl border pl-8 pr-3 py-2 text-xs"
              />
            </div>

            {tagFilter && (
              <div className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs border" style={{ backgroundColor: 'var(--color-accent-soft)', borderColor: 'var(--color-border)' }}>
                <span>Filtered by <strong>#{tagFilter}</strong></span>
                <button type="button" onClick={() => setTagFilter('')} className="font-bold cursor-pointer">×</button>
              </div>
            )}

            <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-0.5">
              {[
                { key: 'pinned', title: 'Pinned', isPinned: true, items: pinnedNotes, emptyHint: 'Drag notes here to pin' },
                { key: 'normal', title: 'Notes', isPinned: false, items: normalNotes, emptyHint: 'Drag notes here to unpin' },
              ].map((section) => {
                const isSectionOver = dropZone?.type === 'section' && dropZone?.key === section.key;
                return (
                  <div
                    key={section.key}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDropZone({ type: 'section', key: section.key });
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget)) {
                        setDropZone((d) => (d?.key === section.key ? null : d));
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const dragId = draggedNoteId || e.dataTransfer.getData('text/plain');
                      moveNote(dragId, null, section.isPinned);
                      setDraggedNoteId(null);
                      setDropZone(null);
                    }}
                    className="rounded-xl border p-2 space-y-1.5 transition-colors"
                    style={{
                      backgroundColor: isSectionOver ? 'var(--color-accent-soft)' : 'var(--color-surface-subtle)',
                      borderColor: isSectionOver ? 'var(--color-accent)' : 'var(--color-border)',
                    }}
                  >
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--color-ink-muted)' }}>
                        {section.isPinned && <Pin className="h-3 w-3 text-amber-500" />}
                        <span>{section.title}</span>
                      </span>
                      <span className="text-[10px] font-mono-num opacity-70" style={{ color: 'var(--color-ink-muted)' }}>
                        {section.items.length}
                      </span>
                    </div>

                    {section.items.length === 0 ? (
                      <div
                        className="rounded-lg border border-dashed py-3 px-2 text-center text-[11px]"
                        style={{ borderColor: 'var(--color-border-strong)', color: 'var(--color-ink-muted)' }}
                      >
                        {section.emptyHint}
                      </div>
                    ) : (
                      section.items.map((n) => {
                        const isActive = activeNote?.id === n.id;
                        const meta = ZETTEL_TYPES[n.type] || ZETTEL_TYPES.fleeting;
                        const isNoteOver = dropZone?.type === 'note' && dropZone?.key === n.id;
                        return (
                          <div
                            key={n.id}
                            draggable
                            onDragStart={(e) => {
                              setDraggedNoteId(n.id);
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', n.id);
                            }}
                            onDragEnd={() => {
                              setDraggedNoteId(null);
                              setDropZone(null);
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (draggedNoteId !== n.id) {
                                setDropZone({ type: 'note', key: n.id });
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const dragId = draggedNoteId || e.dataTransfer.getData('text/plain');
                              moveNote(dragId, n.id, section.isPinned);
                              setDraggedNoteId(null);
                              setDropZone(null);
                            }}
                            onClick={() => {
                              setActiveId(n.id);
                              setMobileShowList(false);
                            }}
                            className={`w-full text-left rounded-xl border p-2.5 transition-all cursor-pointer select-none ${
                              draggedNoteId === n.id ? 'opacity-50' : ''
                            }`}
                            style={{
                              backgroundColor: isActive ? 'var(--color-surface-hover)' : 'var(--color-surface)',
                              borderColor: isNoteOver || isActive ? 'var(--color-accent)' : 'var(--color-border)',
                              boxShadow: isNoteOver ? '0 0 0 2px var(--color-accent)' : undefined,
                            }}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <GripVertical className="h-3.5 w-3.5 shrink-0 opacity-45 cursor-grab" />
                                <span className="text-xs font-bold truncate" style={{ color: 'var(--color-ink)' }}>
                                  {n.title || 'Untitled'}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {n.pinned && <Pin className="h-3 w-3 text-amber-500" />}
                                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.color }} title={meta.label} />
                              </div>
                            </div>
                            <p className="text-[11px] truncate mt-1 pl-5 opacity-70" style={{ color: 'var(--color-ink-muted)' }}>
                              {stripHtml(n.content) || 'Empty note...'}
                            </p>
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })}
            </div>
          </aside>

          {/* Right: MS Word-Style WYSIWYG Note Canvas */}
          <section className={`lg:col-span-8 ${mobileShowList ? 'hidden lg:block' : 'block'}`}>
            {activeNote ? (
              <div className="erp-card p-3.5 sm:p-5 space-y-3">
                {/* Top Action Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    value={activeNote.type}
                    onChange={(e) => updateActiveNote({ type: e.target.value })}
                    className="rounded-lg border px-2.5 py-1 text-xs font-medium"
                    aria-label="Note category"
                  >
                    {Object.entries(ZETTEL_TYPES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* Live Data / Expiry / Stock Marking */}
                    <div className="relative">
                      <Button
                        size="sm"
                        variant={dataMenuOpen === 'metric' ? 'primary' : 'secondary'}
                        onClick={() => {
                          setDataMenuOpen((v) => (v === 'metric' ? null : 'metric'));
                          setLinkPickerOpen(false);
                        }}
                      >
                        <BarChart3 className="h-3.5 w-3.5" />
                        <span>Mark Data</span>
                      </Button>
                      {dataMenuOpen === 'metric' && (
                        <div
                          className="absolute right-0 mt-1.5 w-72 rounded-xl border p-2.5 z-30 shadow-xl space-y-2"
                          style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border-strong)' }}
                        >
                          <div className="flex items-center justify-between gap-2 pb-1.5 border-b" style={{ borderColor: 'var(--color-border)' }}>
                            <span className="text-[11px] font-bold">Mode:</span>
                            <div className="flex rounded-lg border p-0.5 text-[11px]" style={{ borderColor: 'var(--color-border)' }}>
                              <button
                                type="button"
                                onClick={() => setInsertMode('dynamic')}
                                className="px-2 py-0.5 rounded-md font-semibold cursor-pointer"
                                style={{
                                  backgroundColor: insertMode === 'dynamic' ? '#0284c7' : 'transparent',
                                  color: insertMode === 'dynamic' ? '#fff' : 'var(--color-ink-muted)',
                                }}
                              >
                                Dynamic (Live)
                              </button>
                              <button
                                type="button"
                                onClick={() => setInsertMode('static')}
                                className="px-2 py-0.5 rounded-md font-semibold cursor-pointer"
                                style={{
                                  backgroundColor: insertMode === 'static' ? '#475569' : 'transparent',
                                  color: insertMode === 'static' ? '#fff' : 'var(--color-ink-muted)',
                                }}
                              >
                                Static (Frozen)
                              </button>
                            </div>
                          </div>

                          <div className="space-y-1">
                            {[
                              { kind: 'expiry_alerts', label: 'Expiry Alerts (30d)' },
                              { kind: 'expired_batches', label: 'Expired Batches Count' },
                              { kind: 'low_stock', label: 'Low-Stock Products' },
                              { kind: 'today_sales', label: "Today's Sales & Bills" },
                              { kind: 'pending_orders', label: 'Pending Online Orders' },
                            ].map((item) => (
                              <button
                                key={item.kind}
                                type="button"
                                onClick={() => insertMetricChip(item.kind, '', item.label)}
                                className="w-full text-left px-2 py-1.5 rounded-lg text-xs hover:bg-[var(--color-surface-hover)] flex items-center justify-between cursor-pointer"
                              >
                                <span>{item.label}</span>
                                <span className="text-[10px] opacity-65">+ Insert</span>
                              </button>
                            ))}
                          </div>

                          <div className="pt-1.5 border-t space-y-1" style={{ borderColor: 'var(--color-border)' }}>
                            <input
                              type="search"
                              value={dataSearch}
                              onChange={(e) => setDataSearch(e.target.value)}
                              placeholder="Mark specific product stock..."
                              className="w-full rounded-lg border px-2 py-1 text-xs"
                            />
                            <div className="max-h-32 overflow-y-auto space-y-0.5">
                              {(liveData.products || [])
                                .filter((p) => !dataSearch || String(p.name || '').toLowerCase().includes(dataSearch.toLowerCase()))
                                .slice(0, 8)
                                .map((p) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onClick={() => insertMetricChip('product_stock', p.id, p.name)}
                                    className="w-full text-left px-2 py-1 rounded text-[11px] hover:bg-[var(--color-surface-hover)] flex items-center justify-between cursor-pointer"
                                  >
                                    <span className="truncate">{p.name}</span>
                                    <span className="font-mono-num opacity-70 shrink-0 ml-1">{p.availableStock ?? 0}</span>
                                  </button>
                                ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Invoice Marking */}
                    <div className="relative">
                      <Button
                        size="sm"
                        variant={dataMenuOpen === 'invoice' ? 'primary' : 'secondary'}
                        onClick={() => {
                          setDataMenuOpen((v) => (v === 'invoice' ? null : 'invoice'));
                          setLinkPickerOpen(false);
                        }}
                      >
                        <ReceiptText className="h-3.5 w-3.5" />
                        <span>Invoice</span>
                      </Button>
                      {dataMenuOpen === 'invoice' && (
                        <div
                          className="absolute right-0 mt-1.5 w-72 rounded-xl border p-2.5 z-30 shadow-xl space-y-2"
                          style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border-strong)' }}
                        >
                          <div className="flex items-center justify-between gap-2 pb-1.5 border-b" style={{ borderColor: 'var(--color-border)' }}>
                            <span className="text-[11px] font-bold">Mode:</span>
                            <div className="flex rounded-lg border p-0.5 text-[11px]" style={{ borderColor: 'var(--color-border)' }}>
                              <button
                                type="button"
                                onClick={() => setInsertMode('dynamic')}
                                className="px-2 py-0.5 rounded-md font-semibold cursor-pointer"
                                style={{
                                  backgroundColor: insertMode === 'dynamic' ? '#0284c7' : 'transparent',
                                  color: insertMode === 'dynamic' ? '#fff' : 'var(--color-ink-muted)',
                                }}
                              >
                                Dynamic
                              </button>
                              <button
                                type="button"
                                onClick={() => setInsertMode('static')}
                                className="px-2 py-0.5 rounded-md font-semibold cursor-pointer"
                                style={{
                                  backgroundColor: insertMode === 'static' ? '#475569' : 'transparent',
                                  color: insertMode === 'static' ? '#fff' : 'var(--color-ink-muted)',
                                }}
                              >
                                Static
                              </button>
                            </div>
                          </div>

                          <input
                            type="search"
                            value={dataSearch}
                            onChange={(e) => setDataSearch(e.target.value)}
                            placeholder="Search invoice #..."
                            className="w-full rounded-lg border px-2 py-1 text-xs"
                          />

                          <div className="max-h-48 overflow-y-auto space-y-1">
                            {(liveData.invoices || []).length === 0 ? (
                              <div className="text-[11px] py-3 text-center" style={{ color: 'var(--color-ink-muted)' }}>
                                No invoices loaded.
                              </div>
                            ) : (
                              (liveData.invoices || [])
                                .filter((s) => !dataSearch || String(s.invoiceNumber || '').toLowerCase().includes(dataSearch.toLowerCase()))
                                .slice(0, 12)
                                .map((inv) => (
                                  <button
                                    key={inv.id}
                                    type="button"
                                    onClick={() => insertMetricChip('invoice', inv.id, inv.invoiceNumber)}
                                    className="w-full text-left px-2 py-1.5 rounded-lg text-xs hover:bg-[var(--color-surface-hover)] flex items-center justify-between gap-2 cursor-pointer"
                                  >
                                    <span className="font-mono-num font-semibold truncate">{inv.invoiceNumber || `#${inv.id}`}</span>
                                    <span className="font-mono-num shrink-0">{formatINR(inv.grandTotal ?? inv.totalAmount ?? 0)}</span>
                                  </button>
                                ))
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => refreshLiveErp(false)}
                      className="p-1.5 rounded-lg border cursor-pointer"
                      style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-muted)' }}
                      title="Refresh dynamic live data"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${syncingLive ? 'animate-spin' : ''}`} />
                    </button>

                    <div className="relative">
                      <Button size="sm" variant="secondary" onClick={() => setLinkPickerOpen((v) => !v)}>
                        <Link2 className="h-3.5 w-3.5" />
                        <span>Link Note</span>
                      </Button>
                      {linkPickerOpen && (
                        <div
                          className="absolute right-0 mt-1.5 w-56 rounded-xl border p-2 z-30 shadow-xl max-h-56 overflow-y-auto space-y-1"
                          style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border-strong)' }}
                        >
                          <div className="text-[10px] font-semibold uppercase px-1.5" style={{ color: 'var(--color-ink-muted)' }}>
                            Insert link to note
                          </div>
                          {notes
                            .filter((n) => n.id !== activeNote.id)
                            .map((n) => (
                              <button
                                key={n.id}
                                type="button"
                                onClick={() => insertNoteLinkChip(n.title)}
                                className="w-full text-left px-2 py-1.5 rounded-lg text-xs hover:bg-[var(--color-surface-hover)] truncate cursor-pointer"
                              >
                                {n.title}
                              </button>
                            ))}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => updateActiveNote({ pinned: !activeNote.pinned })}
                      className="p-1.5 rounded-lg border cursor-pointer"
                      style={{
                        borderColor: 'var(--color-border)',
                        color: activeNote.pinned ? '#d97706' : 'var(--color-ink-muted)',
                      }}
                      title={activeNote.pinned ? 'Unpin' : 'Pin to top'}
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={exportWordDoc}
                      className="p-1.5 rounded-lg border cursor-pointer"
                      style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-muted)' }}
                      title="Export to Word (.doc)"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => deleteNote(activeNote.id)}
                      className="p-1.5 rounded-lg border cursor-pointer text-red-600 hover:bg-red-500/10"
                      style={{ borderColor: 'var(--color-border)' }}
                      title="Delete note"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Note Title */}
                <input
                  type="text"
                  value={activeNote.title}
                  onChange={(e) => updateActiveNote({ title: e.target.value })}
                  placeholder="Note title..."
                  className="w-full text-lg font-bold rounded-xl border px-3 py-2"
                />

                {/* MS Word-Style Formatting Ribbon */}
                <div
                  className="flex flex-wrap items-center gap-1 rounded-xl border px-2 py-1.5"
                  style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}
                >
                  <select
                    defaultValue="P"
                    onChange={(e) => execFormat('formatBlock', e.target.value)}
                    className="rounded-md border px-2 py-1 text-xs font-medium mr-1"
                    aria-label="Text style"
                  >
                    <option value="P">Normal</option>
                    <option value="H1">Heading 1</option>
                    <option value="H2">Heading 2</option>
                    <option value="H3">Heading 3</option>
                  </select>

                  {[
                    { icon: Bold, cmd: 'bold', title: 'Bold (Ctrl+B)' },
                    { icon: Italic, cmd: 'italic', title: 'Italic (Ctrl+I)' },
                    { icon: Underline, cmd: 'underline', title: 'Underline (Ctrl+U)' },
                    { icon: Strikethrough, cmd: 'strikeThrough', title: 'Strikethrough' },
                  ].map((b) => (
                    <button
                      key={b.cmd}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        execFormat(b.cmd);
                      }}
                      className="p-1.5 rounded-md hover:bg-[var(--color-surface-hover)] cursor-pointer"
                      title={b.title}
                    >
                      <b.icon className="h-3.5 w-3.5" />
                    </button>
                  ))}

                  <span className="h-4 w-px mx-0.5 bg-[var(--color-border-strong)]" />

                  {/* Text Color Picker */}
                  <div className="relative">
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setColorMenu((m) => (m === 'text' ? null : 'text'));
                      }}
                      className="p-1.5 rounded-md hover:bg-[var(--color-surface-hover)] cursor-pointer"
                      title="Text Color"
                    >
                      <Palette className="h-3.5 w-3.5" />
                    </button>
                    {colorMenu === 'text' && (
                      <div className="absolute left-0 mt-1 p-1.5 rounded-lg border flex gap-1 z-30 shadow-lg" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border-strong)' }}>
                        {TEXT_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              execFormat('foreColor', c);
                              setColorMenu(null);
                            }}
                            className="h-5 w-5 rounded-full border cursor-pointer"
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Highlight Color Picker */}
                  <div className="relative">
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setColorMenu((m) => (m === 'bg' ? null : 'bg'));
                      }}
                      className="p-1.5 rounded-md hover:bg-[var(--color-surface-hover)] cursor-pointer"
                      title="Highlight Color"
                    >
                      <Highlighter className="h-3.5 w-3.5" />
                    </button>
                    {colorMenu === 'bg' && (
                      <div className="absolute left-0 mt-1 p-1.5 rounded-lg border flex gap-1 z-30 shadow-lg" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border-strong)' }}>
                        {HIGHLIGHT_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              execFormat('hiliteColor', c);
                              setColorMenu(null);
                            }}
                            className="h-5 w-5 rounded-full border cursor-pointer"
                            style={{ backgroundColor: c === 'transparent' ? '#ffffff' : c }}
                            title={c === 'transparent' ? 'No highlight' : c}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  <span className="h-4 w-px mx-0.5 bg-[var(--color-border-strong)]" />

                  {[
                    { icon: List, cmd: 'insertUnorderedList', title: 'Bullet List' },
                    { icon: ListOrdered, cmd: 'insertOrderedList', title: 'Numbered List' },
                    { icon: AlignLeft, cmd: 'justifyLeft', title: 'Align Left' },
                    { icon: AlignCenter, cmd: 'justifyCenter', title: 'Align Center' },
                    { icon: AlignRight, cmd: 'justifyRight', title: 'Align Right' },
                  ].map((b) => (
                    <button
                      key={b.cmd}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        execFormat(b.cmd);
                      }}
                      className="p-1.5 rounded-md hover:bg-[var(--color-surface-hover)] cursor-pointer"
                      title={b.title}
                    >
                      <b.icon className="h-3.5 w-3.5" />
                    </button>
                  ))}

                  <span className="h-4 w-px mx-0.5 bg-[var(--color-border-strong)]" />

                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      execFormat('undo');
                    }}
                    className="p-1.5 rounded-md hover:bg-[var(--color-surface-hover)] cursor-pointer"
                    title="Undo"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      execFormat('redo');
                    }}
                    className="p-1.5 rounded-md hover:bg-[var(--color-surface-hover)] cursor-pointer"
                    title="Redo"
                  >
                    <Redo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      execFormat('removeFormat');
                    }}
                    className="p-1.5 rounded-md hover:bg-[var(--color-surface-hover)] cursor-pointer"
                    title="Clear Formatting"
                  >
                    <RemoveFormatting className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Selected Data / Invoice Chip Inspector */}
                {selectedChip && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                    style={{ backgroundColor: 'var(--color-accent-soft)', borderColor: 'var(--color-border-strong)' }}
                  >
                    <div className="flex items-center gap-2">
                      {selectedChip.mode === 'dynamic' ? (
                        <Radio className="h-3.5 w-3.5 text-sky-600" />
                      ) : (
                        <Lock className="h-3.5 w-3.5 text-slate-600" />
                      )}
                      <span>
                        Selected <strong>{selectedChip.kind.replace(/_/g, ' ')}</strong> ·{' '}
                        <strong>{selectedChip.mode === 'dynamic' ? 'Dynamic (Updates Live)' : 'Static (Frozen)'}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="secondary" onClick={() => toggleSelectedChipMode(selectedChip.uid)}>
                        Switch to {selectedChip.mode === 'dynamic' ? 'Static' : 'Dynamic'}
                      </Button>
                      {(selectedChip.kind === 'invoice' || selectedChip.kind === 'expiry_alerts' || selectedChip.kind === 'expired_batches') && (
                        <Button
                          size="sm"
                          onClick={() => {
                            if (selectedChip.kind === 'invoice') navigate('/sales');
                            else navigate('/inventory?tab=expiry');
                          }}
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>Open</span>
                        </Button>
                      )}
                      <button type="button" onClick={() => setSelectedChip(null)} className="px-1.5 font-bold cursor-pointer">
                        ×
                      </button>
                    </div>
                  </div>
                )}

                {/* Live WYSIWYG Document Surface */}
                <div
                  ref={editorRef}
                  contentEditable
                  suppressContentEditableWarning
                  onInput={(e) => updateActiveNote({ content: e.currentTarget.innerHTML })}
                  onClick={(e) => {
                    const linkEl = e.target.closest('[data-zettel-link]');
                    if (linkEl) {
                      const target = linkEl.getAttribute('data-zettel-link');
                      if (target) handleOpenOrCreateLink(target);
                      return;
                    }
                    const metricEl = e.target.closest('[data-metric-kind]');
                    if (metricEl) {
                      setSelectedChip({
                        uid: metricEl.getAttribute('data-metric-uid') || '',
                        kind: metricEl.getAttribute('data-metric-kind') || '',
                        mode: metricEl.getAttribute('data-metric-mode') || 'dynamic',
                        ref: metricEl.getAttribute('data-metric-ref') || '',
                      });
                    } else {
                      setSelectedChip(null);
                    }
                  }}
                  className="zettel-wysiwyg w-full rounded-xl border p-4 min-h-[300px] text-sm leading-relaxed outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
                  style={{
                    backgroundColor: 'var(--color-surface)',
                    borderColor: 'var(--color-border-strong)',
                    color: 'var(--color-ink)',
                  }}
                />

                {/* Connected Notes & Tags Footer */}
                {(backlinks.length > 0 || outgoingLinks.length > 0 || extractTags(activeNote.content, activeNote.tags).length > 0) && (
                  <div className="pt-3 border-t flex flex-wrap items-center gap-2 text-xs" style={{ borderColor: 'var(--color-border)' }}>
                    {backlinks.map((b) => (
                      <button
                        key={`bl-${b.id}`}
                        type="button"
                        onClick={() => setActiveId(b.id)}
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 border cursor-pointer hover:opacity-80"
                        style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}
                        title="Backlink (links to this note)"
                      >
                        <Link2 className="h-3 w-3 text-emerald-600" />
                        <span>← {b.title}</span>
                      </button>
                    ))}
                    {outgoingLinks.map((o) => (
                      <button
                        key={`ol-${o.title}`}
                        type="button"
                        onClick={() => handleOpenOrCreateLink(o.title)}
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 border cursor-pointer hover:opacity-80"
                        style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}
                        title={o.note ? 'Open linked note' : 'Click to create this note'}
                      >
                        <Link2 className="h-3 w-3 text-sky-600" />
                        <span>→ {o.title}</span>
                      </button>
                    ))}
                    {extractTags(activeNote.content, activeNote.tags).map((tg) => (
                      <button
                        key={`tg-${tg}`}
                        type="button"
                        onClick={() => {
                          setTagFilter(tg);
                          setMobileShowList(true);
                        }}
                        className="inline-flex items-center gap-0.5 rounded-full px-2.5 py-1 border cursor-pointer"
                        style={{ backgroundColor: 'var(--color-accent-soft)', borderColor: 'var(--color-border)' }}
                      >
                        <Hash className="h-3 w-3 opacity-70" />
                        <span>{tg}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="erp-card p-10 text-center space-y-3">
                <StickyNote className="h-8 w-8 mx-auto opacity-50" />
                <p className="text-sm font-medium">No note selected</p>
                <Button size="sm" onClick={() => createNote()}>
                  <Plus className="h-3.5 w-3.5" /> Create Note
                </Button>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
