import React, { useState, useEffect, useRef } from 'react';
import { Search, ArrowRight } from 'lucide-react';

export default function CommandPalette({ open, onClose, actions }) {
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  if (!open) return null;

  const filtered = actions.filter(
    (a) =>
      a.label.toLowerCase().includes(query.toLowerCase()) ||
      (a.hint || '').toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 14px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <Search size={15} color="var(--ink-muted)" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to view, load scenario, or run export..."
            style={{
              flex: 1,
              border: 'none',
              background: 'transparent',
              outline: 'none',
              fontSize: 13.5,
            }}
          />
          <span className="kbd">ESC</span>
        </div>
        <div style={{ maxHeight: 320, overflowY: 'auto', padding: '6px 0' }}>
          {filtered.map((a) => (
            <button
              key={a.id}
              type="button"
              className="cmd-item"
              onClick={() => {
                a.run();
                onClose();
              }}
            >
              <div>
                <div style={{ fontWeight: 550 }}>{a.label}</div>
                {a.hint && (
                  <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{a.hint}</div>
                )}
              </div>
              <ArrowRight size={13.5} color="var(--ink-muted)" />
            </button>
          ))}
          {filtered.length === 0 && (
            <div style={{ padding: '18px 14px', color: 'var(--ink-muted)', fontSize: 12.5 }}>
              No matching commands.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
