import { Fragment, memo, type ReactNode } from "react";

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<]+)/g;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  INLINE.lastIndex = 0;
  while ((match = INLINE.exec(text))) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("**")) out.push(<strong key={match.index}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith("`")) out.push(<code key={match.index} className="rounded bg-background-secondary-default px-1 py-px font-mono text-[0.92em]">{token.slice(1, -1)}</code>);
    else if (match[2]) out.push(<a key={match.index} href={match[2]} target="_blank" rel="noreferrer" className="underline decoration-accent-400/60 underline-offset-2">{token.slice(1, token.indexOf("]"))}</a>);
    else out.push(<a key={match.index} href={token} target="_blank" rel="noreferrer" className="underline decoration-accent-400/60 underline-offset-2 break-all">{token}</a>);
    last = match.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function plain(text: string): ReactNode[] {
  const lines = text.split("\n");
  const out: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (!bullets.length) return;
    out.push(<ul key={`u${out.length}`} className="my-1 list-disc space-y-0.5 ps-4">{bullets.map((b, i) => <li key={i}>{inline(b)}</li>)}</ul>);
    bullets = [];
  };
  lines.forEach((line, n) => {
    const bullet = line.match(/^\s*-\s+(.*)$/);
    if (bullet) { bullets.push(bullet[1] ?? ""); return; }
    flush();
    if (line) out.push(<Fragment key={`l${n}`}>{inline(line)}</Fragment>);
    if (n < lines.length - 1) out.push(<br key={`b${n}`} />);
  });
  flush();
  return out;
}

interface MarkdownProps {
  text: string;
  /** Blinking caret after the content. */
  cursor?: boolean;
}

function MarkdownBase({ text, cursor = false }: MarkdownProps) {
  const parts = text.split(/```(\w*)\n?([\s\S]*?)```/g);
  const nodes: ReactNode[] = [];
  const plain_ = plain;
  for (let i = 0; i < parts.length; i += 3) {
    const plain = parts[i];
    if (plain) nodes.push(<Fragment key={`t${i}`}>{plain_(plain)}</Fragment>);
    const lang = parts[i + 1];
    const code = parts[i + 2];
    if (code !== undefined) {
      nodes.push(
        <div key={`c${i}`} className="my-1.5 overflow-hidden rounded-lg border border-border-button-default bg-background-secondary-default">
          {lang ? <div className="border-b border-border-button-default px-2.5 py-1 text-caption-2-medium text-text-tertiary">{lang}</div> : null}
          <pre className="overflow-x-auto p-2.5 font-mono text-caption-1-regular leading-relaxed text-text-primary"><code>{code.replace(/\n$/, "")}</code></pre>
        </div>,
      );
    }
  }
  return (
    <div className="whitespace-pre-wrap break-words">
      {nodes}
      {cursor ? <span aria-hidden className="ms-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-accent-500 align-middle" /> : null}
    </div>
  );
}

/** Mocked by `text`: a re-render with the same text does not reparse it. */
export const Markdown = memo(MarkdownBase);
