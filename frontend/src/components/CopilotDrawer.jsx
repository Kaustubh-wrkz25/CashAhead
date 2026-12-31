import React, { useState } from 'react';
import { Send, X, Sparkles, Wrench } from 'lucide-react';
import { api } from '../api';

const INITIAL_MSG = {
  role: 'assistant',
  answer:
    'Ask me about your cash position, why a shortfall happens, how the PuLP MILP disruption score works, forecast MAE accuracy, or unusual Z-score bills.\n\nEvery number I cite is computed live by the FastAPI engines.',
  tool_traces: [],
  follow_up_prompts: [
    'Can I buy ₹2L stock today?',
    'Why does cash hit ₹0 on Day 10?',
    'Explain Plan B disruption score',
    'Any unusual bills flagged?',
  ],
};

function renderBoldMarkdown(text) {
  const parts = String(text || '').split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="mono"
          style={{
            fontSize: 11,
            padding: '1px 4px',
            borderRadius: 4,
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export default function CopilotDrawer({ open, onClose, storeId, scenario, onSelectPlan }) {
  const [messages, setMessages] = useState([INITIAL_MSG]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const sendMessage = async (text) => {
    const clean = text.trim();
    if (!clean || loading) return;
    setMessages((prev) => [...prev, { role: 'user', answer: clean }]);
    setInput('');
    setLoading(true);
    try {
      const res = await api.chatCopilot(storeId, clean, scenario);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          answer: res.answer,
          tool_traces: res.tool_traces || [],
          key_figures: res.key_figures || [],
          follow_up_prompts: res.follow_up_prompts || [],
          suggested_plan_code: res.suggested_plan_code,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          answer: `Could not reach Copilot endpoint: ${err.message}. Check that FastAPI is running on port 8000.`,
          tool_traces: [],
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const latestPrompts =
    [...messages].reverse().find((m) => m.follow_up_prompts?.length)?.follow_up_prompts ||
    INITIAL_MSG.follow_up_prompts;

  return (
    <aside className="copilot-drawer" aria-label="CashAhead Copilot">
      <div className="copilot-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sparkles size={15} color="var(--accent)" />
          <div>
            <div style={{ fontSize: 13, fontWeight: 650, lineHeight: 1.15 }}>CashAhead Copilot</div>
            <div style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>Tool-grounded · Zero hallucination</div>
          </div>
        </div>
        <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Close Copilot">
          <X size={14} />
        </button>
      </div>

      <div className="copilot-messages">
        {messages.map((m, idx) => (
          <div key={idx} className={`msg ${m.role === 'user' ? 'msg-user' : 'msg-assistant'}`}>
            {m.tool_traces?.length > 0 && (
              <div className="tool-trace-list">
                {m.tool_traces.map((tr, ti) => (
                  <span key={ti} className="tool-pill" title={tr.summary}>
                    <Wrench size={9.5} style={{ marginRight: 3, verticalAlign: -1 }} />
                    {tr.tool}() · {tr.latency_ms}ms
                  </span>
                ))}
              </div>
            )}
            <div>{renderBoldMarkdown(m.answer)}</div>
            {m.key_figures?.length > 0 && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 6,
                  marginTop: 9,
                  paddingTop: 8,
                  borderTop: '1px solid var(--border-subtle)',
                }}
              >
                {m.key_figures.map((kf, ki) => (
                  <div key={ki} style={{ fontSize: 11 }}>
                    <div style={{ color: 'var(--ink-muted)' }}>{kf.label}</div>
                    <div className="mono" style={{ fontWeight: 650, color: 'var(--ink-primary)' }}>
                      {kf.value}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {m.suggested_plan_code && (
              <button
                type="button"
                className="btn"
                style={{ marginTop: 9, height: 26, fontSize: 11 }}
                onClick={() => onSelectPlan(m.suggested_plan_code)}
              >
                Highlight {m.suggested_plan_code.replace('_', ' ')} on chart
              </button>
            )}
          </div>
        ))}
        {loading && (
          <div className="msg msg-assistant" style={{ color: 'var(--ink-muted)' }}>
            Running FastAPI analytical tools...
          </div>
        )}
      </div>

      <div className="copilot-footer">
        <div className="prompt-chips">
          {latestPrompts.slice(0, 3).map((p) => (
            <button key={p} type="button" className="prompt-chip" onClick={() => sendMessage(p)}>
              {p}
            </button>
          ))}
        </div>
        <form
          className="chat-input-row"
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
        >
          <input
            id="copilot-input"
            className="chat-input"
            placeholder="Ask about cash, dues, or MILP plans..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button id="copilot-send" type="submit" className="btn btn-accent btn-icon" disabled={loading}>
            <Send size={13.5} />
          </button>
        </form>
      </div>
    </aside>
  );
}
