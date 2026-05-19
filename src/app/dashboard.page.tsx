'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import type { ProviderWithAssignments, LeadAssignedEvent, QuotaResetEvent } from '@/types';

// ─── Config ───────────────────────────────────────────────────────────────────

/**
 * Polling is the PRIMARY real-time mechanism. It is guaranteed to work on every
 * deployment platform — Vercel, Railway, Render, local dev.
 *
 * SSE is layered on top as an enhancement: when the server supports persistent
 * connections (Railway, Render, local), SSE triggers an immediate re-fetch
 * instead of waiting up to POLL_INTERVAL_MS. The dashboard is always fresh
 * regardless of whether SSE is available.
 *
 * This design was a deliberate choice: the spec explicitly lists polling as
 * an accepted method, and relying solely on SSE would break on Vercel serverless
 * where each function invocation is an isolated process (no shared in-memory
 * broadcaster state between the /api/leads and /api/sse instances).
 */
const POLL_INTERVAL_MS = 3000;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getQuotaClass(quota: number): string {
  if (quota === 0) return 'quota-zero';
  if (quota <= 3) return 'quota-low';
  return 'quota-ok';
}

function getQuotaBarClass(quota: number): string {
  if (quota === 0) return 'zero';
  if (quota <= 3) return 'low';
  return '';
}

