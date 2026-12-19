// Shows simple Markdown: headings, lists, tables, quotes, bold, italic and code. Anything else stays as it was typed.
const inline = (text) => text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/).map((part, i) => {
  if (/^\*\*.+\*\*$/.test(part)) return <strong key={i}>{part.slice(2, -2)}</strong>;
  if (/^`.+`$/.test(part)) return <code key={i} className="text-[0.9em] bg-surface-raised rounded px-1">{part.slice(1, -1)}</code>;
  if (/^\*.+\*$/.test(part)) return <em key={i}>{part.slice(1, -1)}</em>;
  return part;
});
const HEADINGS = ['text-xl font-bold mt-6', 'text-lg font-semibold mt-6', 'font-semibold mt-4', 'text-sm font-semibold mt-3'];
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

// Lines that belong together become one block: { type, ... }.
export function blocks(text) {
  const out = [];
  let fence = null;
  for (const line of text.split('\n')) {
    const last = out.at(-1), heading = line.match(/^(#{1,6})\s+(.*)$/), item = line.match(ITEM);
    if (/^\s*```/.test(line)) { if (fence) fence = null; else out.push(fence = { type: 'code', lines: [] }); }
    else if (fence) fence.lines.push(line);
    else if (!line.trim()) out.push({ type: 'gap' });
    else if (heading) out.push({ type: 'heading', level: heading[1].length, text: heading[2] });
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) out.push({ type: 'line' });
    else if (item) out.push({ type: 'item', depth: Math.min(4, Math.floor(item[1].replace(/\t/g, '  ').length / 2)), mark: /\d/.test(item[2]) ? item[2] : '•', text: item[3] });
    else if (/^\s*\|.*\|\s*$/.test(line)) {
      const row = /^[\s|:-]+$/.test(line) ? null : cells(line);
      if (last?.type === 'table') { if (row) last.rows.push(row); } else out.push({ type: 'table', rows: row ? [row] : [] });
    } else if (/^\s*>/.test(line)) {
      const quote = line.replace(/^\s*>\s?/, '');
      if (last?.type === 'quote') last.text += `\n${quote}`; else out.push({ type: 'quote', text: quote });
    } else if (last?.type === 'text' || last?.type === 'item') last.text += `\n${line.trim()}`;
    else out.push({ type: 'text', text: line });
  }
  return out.filter((b) => b.type !== 'gap');
}

function Block({ block: b }) {
  if (b.type === 'heading') { const H = `h${Math.min(6, b.level + 1)}`; return <H className={HEADINGS[Math.min(b.level, 4) - 1]}>{inline(b.text)}</H>; }
  if (b.type === 'item') return <div role="listitem" className="flex gap-2" style={{ marginLeft: `${b.depth * 1.25}rem` }}><span className="text-text-muted">{b.mark}</span><span className="min-w-0 whitespace-pre-line">{inline(b.text)}</span></div>;
  if (b.type === 'line') return <hr className="border-border" />;
  if (b.type === 'code') return <pre className="overflow-x-auto text-xs bg-surface-raised rounded p-3">{b.lines.join('\n')}</pre>;
  if (b.type === 'quote') return <blockquote className="pl-3 border-l-2 border-border text-text-muted whitespace-pre-line">{inline(b.text)}</blockquote>;
  if (b.type === 'table') {
    const [head = [], ...rows] = b.rows;
    return <div className="overflow-x-auto"><table className="text-left"><thead><tr>{head.map((c, i) => <th key={i} className="pr-4 py-1 font-semibold align-top">{inline(c)}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-border">{r.map((c, j) => <td key={j} className="pr-4 py-1 align-top">{inline(c)}</td>)}</tr>)}</tbody></table></div>;
  }
  return <p className="whitespace-pre-line">{inline(b.text)}</p>;
}
export const Markdown = ({ text }) => <div className="text-sm space-y-2 break-words [&>:first-child]:mt-0">{blocks(text).map((b, i) => <Block key={i} block={b} />)}</div>;
