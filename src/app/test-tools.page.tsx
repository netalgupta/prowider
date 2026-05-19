'use client';

import { useState } from 'react';

// ─── Types ────────────────────────────────────────────────────────────────────

type TestStatus = 'idle' | 'loading' | 'done' | 'error';

interface PanelState {
  status: TestStatus;
  result: unknown;
}

function emptyPanel(): PanelState {
  return { status: 'idle', result: null };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function generateKey(): string {
  return `webhook-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function prettyJson(val: unknown): string {
  return JSON.stringify(val, null, 2);
}

// ─── ResultBox ────────────────────────────────────────────────────────────────

function ResultBox({ state }: { state: PanelState }) {
  if (state.status === 'idle') return null;
  if (state.status === 'loading') {
    return (
      <div className="result-box" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span className="spinner" />
        <span style={{ color: 'var(--text-dim)' }}>Processing…</span>
      </div>
    );
  }
  return (
    <div
      className="result-box"
      style={{
        borderColor:
          state.status === 'error' ? 'var(--danger)' : 'var(--success)',
      }}
    >
      {prettyJson(state.result)}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function TestToolsPage() {
  // Panel 1 — Reset quota (new idempotency key each time → new effect)
  const [resetPanel, setResetPanel] = useState<PanelState>(emptyPanel());

  // Panel 2 — Idempotency test (same key repeated)
  const [idempotencyKey] = useState<string>(generateKey);
  const [idempotencyPanel, setIdempotencyPanel] = useState<PanelState>(emptyPanel());
  const [idempotencyCallCount, setIdempotencyCallCount] = useState(0);

  // Panel 3 — Bulk concurrent lead generation
  const [bulkPanel, setBulkPanel] = useState<PanelState>(emptyPanel());

  // ── Webhook call helper ────────────────────────────────────────────────────
  async function callWebhook(
    key: string,
    action: string,
    setPanel: (s: PanelState) => void,
  ) {
    setPanel({ status: 'loading', result: null });
    try {
      const res = await fetch('/api/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idempotencyKey: key, action }),
      });
      const data = await res.json();
      setPanel({ status: res.ok ? 'done' : 'error', result: data });
    } catch (err: unknown) {
      setPanel({ status: 'error', result: { error: String(err) } });
    }
  }

  // ── Panel 1: Reset quota ───────────────────────────────────────────────────
  async function handleResetQuota() {
    // Each click generates a fresh idempotency key → genuinely resets quota
    const key = generateKey();
    await callWebhook(key, 'reset_quota', setResetPanel);
  }

  // ── Panel 2: Idempotency test ──────────────────────────────────────────────
  // Uses the SAME key every time — second+ calls should be no-ops
  async function handleIdempotencyTest() {
    setIdempotencyCallCount((c) => c + 1);
    await callWebhook(idempotencyKey, 'reset_quota', setIdempotencyPanel);
  }

  // ── Panel 3: Bulk concurrent leads ────────────────────────────────────────
  async function handleBulkGenerate() {
    setBulkPanel({ status: 'loading', result: null });
    try {
      const res = await fetch('/api/test/bulk-leads', { method: 'POST' });
      const data = await res.json();
      setBulkPanel({ status: res.ok ? 'done' : 'error', result: data });
    } catch (err: unknown) {
      setBulkPanel({ status: 'error', result: { error: String(err) } });
    }
  }

  return (
    <div>
      <h1 className="page-title">Test Tools</h1>
      <p className="page-subtitle">
        Internal testing panel — simulates payment gateway webhooks and stress-tests the allocation engine.
      </p>

      <div
        className="alert alert-warning mb-24"
        style={{ marginBottom: 32 }}
      >
        <strong>⚠ Testing Environment Only</strong>
        <br />
        These actions simulate external events. Webhook calls that reset quota are only available here —
        not from the customer-facing service request form.
      </div>

      {/* ── Section 1: Reset Quota ─────────────────────────────────────────── */}
      <div className="test-section">
        <div className="test-section-title">Webhook Simulation</div>

        <div className="test-card">
          <div className="test-card-title">Reset Provider Quota</div>
          <div className="test-card-desc">
            Simulates a payment gateway sending a successful subscription confirmation.
            Resets all providers&apos; monthly quota back to 10.
            Each click uses a fresh idempotency key — this is a genuine reset each time.
          </div>
          <button
            className="btn btn-success"
            onClick={handleResetQuota}
            disabled={resetPanel.status === 'loading'}
          >
            {resetPanel.status === 'loading' ? (
              <><span className="spinner" /> Processing…</>
            ) : (
              '↺ Reset All Provider Quotas to 10'
            )}
          </button>
          <ResultBox state={resetPanel} />
        </div>
      </div>

      {/* ── Section 2: Idempotency ────────────────────────────────────────────── */}
      <div className="test-section">
        <div className="test-section-title">Idempotency Safety Test</div>

        <div className="test-card">
          <div className="test-card-title">Repeat Webhook Call (Same Key)</div>
          <div className="test-card-desc">
            This button uses the <strong>same</strong> idempotency key every time it&apos;s clicked.
            The quota resets only on the first call. Subsequent calls return{' '}
            <code style={{ color: 'var(--accent)' }}>idempotent: true</code> with no side effects.
            <br />
            <br />
            <span className="text-dim">
              Fixed key for this session:{' '}
              <code
                className="mono"
                style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}
              >
                {idempotencyKey}
              </code>
            </span>
            {idempotencyCallCount > 0 && (
              <span
                style={{
                  display: 'block',
                  marginTop: 6,
                  color: idempotencyCallCount > 1 ? 'var(--success)' : 'var(--text-dim)',
                  fontSize: '0.82rem',
                }}
              >
                {idempotencyCallCount === 1
                  ? 'First call — quota reset performed.'
                  : `Call #${idempotencyCallCount} — idempotent no-op expected. ✓`}
              </span>
            )}
          </div>
          <button
            className="btn btn-warning"
            onClick={handleIdempotencyTest}
            disabled={idempotencyPanel.status === 'loading'}
          >
            {idempotencyPanel.status === 'loading' ? (
              <><span className="spinner" /> Processing…</>
            ) : (
              `Call Webhook (Same Key) — Click #${idempotencyCallCount + 1}`
            )}
          </button>
          <ResultBox state={idempotencyPanel} />
        </div>
      </div>

      {/* ── Section 3: Concurrency Test ──────────────────────────────────────── */}
      <div className="test-section">
        <div className="test-section-title">Concurrency Stress Test</div>

        <div className="test-card">
          <div className="test-card-title">Generate 10 Leads Simultaneously</div>
          <div className="test-card-desc">
            Fires 10 lead creation requests in parallel (Promise.allSettled) to stress-test the
            allocation engine. All 10 run concurrently server-side. The advisory lock + FOR UPDATE
            strategy ensures no race conditions, no duplicate assignments, and correct round-robin
            pointer advancement.
            <br />
            <br />
            Each lead gets a unique phone number (timestamp-based) so duplicate-lead constraints
            don&apos;t interfere. Open the{' '}
            <a href="/dashboard" style={{ color: 'var(--accent)' }}>
              Provider Dashboard
            </a>{' '}
            in another tab and watch it update in real time.
          </div>
          <button
            className="btn btn-primary"
            onClick={handleBulkGenerate}
            disabled={bulkPanel.status === 'loading'}
          >
            {bulkPanel.status === 'loading' ? (
              <><span className="spinner" /> Generating 10 leads…</>
            ) : (
              '⚡ Generate 10 Concurrent Leads'
            )}
          </button>
          <ResultBox state={bulkPanel} />
        </div>
      </div>

      {/* ── Info box ─────────────────────────────────────────────────────────── */}
      <div className="card" style={{ marginTop: 8 }}>
        <p className="card-title">How Idempotency Works</p>
        <p className="text-dim" style={{ fontSize: '0.875rem', lineHeight: 1.7 }}>
          Every webhook call must include an <code className="mono">idempotencyKey</code>.
          On first receipt, the key is atomically inserted into the <code className="mono">webhook_events</code> table
          (unique primary key). If a duplicate key arrives, PostgreSQL raises a unique constraint violation —
          the action is skipped and <code className="mono">idempotent: true</code> is returned.
          This is immune to race conditions because the uniqueness check and insert are the same operation.
        </p>
      </div>
    </div>
  );
}