function formatTime(dateStr: string): string {
  return new Date(dateStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const [providers, setProviders] = useState<ProviderWithAssignments[]>([]);
  const [loading, setLoading] = useState(true);
  const [realtimeStatus, setRealtimeStatus] = useState<'connecting' | 'polling' | 'sse'>('connecting');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [newLeads, setNewLeads] = useState<Set<number>>(new Set());
  const [flashProviders, setFlashProviders] = useState<Set<number>>(new Set());

  const eventSourceRef = useRef<EventSource | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectDelayRef = useRef(2000);
  // Tracks all lead IDs we have already seen — used to detect new arrivals
  const knownLeadIdsRef = useRef<Set<number>>(new Set());

  // ─── Core fetch ────────────────────────────────────────────────────────────
  const fetchProviders = useCallback(async (detectNew: boolean) => {
    try {
      const res = await fetch('/api/providers');
      if (!res.ok) return;
      const data: ProviderWithAssignments[] = await res.json();

      if (detectNew) {
        const newLeadIds: number[] = [];
        const newProviderIds: number[] = [];

        for (const provider of data) {
          for (const assignment of provider.assignments) {
            if (!knownLeadIdsRef.current.has(assignment.lead.id)) {
              newLeadIds.push(assignment.lead.id);
              if (!newProviderIds.includes(provider.id)) {
                newProviderIds.push(provider.id);
              }
            }
          }
        }

        if (newLeadIds.length > 0) {
          setFlashProviders(new Set(newProviderIds));
          setNewLeads(new Set(newLeadIds));
          setTimeout(() => setFlashProviders(new Set()), 1500);
          setTimeout(() => setNewLeads(new Set()), 1200);
        }
      }

      // Always update known lead set
      for (const provider of data) {
        for (const a of provider.assignments) {
          knownLeadIdsRef.current.add(a.lead.id);
        }
      }

      setProviders(data);
      setLastUpdated(new Date());
    } catch {
      // Silent — next tick will retry
    } finally {
      setLoading(false);
    }
  }, []);

  // ─── Polling (primary) ─────────────────────────────────────────────────────
  const startPolling = useCallback(() => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    pollTimerRef.current = setInterval(() => fetchProviders(true), POLL_INTERVAL_MS);
  }, [fetchProviders]);

  // ─── SSE (enhancement — delivers instant updates on persistent servers) ────
  const connectSSE = useCallback(() => {
    if (typeof window === 'undefined') return;
    eventSourceRef.current?.close();

    const es = new EventSource('/api/sse');
    eventSourceRef.current = es;

    es.addEventListener('open', () => {
      setRealtimeStatus('sse');
      reconnectDelayRef.current = 2000;
    });

    // SSE event → immediate fetch instead of waiting for next poll tick
    es.addEventListener('lead_assigned', (e: MessageEvent) => {
      const payload = JSON.parse(e.data) as LeadAssignedEvent;
      void payload;
      fetchProviders(true);
    });

    es.addEventListener('quota_reset', (e: MessageEvent) => {
      const payload = JSON.parse(e.data) as QuotaResetEvent;
      fetchProviders(true);
      setFlashProviders(new Set(payload.providerIds));
      setTimeout(() => setFlashProviders(new Set()), 1500);
    });

    es.addEventListener('error', () => {
      // SSE failed — polling is already running, so the dashboard stays live
      setRealtimeStatus('polling');
      es.close();
      eventSourceRef.current = null;
      // Reconnect SSE with exponential backoff
      const delay = Math.min(reconnectDelayRef.current, 30_000);
      reconnectDelayRef.current = Math.min(delay * 1.5, 30_000);
      reconnectTimerRef.current = setTimeout(connectSSE, delay);
    });
  }, [fetchProviders]);

  // ─── Lifecycle ─────────────────────────────────────────────────────────────
  useEffect(() => {
    fetchProviders(false); // Initial load
    startPolling();        // Polling starts immediately
    connectSSE();          // SSE attempted in parallel

    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      eventSourceRef.current?.close();
    };
  }, [fetchProviders, startPolling, connectSSE]);

  // ─── Derived values ────────────────────────────────────────────────────────
  const totalLeads = providers.reduce((sum, p) => sum + p.leadsReceived, 0);
  const totalQuota = providers.reduce((sum, p) => sum + p.monthlyQuota, 0);
  const fullProviders = providers.filter((p) => p.monthlyQuota === 0).length;
  const activeProviders = providers.filter((p) => p.monthlyQuota > 0).length;

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <div>
      {/* Header */}
      <div className="flex-between mb-24">
        <div>
          <h1 className="page-title">Provider Dashboard</h1>
          <p className="page-subtitle">
            Real-time lead assignment monitoring · {providers.length} providers
          </p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
          <div className="live-indicator">
            <span
              className={`live-dot ${realtimeStatus !== 'connecting' ? '' : 'disconnected'}`}
            />
            {realtimeStatus === 'sse'
              ? 'Live — SSE'
              : realtimeStatus === 'polling'
              ? `Live — polling every ${POLL_INTERVAL_MS / 1000}s`
              : 'Connecting…'}
          </div>
          {lastUpdated && (
            <span className="text-dim text-small">
              Updated {lastUpdated.toLocaleTimeString()}
            </span>
          )}
        </div>
      </div>

      {/* Summary stats */}
      {!loading && providers.length > 0 && (
        <div
          className="card mb-24"
          style={{ display: 'flex', gap: 32, flexWrap: 'wrap', padding: '16px 24px' }}
        >
          <div className="stat">
            <span className="stat-label">Total Leads Distributed</span>
            <span className="stat-value mono">{totalLeads}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Remaining Quota (all)</span>
            <span className="stat-value mono">{totalQuota}</span>
          </div>
          <div className="stat">
            <span className="stat-label">Providers at Quota</span>
            <span className={`stat-value mono ${fullProviders > 0 ? 'quota-zero' : 'quota-ok'}`}>
              {fullProviders}
            </span>
          </div>
          <div className="stat">
            <span className="stat-label">Active Providers</span>
            <span className="stat-value mono quota-ok">{activeProviders}</span>
          </div>
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--text-dim)' }}>
          <div
            className="spinner"
            style={{ width: 32, height: 32, borderWidth: 3, margin: '0 auto 12px' }}
          />
          <p>Loading provider data…</p>
        </div>
      )}

      {/* Provider cards */}
      {!loading && (
        <div className="provider-grid">
          {providers.map((provider) => {
            const isFlashing = flashProviders.has(provider.id);
            const quotaClass = getQuotaClass(provider.monthlyQuota);
            const barClass = getQuotaBarClass(provider.monthlyQuota);
            const barWidth = Math.max(0, (provider.monthlyQuota / 10) * 100);

            return (
              <div
                key={provider.id}
                className={`provider-card ${isFlashing ? 'is-flashing' : ''}`}
              >
                <div className="provider-card-header">
                  <span className="provider-name">{provider.name}</span>
                  <span
                    className={`badge ${
                      provider.monthlyQuota === 0
                        ? 'badge-red'
                        : provider.monthlyQuota <= 3
                        ? 'badge-yellow'
                        : 'badge-green'
                    }`}
                  >
                    {provider.monthlyQuota === 0 ? 'Quota Full' : 'Active'}
                  </span>
                </div>

                <div className="provider-stats">
                  <div className="stat">
                    <span className="stat-label">Quota Left</span>
                    <span className={`stat-value ${quotaClass}`}>{provider.monthlyQuota}</span>
                  </div>
                  <div className="stat">
                    <span className="stat-label">Leads Received</span>
                    <span className="stat-value">{provider.leadsReceived}</span>
                  </div>
                  <div className="stat">
                    <span className="stat-label">Max / Month</span>
                    <span className="stat-value" style={{ color: 'var(--text-dim)' }}>10</span>
                  </div>
                </div>

                <div className="quota-bar-wrap">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      marginBottom: 6,
                      fontSize: '0.72rem',
                      color: 'var(--text-dim)',
                    }}
                  >
                    <span>Quota remaining</span>
                    <span>
                      {provider.leadsReceived} used /{' '}
                      {provider.leadsReceived + provider.monthlyQuota} total
                    </span>
                  </div>
                  <div className="quota-bar-track">
                    <div
                      className={`quota-bar-fill ${barClass}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>

                <div className="provider-leads">
                  {provider.assignments.length === 0 ? (
                    <p className="empty-leads">No leads assigned yet.</p>
                  ) : (
                    provider.assignments.slice(0, 15).map((a) => {
                      const isNew = newLeads.has(a.lead.id);
                      return (
                        <div
                          key={a.id}
                          className={`lead-item ${isNew ? 'is-new' : ''}`}
                        >
                          <div className="lead-dot" />
                          <div className="lead-meta">
                            <div className="lead-name">{a.lead.name}</div>
                            <div className="lead-sub">
                              {a.lead.service.name} · {a.lead.city} ·{' '}
                              <span title={new Date(a.lead.createdAt).toLocaleString()}>
                                {formatDate(a.lead.createdAt)} {formatTime(a.lead.createdAt)}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  {provider.assignments.length > 15 && (
                    <p className="text-dim text-small" style={{ paddingTop: 6 }}>
                      +{provider.assignments.length - 15} more
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
