import React, { useState } from 'react';
import { Bot, Send, Check, X, ShieldAlert } from 'lucide-react';

const SAMPLE_PROMPTS = [
  'Who can join soon?',
  'What is our referral bonus policy?',
  'Move Aarav Patel to Screening',
  'Move Aarav Patel to Offer',
  "What is the CEO's favorite coffee?",
];

export function CopilotPanel({ messages, onSend, onConfirmAction, onRejectAction, loading, role }) {
  const [input, setInput] = useState('');

  const submit = (text) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    setInput('');
    onSend(trimmed);
  };

  return (
    <aside className="card copilot">
      <div className="row-between" style={{ paddingBottom: 8, borderBottom: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Bot size={18} color="var(--primary)" />
          <div>
            <strong style={{ fontSize: '0.95rem' }}>AI Recruitment Copilot</strong>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              Cites sources • Says IDK • Never edits without Yes
            </div>
          </div>
        </div>
        <span className="badge primary">{role}</span>
      </div>

      <div className="prompt-chips">
        {SAMPLE_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="prompt-chip"
            onClick={() => submit(prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>

      <div className="copilot-messages">
        {messages.map((msg, idx) => (
          <div key={idx} className={`msg ${msg.role}`}>
            <div>{msg.content}</div>

            {msg.toolCalls?.length > 0 && (
              <div style={{ marginTop: 6, fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                Tools: {msg.toolCalls.map((t) => `${t.tool} (${t.resultSummary})`).join(' · ')}
              </div>
            )}

            {msg.citations?.length > 0 && (
              <div className="citations">
                {msg.citations.map((c, cIdx) => (
                  <span key={cIdx} className="citation-chip" title={c.detail}>
                    {c.label}
                  </span>
                ))}
              </div>
            )}

            {msg.pendingActions?.map((act) => (
              <div key={act.id} className={`action-card ${act.status}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong style={{ fontSize: '0.8rem' }}>
                    {act.status === 'pending' && 'Approval Required'}
                    {act.status === 'approved' && 'Approved & Applied'}
                    {act.status === 'rejected' && 'Cancelled by User'}
                    {act.status === 'denied' && 'Blocked by Server Permissions'}
                  </strong>
                  <span className="badge">{act.proposed_by_role}</span>
                </div>
                <div style={{ fontSize: '0.8rem', marginTop: 4 }}>{act.summary}</div>
                {act.result && (
                  <div style={{ fontSize: '0.77rem', marginTop: 4, color: 'var(--text-muted)' }}>
                    <ShieldAlert size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    {act.result}
                  </div>
                )}
                {act.status === 'pending' && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button
                      className="btn btn-success btn-sm"
                      onClick={() => onConfirmAction(act.id)}
                    >
                      <Check size={13} /> Approve &amp; Apply
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={() => onRejectAction(act.id)}
                    >
                      <X size={13} /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
        {loading && <div className="msg assistant">Thinking &amp; checking live data...</div>}
      </div>

      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
      >
        <input
          className="input"
          placeholder="Ask about candidates, policies, or propose an update..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={loading || !input.trim()}>
          <Send size={14} />
        </button>
      </form>
    </aside>
  );
}
