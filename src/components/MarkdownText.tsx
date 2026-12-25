'use client';

import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-[var(--tg-text)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="font-mono text-[12px] px-1.5 py-0.5 rounded bg-[var(--tg-code-bg)] text-[var(--tg-code-text)] border border-[var(--tg-border)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={i} className="italic text-[var(--tg-text-muted)]">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export function MarkdownText({ content }: { content: string }) {
  const lines = content.split('\n');
  const elements: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyBase: number) => {
    if (listItems.length === 0) return;
    elements.push(
      <ul key={`ul-${keyBase}`} className="my-1.5 space-y-1 pl-4 list-disc marker:text-[var(--tg-accent-bright)]">
        {listItems.map((item, idx) => (
          <li key={idx} className="text-[13.5px] leading-relaxed text-[var(--tg-text)]">
            {renderInline(item)}
          </li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
      listItems.push(trimmed.slice(2));
      return;
    }
    flushList(i);
    if (!trimmed) {
      elements.push(<div key={`sp-${i}`} className="h-1.5" />);
      return;
    }
    if (trimmed.startsWith('> ')) {
      elements.push(
        <div
          key={`bq-${i}`}
          className="my-1.5 px-3 py-2 rounded-lg bg-[var(--tg-quote-bg)] border border-[var(--tg-quote-border)] text-[12.5px] text-[var(--tg-quote-text)] leading-snug"
        >
          {renderInline(trimmed.slice(2))}
        </div>
      );
      return;
    }
    elements.push(
      <p key={`p-${i}`} className="text-[13.5px] leading-relaxed text-[var(--tg-text)]">
        {renderInline(trimmed)}
      </p>
    );
  });
  flushList(lines.length);

  return <div className="space-y-0.5">{elements}</div>;
}
