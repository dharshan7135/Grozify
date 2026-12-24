import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2 as CheckCircle,
  AlertTriangle as WarningTriangle,
  ChevronLeft as NavArrowLeft,
  ChevronRight as NavArrowRight,
  Volume2 as SoundHigh,
  MapPin,
  Package,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { smsApi } from '../../services/smsApi';
import { getErrorMessage } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { buildRackAnnouncement, announceProductLocation } from '../../utils/voiceAssistant';

export function PickingModal({ open, onClose, initialParams, initialSession }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { lang } = useLanguage();

  const [session, setSession] = useState(initialSession || null);
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [partialQty, setPartialQty] = useState('');
  const [filterText, setFilterText] = useState('');

  useEffect(() => {
    if (!open) return;
    if (initialSession) {
      setSession(initialSession);
      return;
    }
    if (!initialParams) return;
    setLoading(true);
    smsApi
      .createOrGetPickingSession(initialParams)
      .then((res) => setSession(res.data?.data || null))
      .catch((err) => toast.error(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [open, initialParams, initialSession]);

  const currentItem = session?.currentItem || session?.items?.[session?.currentIndex || 0] || null;

  useEffect(() => {
    if (open && currentItem) {
      announceProductLocation(currentItem, { lang: lang === 'ta' ? 'ta' : 'en' });
    }
  }, [open, currentItem?.productId, session?.currentIndex]);

  const speakCurrent = () => {
    if (!currentItem) return;
    announceProductLocation(currentItem, { lang: lang === 'ta' ? 'ta' : 'en' });
  };

  const handleMove = async (delta) => {
    if (!session || updating) return;
    const nextIdx = Math.max(0, Math.min((session.items?.length || 1) - 1, (session.currentIndex || 0) + delta));
    setUpdating(true);
    try {
      const res = await smsApi.navigatePickingSession(session.id, nextIdx);
      setSession(res.data?.data || session);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setUpdating(false);
    }
  };

  const handleMark = async (status) => {
    if (!session || !currentItem || updating) return;
    const payload = { status };
    if (status === 'PARTIAL') {
      const qty = Number(partialQty || 0);
      if (qty <= 0 || qty >= currentItem.requiredQty) {
        toast.error(`Enter partial qty between 1 and ${currentItem.requiredQty - 1}`);
        return;
      }
      payload.collectedQty = qty;
    }
    setUpdating(true);
    try {
      const res = await smsApi.updatePickingItem(session.id, currentItem.productId, payload);
      setSession(res.data?.data || session);
      setPartialQty('');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setUpdating(false);
    }
  };

  const items = session?.items || [];
  const filteredItems = filterText.trim()
    ? items.filter((i) => i.name.toLowerCase().includes(filterText.trim().toLowerCase()))
    : items;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Product Picking — ${session?.referenceNumber || ''}`}
      subtitle={
        session
          ? `Status: ${session.status} · Collected ${session.collectedCount}/${session.totalCount} · Remaining ${session.remainingCount}`
          : 'Loading picking session...'
      }
      size="lg"
    >
      {loading ? (
        <div className="py-8 text-center text-sm opacity-75">Loading rack locations from Supabase...</div>
      ) : !session ? (
        <div className="py-6 text-center text-sm opacity-75">No picking session available.</div>
      ) : (
        <div className="space-y-4 text-xs">
          {/* Active Item Card */}
          {currentItem && (
            <div
              className="rounded-xl border p-4 space-y-3"
              style={{ borderColor: 'var(--color-border-strong)', backgroundColor: 'var(--color-surface-subtle)' }}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] uppercase tracking-wider opacity-70">
                    Item {(session.currentIndex || 0) + 1} of {session.totalCount}
                  </div>
                  <div className="text-base font-bold">{currentItem.name}</div>
                  {currentItem.nameTa && <div className="text-xs opacity-75">{currentItem.nameTa}</div>}
                </div>
                <div className="text-right">
                  <div className="text-[11px] opacity-70">Qty to Pick</div>
                  <div className="text-xl font-bold font-mono-num">{currentItem.requiredQty}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold"
                  style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
                >
                  <Package className="h-3.5 w-3.5" />
                  {currentItem.rack || currentItem.rackNo
                    ? `Rack ${currentItem.rack || '-'} · Shelf/No ${currentItem.rackNo || '-'}`
                    : 'Rack location not assigned'}
                </span>
                <button
                  type="button"
                  onClick={speakCurrent}
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 hover:bg-[var(--color-surface-hover)] cursor-pointer"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  <SoundHigh className="h-3.5 w-3.5" /> Repeat Location
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose?.();
                    navigate(`/inventory?tab=racks&locate=${encodeURIComponent(currentItem.name)}`);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 hover:bg-[var(--color-surface-hover)] cursor-pointer"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  <MapPin className="h-3.5 w-3.5" /> Rack Map
                </button>
              </div>

              <div className="text-[11px] opacity-80">
                {buildRackAnnouncement(currentItem, { lang: lang === 'ta' ? 'ta' : 'en' })}
              </div>

              {/* Action Controls */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button variant="secondary" size="sm" disabled={updating || session.currentIndex <= 0} onClick={() => handleMove(-1)}>
                  <NavArrowLeft className="h-3.5 w-3.5" /> Prev
                </Button>
                <Button size="sm" loading={updating} onClick={() => handleMark('COLLECTED')}>
                  <CheckCircle className="h-3.5 w-3.5" /> Mark Collected
                </Button>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min="1"
                    max={Math.max(1, currentItem.requiredQty - 1)}
                    value={partialQty}
                    onChange={(e) => setPartialQty(e.target.value)}
                    placeholder="Qty"
                    className="w-16 rounded border px-2 py-1 text-xs"
                    style={{ borderColor: 'var(--color-border-strong)' }}
                  />
                  <Button variant="secondary" size="sm" loading={updating} onClick={() => handleMark('PARTIAL')}>
                    Partial
                  </Button>
                </div>
                <Button variant="danger" size="sm" loading={updating} onClick={() => handleMark('UNAVAILABLE')}>
                  <WarningTriangle className="h-3.5 w-3.5" /> Unavailable
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={updating || session.currentIndex >= items.length - 1}
                  onClick={() => handleMove(1)}
                >
                  Next <NavArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}

          {/* Checklist */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold">Pick List (Sorted by Rack)</div>
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Find product in list..."
                className="rounded border px-2.5 py-1 text-xs"
                style={{ borderColor: 'var(--color-border-strong)' }}
              />
            </div>
            <div className="max-h-52 overflow-y-auto border rounded-lg divide-y" style={{ borderColor: 'var(--color-border)' }}>
              {filteredItems.map((it) => (
                <div
                  key={it.productId}
                  onClick={() => {
                    const idx = items.findIndex((x) => x.productId === it.productId);
                    if (idx >= 0) handleMove(idx - (session.currentIndex || 0));
                  }}
                  className="p-2 flex items-center justify-between gap-2 hover:bg-[var(--color-surface-hover)] cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-medium truncate">{it.name}</div>
                    <div className="text-[11px] opacity-70">
                      Rack {it.rack || '-'} / {it.rackNo || '-'} · Req: {it.requiredQty} · Picked: {it.collectedQty}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold border" style={{ borderColor: 'var(--color-border)' }}>
                    {it.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
