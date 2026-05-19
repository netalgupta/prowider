import Link from 'next/link';

export default function HomePage() {
  return (
    <div>
      <div className="home-hero">
        <h1>
          <span>Prowider</span> Lead Distribution
        </h1>
        <p>
          A production-grade mini lead generation and distribution system.
          <br />
          Leads are automatically allocated to providers using fair round-robin assignment.
        </p>
        <div className="home-links">
          <Link href="/request-service" className="btn btn-primary btn-lg">
            Submit a Service Request
          </Link>
          <Link href="/dashboard" className="btn btn-secondary btn-lg">
            View Provider Dashboard
          </Link>
        </div>
      </div>

      <hr className="divider" />

      <div className="mb-16">
        <p className="card-title">Allocation Rules</p>
        <div className="rule-grid">
          <div className="rule-card">
            <div className="rule-service">Service 1</div>
            <div className="rule-label">Providers</div>
            <span className="rule-tag mandatory">P1 (mandatory)</span>
            <span className="rule-tag">P2 (pool)</span>
            <span className="rule-tag">P3 (pool)</span>
            <span className="rule-tag">P4 (pool)</span>
            <div className="text-small text-dim" style={{ marginTop: 8 }}>
              P1 always assigned · 2 picked from pool [2,3,4] via round-robin
            </div>
          </div>

          <div className="rule-card">
            <div className="rule-service">Service 2</div>
            <div className="rule-label">Providers</div>
            <span className="rule-tag mandatory">P5 (mandatory)</span>
            <span className="rule-tag">P6 (pool)</span>
            <span className="rule-tag">P7 (pool)</span>
            <span className="rule-tag">P8 (pool)</span>
            <div className="text-small text-dim" style={{ marginTop: 8 }}>
              P5 always assigned · 2 picked from pool [6,7,8] via round-robin
            </div>
          </div>

          <div className="rule-card">
            <div className="rule-service">Service 3</div>
            <div className="rule-label">Providers</div>
            <span className="rule-tag mandatory">P1 (mandatory)</span>
            <span className="rule-tag mandatory">P4 (mandatory)</span>
            <span className="rule-tag">P2,3,5,6,7,8 (pool)</span>
            <div className="text-small text-dim" style={{ marginTop: 8 }}>
              P1+P4 always assigned · 1 picked from pool [2,3,5,6,7,8]
            </div>
          </div>
        </div>
      </div>

      <div className="rule-grid">
        <div className="rule-card">
          <div className="rule-service">Fair Distribution</div>
          <div className="rule-label">Round-Robin</div>
          <div className="text-small text-dim">
            Pool selection advances a persistent DB pointer. State survives server restarts.
            Concurrent requests serialize via PostgreSQL advisory locks + row-level FOR UPDATE.
          </div>
        </div>
        <div className="rule-card">
          <div className="rule-service">Quota System</div>
          <div className="rule-label">10 leads / provider / month</div>
          <div className="text-small text-dim">
            Quota is enforced atomically inside the allocation transaction.
            Reset via idempotent webhook call only.
          </div>
        </div>
        <div className="rule-card">
          <div className="rule-service">Real-time Updates</div>
          <div className="rule-label">Server-Sent Events</div>
          <div className="text-small text-dim">
            Dashboard subscribes to SSE stream. Lead assignment triggers push
            notification — no polling, no manual refresh needed.
          </div>
        </div>
      </div>
    </div>
  );
}
