"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const MARKDOWN_COMPONENTS: Components = {
  p: ({ children }) => (
    <p className="my-2.5 text-[14.5px] leading-[1.7] text-[color:var(--brown)] first:mt-0 last:mb-0">
      {children}
    </p>
  ),
  strong: ({ children }) => (
    <strong className="font-bold text-[#2b170c]">{children}</strong>
  ),
  em: ({ children }) => (
    <em className="italic text-[color:var(--brown)]/90">{children}</em>
  ),
  h1: ({ children }) => (
    <h1 className="font-display mb-2.5 mt-5 text-xl font-black tracking-tight text-[color:var(--brown)] first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="font-display mb-2 mt-5 text-lg font-extrabold tracking-tight text-[color:var(--brown)] first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mb-1.5 mt-4 text-[15px] font-bold tracking-tight text-[color:var(--brown)] first:mt-0">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="mb-1 mt-3.5 text-[14px] font-bold text-[color:var(--rust)] first:mt-0">
      {children}
    </h4>
  ),
  ul: ({ children }) => (
    <ul className="my-2.5 list-disc space-y-1.5 pl-5 text-[14.5px] leading-[1.65] marker:text-[color:var(--red)]">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2.5 list-decimal space-y-1.5 pl-5 text-[14.5px] leading-[1.65] marker:font-semibold marker:text-[color:var(--rust)]">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-0.5 [&>p]:my-1">{children}</li>,
  hr: () => (
    <hr className="my-4 border-0 border-t border-[rgba(61,36,21,0.14)]" />
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-3 rounded-r-[12px] border-l-[3px] border-[color:var(--red)] bg-[#fffaf1] py-2 pl-3.5 pr-3 text-[13.5px] leading-relaxed text-[color:var(--brown)]/90">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div className="my-3.5 w-full overflow-x-auto rounded-[14px] border border-[rgba(61,36,21,0.14)] bg-[#fffaf1] shadow-[0_4px_14px_rgba(80,40,10,0.05)]">
      <table className="w-full border-collapse text-left text-[13px]">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b border-[rgba(61,36,21,0.12)] bg-[color:var(--cream)]/75">
      {children}
    </thead>
  ),
  th: ({ children }) => (
    <th className="whitespace-nowrap px-3.5 py-2.5 text-[11px] font-extrabold uppercase tracking-[0.06em] text-[color:var(--rust)]">
      {children}
    </th>
  ),
  tbody: ({ children }) => (
    <tbody className="divide-y divide-[rgba(61,36,21,0.09)]">{children}</tbody>
  ),
  tr: ({ children }) => (
    <tr className="transition-colors hover:bg-[color:var(--cream)]/40">
      {children}
    </tr>
  ),
  td: ({ children }) => (
    <td className="px-3.5 py-2.5 align-top text-[13px] leading-snug text-[color:var(--brown)] tabular-nums">
      {children}
    </td>
  ),
  code: ({ className, children, ...props }) => {
    const isBlock = Boolean(className?.includes("language-"));
    if (isBlock) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    }
    return (
      <code
        className="rounded-md bg-[rgba(61,36,21,0.08)] px-1.5 py-0.5 font-mono text-[12.5px] font-medium text-[color:var(--red-deep)]"
        {...props}
      >
        {children}
      </code>
    );
  },
  pre: ({ children }) => (
    <pre className="my-3 overflow-x-auto rounded-[14px] border border-[rgba(61,36,21,0.14)] bg-[#2b170c] p-3.5 font-mono text-[12.5px] leading-relaxed text-[#f8eedd] [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-inherit">
      {children}
    </pre>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-semibold text-[color:var(--red)] underline decoration-[color:var(--red)]/40 underline-offset-2 hover:decoration-[color:var(--red)]"
    >
      {children}
    </a>
  ),
};

export function GenieMarkdown({ content }: { content: string }) {
  return (
    <div className="min-w-0 text-[14.5px] leading-[1.7] text-[color:var(--brown)] break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={MARKDOWN_COMPONENTS}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
