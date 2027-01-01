import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { APP_DEFAULTS } from '../../config/constants';

const BRAND_GREEN = [21, 41, 29]; // #15291D
const BRAND_LIME = [212, 230, 100]; // #D4E664
const INK_DARK = [17, 24, 39];
const INK_MUTED = [100, 116, 139];

function formatIstTimestamp() {
  try {
    return new Date().toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }) + ' IST';
  } catch {
    return new Date().toISOString();
  }
}

function safeCell(val) {
  if (val === null || val === undefined) return '—';
  return String(val);
}

/**
 * Generate and download a styled A4 PDF report from an SMS Assistant `pdfReport` payload.
 *
 * @param {object} report
 * @param {string} report.title
 * @param {string} [report.subtitle]
 * @param {string} [report.category]
 * @param {Array<{label: string, value: string|number, tone?: 'default'|'success'|'warning'|'danger'}>} [report.summaryCards]
 * @param {Array<{heading?: string, paragraphs?: string[], bullets?: string[]}>} [report.sections]
 * @param {Array<{key: string, label: string, align?: 'left'|'right'|'center'}>} [report.columns]
 * @param {Array<object|Array>} [report.rows]
 * @param {string} [report.filename]
 */
export function generateSmsReportPdf(report) {
  if (!report) return;

  const columns = Array.isArray(report.columns) ? report.columns : [];
  const rows = Array.isArray(report.rows) ? report.rows : [];
  const orientation = columns.length >= 6 ? 'landscape' : 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // 1. Branded Header Banner
  doc.setFillColor(...BRAND_GREEN);
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setFillColor(...BRAND_LIME);
  doc.rect(0, 28, pageWidth, 1.8, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(APP_DEFAULTS.storeName || 'Sree Murugan Stores', margin, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(212, 230, 100);
  doc.text(report.category ? `SMS AI REPORT · ${String(report.category).toUpperCase()}` : 'SMS AI REPORT', margin, 17.5);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(String(report.title || 'Store Report'), pageWidth - margin, 12, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(220, 232, 224);
  doc.text(String(report.subtitle || `Generated ${formatIstTimestamp()}`), pageWidth - margin, 18, { align: 'right' });

  let cursorY = 36;

  // 2. Summary KPI Cards (up to 4 per row)
  const cards = Array.isArray(report.summaryCards) ? report.summaryCards.slice(0, 4) : [];
  if (cards.length > 0) {
    const gap = 4;
    const cardW = (contentWidth - gap * (cards.length - 1)) / cards.length;
    const cardH = 16;

    cards.forEach((card, idx) => {
      const x = margin + idx * (cardW + gap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(x, cursorY, cardW, cardH, 2, 2, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...INK_MUTED);
      doc.text(String(card.label || ''), x + 3, cursorY + 5.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      if (card.tone === 'danger') doc.setTextColor(220, 38, 38);
      else if (card.tone === 'warning') doc.setTextColor(217, 119, 6);
      else if (card.tone === 'success') doc.setTextColor(22, 163, 74);
      else doc.setTextColor(...INK_DARK);

      doc.text(String(card.value ?? '—'), x + 3, cursorY + 12.5);
    });

    cursorY += cardH + 6;
  }

  // 3. Styled Narrative / Insights Sections
  const sections = Array.isArray(report.sections) ? report.sections : [];
  for (const sec of sections) {
    if (cursorY > pageHeight - 30) {
      doc.addPage();
      cursorY = 18;
    }
    if (sec.heading) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(...BRAND_GREEN);
      doc.text(String(sec.heading), margin, cursorY);
      cursorY += 5;
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...INK_DARK);

    for (const p of sec.paragraphs || []) {
      const wrapped = doc.splitTextToSize(String(p), contentWidth);
      doc.text(wrapped, margin, cursorY);
      cursorY += wrapped.length * 4.3 + 2;
    }
    for (const b of sec.bullets || []) {
      const wrapped = doc.splitTextToSize(`• ${String(b)}`, contentWidth - 4);
      doc.text(wrapped, margin + 2, cursorY);
      cursorY += wrapped.length * 4.3 + 1.5;
    }
    cursorY += 2;
  }

  // 4. Full Paginated Data Table
  if (columns.length > 0 && rows.length > 0) {
    const head = [columns.map((c) => c.label)];
    const body = rows.map((row) =>
      columns.map((col, idx) => safeCell(Array.isArray(row) ? row[idx] : row?.[col.key]))
    );

    const columnStyles = {};
    columns.forEach((col, idx) => {
      if (col.align) columnStyles[idx] = { halign: col.align };
    });

    autoTable(doc, {
      startY: cursorY,
      head,
      body,
      theme: 'striped',
      margin: { left: margin, right: margin, bottom: 16 },
      styles: {
        fontSize: 8.5,
        cellPadding: 2.5,
        textColor: INK_DARK,
        overflow: 'linebreak',
      },
      headStyles: {
        fillColor: BRAND_GREEN,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.5,
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles,
      didParseCell(hookData) {
        if (hookData.section === 'body') {
          const txt = String(hookData.cell.raw || '').toUpperCase();
          if (txt === 'EXPIRED' || txt === 'OUT OF STOCK' || txt === 'CANCELLED') {
            hookData.cell.styles.textColor = [220, 38, 38];
            hookData.cell.styles.fontStyle = 'bold';
          } else if (txt === 'EXPIRING_SOON' || txt === 'LOW STOCK' || txt === 'TO_ORDER') {
            hookData.cell.styles.textColor = [217, 119, 6];
            hookData.cell.styles.fontStyle = 'bold';
          } else if (txt === 'VERIFIED' || txt === 'CONFIRMED' || txt === 'DELIVERED') {
            hookData.cell.styles.textColor = [22, 163, 74];
            hookData.cell.styles.fontStyle = 'bold';
          }
        }
      },
    });
  }

  // 5. Page Numbers Footer
  const totalPages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...INK_MUTED);
    doc.text(
      `${APP_DEFAULTS.storeName || 'Sree Murugan Stores'} ERP · Page ${p} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  const cleanName = String(report.filename || `${report.title || 'SMS-Report'}.pdf`)
    .replace(/[^a-zA-Z0-9._-]+/g, '-');
  doc.save(cleanName.endsWith('.pdf') ? cleanName : `${cleanName}.pdf`);
}
