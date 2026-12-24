import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from "react";

/**
 * @mentions
 *  - What the user types/sees:   "@Mo Mate can you review?"
 *  - What is sent to the server: "@[Mo Mate](64f…id) can you review?"
 * The server only accepts ids of real teammates, so encoding by name is safe.
 */
const TOKEN_RE = /@\[([^\]\n]{1,80})\]\(([a-f0-9]{24})\)/g;

const idOf = (m) => String(m?._id || m?.id || "");

/** Turn "@Full Name" into the mention token for every member named in the text. */
export function encodeMentions(text, members = []) {
  if (!text || !members.length) return text;
  const named = members
    .filter((m) => m?.name && idOf(m))
    .sort((a, b) => b.name.length - a.name.length); // longest first: "Mo Mate" before "Mo"
  let out = text;
  for (const m of named) {
    const escaped = m.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`(^|[^\\w\\[])@${escaped}(?![\\w\\]])`, "g"), (_, pre) => `${pre}@[${m.name}](${idOf(m)})`);
  }
  return out;
}

/** Plain-text form of a message (for previews, edit boxes). */
export function mentionsToPlain(text = "") {
  return String(text).replace(TOKEN_RE, "@$1");
}

/** Render message text with highlighted @mentions (no HTML injection: React escapes). */
export function MentionText({ text = "", meId, className = "" }) {
  const parts = [];
  let last = 0;
  String(text).replace(TOKEN_RE, (match, name, id, offset) => {
    if (offset > last) parts.push(text.slice(last, offset));
    const isMe = meId && String(meId) === id;
    parts.push(
      <span
        key={`${offset}-${id}`}
        className={`rounded px-1 font-semibold ${isMe ? "bg-amber-100 text-amber-800" : "bg-indigo-50 text-indigo-700"}`}
      >
        @{name}
      </span>
    );
    last = offset + match.length;
    return match;
  });
  if (last < text.length) parts.push(text.slice(last));
  return <span className={className}>{parts}</span>;
}

/**
 * Text input with an "@" teammate picker.
 * Props: value, onValueChange(text), onChange(event) (optional, e.g. typing indicators),
 * members [{_id, name}], meId, onSubmit() for Enter when the picker is closed.
 */
const MentionInput = forwardRef(function MentionInput(
  { value, onValueChange, onChange, members = [], meId, onSubmit, className = "", ...rest },
  ref
) {
  const inputRef = useRef(null);
  const [query, setQuery] = useState(null); // null = picker closed
  const [active, setActive] = useState(0);
  useImperativeHandle(ref, () => inputRef.current);

  const options = useMemo(() => {
    if (query === null) return [];
    const q = query.toLowerCase();
    return members
      .filter((m) => m?.name && idOf(m) !== String(meId || ""))
      .filter((m) => m.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) || m.name.toLowerCase().startsWith(q))
      .slice(0, 6);
  }, [query, members, meId]);

  function detect(text, caret) {
    const before = text.slice(0, caret);
    const m = before.match(/(?:^|\s)@([^\s@]{0,20}(?: [^\s@]{0,20})?)$/);
    setQuery(m ? m[1] : null);
    setActive(0);
  }

  function pick(member) {
    const el = inputRef.current;
    const caret = el?.selectionStart ?? value.length;
    const before = value.slice(0, caret).replace(/@([^\s@]{0,20}(?: [^\s@]{0,20})?)$/, `@${member.name} `);
    const next = before + value.slice(caret);
    onValueChange(next);
    setQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  }

  function handleKeyDown(e) {
    if (query !== null && options.length) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((a) => (a + 1) % options.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((a) => (a - 1 + options.length) % options.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(options[active]);
        return;
      }
    }
    if (e.key === "Escape") setQuery(null);
    if (e.key === "Enter" && onSubmit && !e.shiftKey) {
      e.preventDefault();
      onSubmit();
    }
  }

  return (
    <div className="relative flex-1">
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => {
          onValueChange(e.target.value);
          onChange?.(e);
          detect(e.target.value, e.target.selectionStart ?? e.target.value.length);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => setTimeout(() => setQuery(null), 150)}
        className={`w-full ${className}`}
        aria-autocomplete="list"
        aria-expanded={query !== null && options.length > 0}
        {...rest}
      />
      {query !== null && options.length > 0 && (
        <ul
          role="listbox"
          className="absolute bottom-full left-0 z-30 mb-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
        >
          <li className="px-3 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">Mention a teammate</li>
          {options.map((m, i) => (
            <li key={idOf(m)} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(m);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm ${i === active ? "bg-indigo-50 text-indigo-700" : "text-slate-700"}`}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 text-[11px] font-bold text-indigo-700">
                  {m.name.charAt(0).toUpperCase()}
                </span>
                <span className="truncate font-medium">{m.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});

export default MentionInput;
