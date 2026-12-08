import { useState } from 'react';

/**
 * Click-to-edit text. Enter saves a single line; Ctrl/Cmd+Enter saves a
 * multi-line field; Escape or clicking away with no change cancels.
 *
 * @param {string}   value
 * @param {(v: string) => void} onChange  called only when the text changed
 * @param {boolean}  [multiline]
 * @param {boolean}  [allowEmpty]   save an empty field (clears it) instead of reverting
 * @param {string}   [placeholder]  shown when value is empty
 * @param {(v: string) => React.ReactNode} [render]  custom display of the saved value
 * @param {boolean}  [disabled]     render the value as plain text
 */
export default function EditableText({
  value,
  onChange,
  multiline = false,
  allowEmpty = false,
  placeholder = 'Click to add',
  render,
  disabled = false,
  className = '',
}) {
  const text = value == null ? '' : String(value);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);

  if (disabled) return <div className={className}>{render ? render(text) : text}</div>;

  const start = () => {
    setDraft(text);
    setEditing(true);
  };

  const commit = () => {
    setEditing(false);
    const next = draft.trim();
    if (next === text.trim()) return;
    if (!next && !allowEmpty) return;
    onChange(next);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      setEditing(false);
    } else if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      commit();
    }
  };

  if (editing) {
    const Field = multiline ? 'textarea' : 'input';
    return (
      <Field
        autoFocus
        rows={multiline ? Math.min(14, Math.max(4, Math.ceil(draft.length / 70) + 1)) : undefined}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={handleKeyDown}
        className={`block w-full rounded-md border border-brand-500 bg-white p-2 text-sm font-normal text-slate-800 ring-2 ring-brand-500/30 focus:outline-none ${className}`}
      />
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      title={multiline ? 'Click to edit (Ctrl+Enter to save)' : 'Click to edit'}
      onClick={start}
      onKeyDown={(e) => e.key === 'Enter' && start()}
      className={`-m-1.5 cursor-text rounded-md p-1.5 hover:bg-white/70 hover:ring-1 hover:ring-slate-300 ${className}`}
    >
      {text ? (render ? render(text) : text) : <span className="italic text-slate-400">{placeholder}</span>}
    </div>
  );
}
