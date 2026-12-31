import React, { useState } from 'react';
import { X, CheckCircle2, Edit3, XCircle } from 'lucide-react';
import { formatINR } from '../utils/format';

export default function ApprovalModal({ plan, open, onClose, onConfirm, purchaseAmount }) {
  const [action, setAction] = useState('accepted');
  const [note, setNote] = useState('');
  const [approver, setApprover] = useState('Uday Kolse (Owner)');
  const [saving, setSaving] = useState(false);

  if (!open || !plan) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onConfirm({
        plan_code: plan.code,
        plan_title: plan.label,
        action,
        purchase_amount: purchaseAmount,
        schedule: plan.schedule,
        lowest_cash: plan.lowest_cash,
        disruption_score: plan.disruption_score,
        owner_note: note,
        approved_by: approver,
      });
      setNote('');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 16px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div>
            <div style={{ fontSize: 14, fontWeight: 650 }}>Owner Decision Approval</div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
              {plan.code.replace('_', ' ')}: {plan.label} · Logged to database audit trail
            </div>
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 13 }}>
          <div className="plan-stats" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            <div>
              <div className="plan-stat-label">Order Total</div>
              <div className="plan-stat-val mono">{formatINR(purchaseAmount)}</div>
            </div>
            <div>
              <div className="plan-stat-label">Lowest Cash</div>
              <div className="plan-stat-val mono">{formatINR(plan.lowest_cash)}</div>
            </div>
            <div>
              <div className="plan-stat-label">Disruption Score</div>
              <div className="plan-stat-val mono">{plan.disruption_score}</div>
            </div>
          </div>

          <div>
            <div className="control-label" style={{ marginBottom: 6 }}>Decision Action</div>
            <div className="grid-3">
              {[
                { id: 'accepted', label: 'Accept Plan', icon: CheckCircle2 },
                { id: 'edited', label: 'Edit / Modify', icon: Edit3 },
                { id: 'rejected', label: 'Reject', icon: XCircle },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = action === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`btn ${active ? 'btn-accent' : ''}`}
                    onClick={() => setAction(opt.id)}
                  >
                    <Icon size={13.5} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="control-label" style={{ display: 'block', marginBottom: 4 }}>
              Approver Name
            </label>
            <input
              className="chat-input"
              style={{ width: '100%' }}
              value={approver}
              onChange={(e) => setApprover(e.target.value)}
            />
          </div>

          <div>
            <label className="control-label" style={{ display: 'block', marginBottom: 4 }}>
              Owner Note (e.g., supplier split confirmed)
            </label>
            <textarea
              className="chat-input"
              style={{ width: '100%', height: 68, paddingTop: 8, resize: 'vertical' }}
              placeholder="Confirmed with distributor that split delivery of ₹1L now + ₹1L on Day 20 is acceptable..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Record Decision'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
