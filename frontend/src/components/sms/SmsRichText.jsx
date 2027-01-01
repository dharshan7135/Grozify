import React from 'react';

/**
 * Strip markdown/formatting markers so Piper TTS / Web Speech reads natural prose.
 */
export function stripMarkdownForTts(text) {
  if (!text) return '';
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[•▪◦]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const STATUS_BADGE_MAP = {
  EXPIRED: { bg: 'rgba(220, 38, 38, 0.14)', color: '#dc2626', border: 'rgba(220, 38, 38, 0.32)' },
  'OUT OF STOCK': { bg: 'rgba(220, 38, 38, 0.14)', color: '#dc2626', border: 'rgba(220, 38, 38, 0.32)' },
  CRITICAL: { bg: 'rgba(220, 38, 38, 0.14)', color: '#dc2626', border: 'rgba(220, 38, 38, 0.32)' },
  'LOW STOCK': { bg: 'rgba(217, 119, 6, 0.15)', color: '#d97706', border: 'rgba(217, 119, 6, 0.35)' },
  EXPIRING_SOON: { bg: 'rgba(217, 119, 6, 0.15)', color: '#d97706', border: 'rgba(217, 119, 6, 0.35)' },
  VERIFIED: { bg: 'rgba(22, 163, 74, 0.14)', color: '#16a34a', border: 'rgba(22, 163, 74, 0.32)' },
  CONFIRMED: { bg: 'rgba(22, 163, 74, 0.14)', color: '#16a34a', border: 'rgba(22, 163, 74, 0.32)' },
  DELIVERED: { bg: 'rgba(22, 163, 74, 0.14)', color: '#16a34a', border: 'rgba(22, 163, 74, 0.32)' },
  COMPLETED: { bg: 'rgba(22, 163, 74, 0.14)', color: '#16a34a', border: 'rgba(22, 163, 74, 0.32)' },
  'IN STOCK': { bg: 'rgba(22, 163, 74, 0.14)', color: '#16a34a', border: 'rgba(22, 163, 74, 0.32)' },
};

function renderHighlightedPlainText(segment, keyPrefix) {
  // Highlight currency (₹1,250.00), percentages (18.5%), and uppercase ERP status tags
  const tokenRe = /(₹\s?[\d,]+(?:\.\d{1,2})?|\b\d+(?:\.\d+)?%|\b(?:EXPIRED|OUT OF STOCK|LOW STOCK|EXPIRING_SOON|CRITICAL|VERIFIED|CONFIRMED|DELIVERED|COMPLETED|IN STOCK)\b)/g;
  const parts = segment.split(tokenRe);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('₹')) {
      return (
        <span
          key={`${keyPrefix}-cur-${idx}`}
          className="font-mono-num font-bold"
          style={{ color: 'var(--color-accent-text, #16a34a)' }}
        >
          {part}
        </span>
      );
    }
    if (/^\d+(?:\.\d+)?%$/.test(part)) {
      return (
        <span
          key={`${keyPrefix}-pct-${idx}`}
          className="font-mono-num font-semibold"
          style={{ color: '#0284c7' }}
        >
          {part}
        </span>
      );
    }
    const badge = STATUS_BADGE_MAP[part];
    if (badge) {
      return (
        <span
          key={`${keyPrefix}-st-${idx}`}
          className="inline-block rounded px-1.5 py-0.2 text-[10px] font-bold tracking-wide align-middle mx-0.5"
          style={{
            backgroundColor: badge.bg,
            color: badge.color,
            border: `1px solid ${badge.border}`,
          }}
        >
          {part.replace(/_/g, ' ')}
        </span>
      );
    }
    return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>;
  });
}

