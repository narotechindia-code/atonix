import React, { useState } from 'react';
import { Check, Copy, Download, Share2 } from 'lucide-react';

interface MarkdownViewProps {
  content: string;
}

function GeneratedImageCard({ src, alt }: { src: string; alt: string }) {
  const [copied, setCopied] = useState(false);

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = src;
    a.download = `atonix-image-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleShare = async () => {
    try {
      if (navigator.share) {
        const res = await fetch(src);
        const blob = await res.blob();
        const file = new File([blob], `atonix-image-${Date.now()}.png`, { type: blob.type || 'image/png' });
        await navigator.share({ title: alt || 'ATONIX Generated Image', files: [file] });
        return;
      }
    } catch {
      // Fallback to clipboard
    }
    try {
      await navigator.clipboard.writeText(src);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      handleDownload();
    }
  };

  return (
    <div className="md-img-wrap">
      <img src={src} alt={alt || 'Generated image'} className="md-img-render" />
      <div className="md-img-actions">
        <button type="button" className="btn btn-secondary btn-xs" onClick={handleDownload}>
          <Download size={12} /> Download
        </button>
        <button type="button" className="btn btn-secondary btn-xs" onClick={() => void handleShare()}>
          {copied ? <Check size={12} /> : <Share2 size={12} />} {copied ? 'Copied' : 'Share'}
        </button>
      </div>
    </div>
  );
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="md-code-block">
      <div className="md-code-header">
        <span className="md-code-lang">{lang || 'text'}</span>
        <button type="button" className="md-code-copy" onClick={handleCopy}>
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="md-code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code key={key++} className="md-inline-code">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if ((token.startsWith('*') && token.endsWith('*')) || (token.startsWith('_') && token.endsWith('_'))) {
      parts.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith('[')) {
      const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (m) {
        parts.push(
          <a key={key++} href={m[2]} target="_blank" rel="noopener noreferrer" className="md-link">
            {m[1]}
          </a>
        );
      } else {
        parts.push(token);
      }
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function sanitizeAndExtractActions(raw: string): { cleanText: string; actions: string[] } {
  const actions: string[] = [];
  let text = raw;

  text = text.replace(/\[WORK_(EDIT|CREATE):\s*([^\]]+)\][\s\S]*?\[\/WORK_\1\]/g, (_m, op, path) => {
    actions.push(`${op === 'EDIT' ? 'Edited' : 'Created'} file: ${String(path).trim()}`);
    return '';
  });

  text = text.replace(/\[WORK_(MKDIR|MOVE|RENAME|DELETE):\s*([^\]]+)\]/g, (_m, op, arg) => {
    actions.push(`Workspace ${String(op).toLowerCase()}: ${String(arg).trim()}`);
    return '';
  });

  text = text.replace(/\[BROWSER_NAVIGATE:\s*([^\]]+)\]/g, (_m, url) => {
    actions.push(`Browser navigated to ${String(url).trim()}`);
    return '';
  });
  text = text.replace(/\[BROWSER_NEW_TAB:\s*([^\]]+)\]/g, (_m, url) => {
    actions.push(`Opened browser tab: ${String(url).trim()}`);
    return '';
  });
  text = text.replace(/\[BROWSER_SWITCH_TAB:\s*([^\]]+)\]/g, (_m, id) => {
    actions.push(`Switched to tab ${String(id).trim()}`);
    return '';
  });
  text = text.replace(/\[BROWSER_CLOSE_TAB:\s*([^\]]+)\]/g, (_m, id) => {
    actions.push(`Closed tab ${String(id).trim()}`);
    return '';
  });
  text = text.replace(/\[BROWSER_INSPECT_ALL_TABS\]/g, () => {
    actions.push('Inspected all browser tabs');
    return '';
  });
  text = text.replace(/\[BROWSER_HIGHLIGHT(?:_TEXT)?:\s*([^\]]+)\]/g, (_m, target) => {
    actions.push(`Highlighted: ${String(target).trim()}`);
    return '';
  });
  text = text.replace(/\[BROWSER_SCROLL:\s*([^\]]+)\]/g, (_m, target) => {
    actions.push(`Scrolled: ${String(target).trim()}`);
    return '';
  });
  text = text.replace(/\[BROWSER_DRAW_BOX:\s*([^\]]+)\]/g, (_m, target) => {
    actions.push(`Drew highlight box (${String(target).trim()})`);
    return '';
  });
  text = text.replace(/\[BROWSER_CLEAR_HIGHLIGHTS\]/g, () => {
    actions.push('Cleared browser highlights');
    return '';
  });
  text = text.replace(/\[BROWSER_CLICK:\s*([^\]]+)\]/g, (_m, sel) => {
    actions.push(`Clicked ${String(sel).trim()}`);
    return '';
  });
  text = text.replace(/\[BROWSER_(?:FILL|TYPE|INPUT):\s*([^\]]+)\]/g, (_m, inner) => {
    const sel = String(inner).split('|')[0]?.trim();
    actions.push(`Filled ${sel || 'input'}`);
    return '';
  });
  text = text.replace(/\[BROWSER_PRESS:\s*([^\]]+)\]/g, (_m, key) => {
    actions.push(`Pressed ${String(key).trim()}`);
    return '';
  });
  text = text.replace(/\[BROWSER_SUBMIT:\s*([^\]]+)\]/g, (_m, sel) => {
    actions.push(`Submitted ${String(sel).trim()}`);
    return '';
  });
  // Bracket-depth strip for [BROWSER_ACTION: ...] (handles nested [...] inside)
  while (true) {
    const idx = text.indexOf('[BROWSER_ACTION:');
    if (idx === -1) break;
    let depth = 0;
    let inStr = false;
    let quoteChar = '"';
    let escaped = false;
    let endIdx = -1;
    for (let i = idx; i < text.length; i++) {
      const ch = text[i];
      if (escaped) { escaped = false; continue; }
      if (inStr) {
        if (ch === '\\') escaped = true;
        else if (ch === quoteChar) inStr = false;
        continue;
      }
      if (ch === '"' || ch === "'") { inStr = true; quoteChar = ch; }
      else if (ch === '[') depth++;
      else if (ch === ']') {
        depth--;
        if (depth === 0) { endIdx = i; break; }
      }
    }
    if (endIdx === -1) {
      text = text.slice(0, idx);
      break;
    }
    actions.push('Executed browser action');
    text = text.slice(0, idx) + text.slice(endIdx + 1);
  }
  text = text.replace(/\[RUN_COMMAND:\s*([^\]]+)\]/g, (_m, cmd) => {
    actions.push(`Command: ${String(cmd).trim()}`);
    return '';
  });
  text = text.replace(/\[ASK_USER:\s*([^\]]+)\]/g, (_m, inner) => {
    const q = String(inner).split('|')[0]?.trim();
    if (q) actions.push(`Question: ${q}`);
    return '';
  });
  // Bracket-depth strip for [ASK_FORM: [...]] (handles nested ] inside options and optional trailing ])
  while (true) {
    const idx = text.indexOf('[ASK_FORM:');
    if (idx === -1) break;
    const after = text.slice(idx + 10);
    const wsLen = after.length - after.trimStart().length;
    const trimmed = after.slice(wsLen);
    if (!trimmed.startsWith('[')) break;
    let depth = 0;
    let inStr = false;
    let escaped = false;
    let jsonEnd = -1;
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inStr) {
        escaped = true;
      } else if (ch === '"') {
        inStr = !inStr;
      } else if (ch === '[' && !inStr) {
        depth++;
      } else if (ch === ']' && !inStr) {
        depth--;
        if (depth === 0) {
          jsonEnd = i + 1;
          break;
        }
      }
    }
    if (jsonEnd === -1) break;
    let totalEnd = idx + 10 + wsLen + jsonEnd;
    if (text[totalEnd] === ']') totalEnd++;
    actions.push('Interactive question form');
    text = text.slice(0, idx) + text.slice(totalEnd);
  }
  text = text.replace(/\[CREATE_AGENT:\s*([^\]]+)\]/g, (_m, inner) => {
    const name = String(inner).split('|')[0]?.trim();
    actions.push(`Created Agent: ${name || 'Custom Agent'}`);
    return '';
  });
  text = text.replace(/\[CREATE_HUB:\s*([^\]]+)\]/g, (_m, inner) => {
    const name = String(inner).split('|')[0]?.trim();
    actions.push(`Created Hub: ${name || 'Custom Hub'}`);
    return '';
  });
  text = text.replace(/\[SAVE_MEMORY:\s*([^\]]+)\]/g, (_m, inner) => {
    const cat = String(inner).split('|')[0]?.trim();
    actions.push(`Saved Memory (${cat || 'General'})`);
    return '';
  });
  text = text.replace(/\[IMPORT_MEMORY:\s*[\s\S]*?\]/g, () => {
    actions.push('Imported Memory entries');
    return '';
  });
  text = text.replace(/\[EXPORT_MEMORY\]/g, () => {
    actions.push('Exported Memory JSON');
    return '';
  });
  text = text.replace(/\[BROWSER_CLICK:\s*([^\]]+)\]/g, (_m, sel) => {
    actions.push(`Browser clicked ${String(sel).trim()}`);
    return '';
  });
  text = text.replace(/\[BROWSER_FILL:\s*([^\]]+)\]/g, (_m, inner) => {
    const parts = String(inner).split('|');
    actions.push(`Browser typed "${(parts[1] || '').trim()}"`);
    return '';
  });
  text = text.replace(/\[BROWSER_SUBMIT:\s*([^\]]+)\]/g, (_m, sel) => {
    actions.push(`Browser submitted ${String(sel).trim()}`);
    return '';
  });

  text = text.replace(/\n{3,}/g, '\n\n').trim();
  return { cleanText: text, actions };
}

function isTableSeparator(line: string): boolean {
  const t = line.trim();
  if (!t.includes('|') || !t.includes('-')) return false;
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{0,}:?\s*\|?$/.test(t);
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

export const MarkdownView: React.FC<MarkdownViewProps> = ({ content }) => {
  const { cleanText, actions } = sanitizeAndExtractActions(content);

  const segments: Array<{ type: 'text' | 'code'; lang?: string; body: string }> = [];
  const fence = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = fence.exec(cleanText)) !== null) {
    if (match.index > last) {
      segments.push({ type: 'text', body: cleanText.slice(last, match.index) });
    }
    segments.push({ type: 'code', lang: match[1] || 'text', body: match[2].replace(/\n$/, '') });
    last = fence.lastIndex;
  }
  if (last < cleanText.length) {
    segments.push({ type: 'text', body: cleanText.slice(last) });
  }

  return (
    <div className="md-root">
      {actions.length > 0 && (
        <div className="md-actions-bar">
          {actions.map((a, idx) => (
            <span key={idx} className="md-action-pill">
              {a}
            </span>
          ))}
        </div>
      )}

      {segments.map((seg, i) => {
        if (seg.type === 'code') {
          return <CodeBlock key={i} lang={seg.lang || 'text'} code={seg.body} />;
        }
        const lines = seg.body.split('\n');
        const nodes: React.ReactNode[] = [];
        let li = 0;
        while (li < lines.length) {
          const line = lines[li];
          const trimmed = line.trim();

          if (
            trimmed.includes('|') &&
            li + 1 < lines.length &&
            isTableSeparator(lines[li + 1])
          ) {
            const headers = parseTableRow(line);
            li += 2;
            const rows: string[][] = [];
            while (li < lines.length && lines[li].trim().includes('|') && lines[li].trim() !== '') {
              rows.push(parseTableRow(lines[li]));
              li++;
            }
            nodes.push(
              <div key={`tbl-${li}`} className="md-table-wrap">
                <table className="md-table">
                  <thead>
                    <tr>
                      {headers.map((h, hi) => (
                        <th key={hi}>{renderInline(h)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, ri) => (
                      <tr key={ri}>
                        {headers.map((_, ci) => (
                          <td key={ci}>{renderInline(r[ci] ?? '')}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
            continue;
          }

          const imgMatch = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(trimmed);
          if (imgMatch) {
            nodes.push(<GeneratedImageCard key={`img-${li}`} alt={imgMatch[1]} src={imgMatch[2]} />);
            li++;
            continue;
          }

          if (!trimmed) {
            nodes.push(<div key={li} className="md-spacer" />);
          } else if (trimmed === '---' || trimmed === '***') {
            nodes.push(<hr key={li} className="md-hr" />);
          } else if (trimmed.startsWith('### ')) {
            nodes.push(
              <h4 key={li} className="md-h4">
                {renderInline(trimmed.slice(4))}
              </h4>
            );
          } else if (trimmed.startsWith('## ')) {
            nodes.push(
              <h3 key={li} className="md-h3">
                {renderInline(trimmed.slice(3))}
              </h3>
            );
          } else if (trimmed.startsWith('# ')) {
            nodes.push(
              <h2 key={li} className="md-h2">
                {renderInline(trimmed.slice(2))}
              </h2>
            );
          } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
            nodes.push(
              <div key={li} className="md-li">
                <span className="md-bullet">•</span>
                <span>{renderInline(trimmed.slice(2))}</span>
              </div>
            );
          } else {
            nodes.push(
              <p key={li} className="md-p">
                {renderInline(line)}
              </p>
            );
          }
          li++;
        }

        return (
          <div key={i} className="md-text-segment">
            {nodes}
          </div>
        );
      })}
    </div>
  );
};