function renderInline(text, keyPrefix = 'in', enableHighlights = true) {
  if (!text) return null;
  const inlineRe = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|~~[^~]+~~|`[^`]+`|\[[^\]]+\]\((?:https?:\/\/|\/)[^)]+\))/g;
  const tokens = String(text).split(inlineRe);

  return tokens.map((tok, i) => {
    if (!tok) return null;
    const k = `${keyPrefix}-${i}`;
    if (tok.startsWith('***') && tok.endsWith('***') && tok.length > 6) {
      return (
        <strong key={k} className="font-bold italic">
          {renderInline(tok.slice(3, -3), k, enableHighlights)}
        </strong>
      );
    }
    if (
      ((tok.startsWith('**') && tok.endsWith('**')) || (tok.startsWith('__') && tok.endsWith('__'))) &&
      tok.length > 4
    ) {
      return (
        <strong key={k} className="font-bold" style={{ color: 'var(--color-ink)' }}>
          {renderInline(tok.slice(2, -2), k, enableHighlights)}
        </strong>
      );
    }
    if (
      ((tok.startsWith('*') && tok.endsWith('*')) || (tok.startsWith('_') && tok.endsWith('_'))) &&
      tok.length > 2
    ) {
      return (
        <em key={k} className="italic opacity-95">
          {renderInline(tok.slice(1, -1), k, enableHighlights)}
        </em>
      );
    }
    if (tok.startsWith('~~') && tok.endsWith('~~') && tok.length > 4) {
      return (
        <span key={k} className="line-through opacity-65">
          {tok.slice(2, -2)}
        </span>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={k}
          className="rounded px-1.5 py-0.5 font-mono text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-accent-text, var(--color-ink))',
          }}
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('[')) {
      const linkMatch = tok.match(/^\[([^\]]+)\]\(((?:https?:\/\/|\/)[^)]+)\)$/);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        return (
          <a
            key={k}
            href={href}
            target={href.startsWith('http') ? '_blank' : undefined}
            rel={href.startsWith('http') ? 'noopener noreferrer' : undefined}
            className="underline font-medium hover:opacity-80"
            style={{ color: 'var(--color-accent-text, #2563eb)' }}
          >
            {label}
          </a>
        );
      }
    }
    return enableHighlights ? renderHighlightedPlainText(tok, k) : <React.Fragment key={k}>{tok}</React.Fragment>;
  });
}

export function SmsRichText({ text, isUser = false }) {
  if (!text) return null;
  if (isUser) {
    return <div className="whitespace-pre-wrap">{text}</div>;
  }

  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block ```...```
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <div
          key={`code-${i}`}
          className="my-1.5 rounded-lg border overflow-x-auto"
          style={{
            backgroundColor: 'var(--color-surface)',
            borderColor: 'var(--color-border-strong)',
          }}
        >
          {lang && (
            <div
              className="px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider border-b"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-muted)' }}
            >
              {lang}
            </div>
          )}
          <pre className="p-2.5 font-mono text-[11px] leading-relaxed">{codeLines.join('\n')}</pre>
        </div>
      );
      continue;
    }

    // Horizontal rule --- or ***
    if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
      blocks.push(
        <hr key={`hr-${i}`} className="my-2 border-t" style={{ borderColor: 'var(--color-border-strong)' }} />
      );
      i += 1;
      continue;
    }

    // Headings (#, ##, ###)
    const headingMatch = line.match(/^\s*(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2];
      const sizeClass =
        level === 1
          ? 'text-[14px] font-extrabold mt-1.5 mb-1'
          : level === 2
          ? 'text-[13px] font-bold mt-1.5 mb-1'
          : 'text-[12px] font-bold mt-1 mb-0.5';
      blocks.push(
        <div
          key={`h-${i}`}
          className={sizeClass}
          style={{ color: 'var(--color-accent-text, var(--color-ink))' }}
        >
          {renderInline(content, `h-${i}`)}
        </div>
      );
      i += 1;
      continue;
    }

    // Blockquote (> ...)
    if (/^\s*>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className="my-1.5 pl-2.5 py-1 border-l-2 rounded-r text-[11.5px] opacity-90"
          style={{
            borderColor: 'var(--color-accent-solid, #16a34a)',
            backgroundColor: 'var(--color-surface)',
          }}
        >
          {quoteLines.map((ql, qIdx) => (
            <div key={qIdx}>{renderInline(ql, `bq-${i}-${qIdx}`)}</div>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list (- , * , • )
    if (/^\s*(?:[-*•])\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*(?:[-*•])\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*(?:[-*•])\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-1 space-y-1 pl-1">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-1.5">
              <span
                className="mt-1.5 h-1.5 w-1.5 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--color-accent-solid, #16a34a)' }}
              />
              <span className="flex-1">{renderInline(item, `ul-${i}-${idx}`)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list (1. , 2. )
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const m = lines[i].match(/^\s*(\d+)\.\s+(.*)$/);
        items.push({ num: m[1], text: m[2] });
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="my-1 space-y-1 pl-0.5">
          {items.map((item, idx) => (
            <li key={idx} className="flex items-start gap-1.5">
              <span
                className="font-mono-num text-[11px] font-bold shrink-0 min-w-[16px]"
                style={{ color: 'var(--color-accent-text, #16a34a)' }}
              >
                {item.num}.
              </span>
              <span className="flex-1">{renderInline(item.text, `ol-${i}-${idx}`)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Blank line spacer
    if (!line.trim()) {
      blocks.push(<div key={`sp-${i}`} className="h-1.5" />);
      i += 1;
      continue;
    }

    // Regular paragraph line
    blocks.push(
      <div key={`p-${i}`} className="leading-relaxed">
        {renderInline(line, `p-${i}`)}
      </div>
    );
    i += 1;
  }

  return <div className="space-y-0.5 break-words">{blocks}</div>;
}
