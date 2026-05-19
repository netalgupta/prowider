'use client';

import { useState, useEffect } from 'react';

interface Service {
  id: number;
  name: string;
}

interface FormState {
  name: string;
  phone: string;
  city: string;
  serviceId: string;
  description: string;
}

interface FieldErrors {
  name?: string[];
  phone?: string[];
  city?: string[];
  serviceId?: string[];
  description?: string[];
}

const EMPTY_FORM: FormState = {
  name: '',
  phone: '',
  city: '',
  serviceId: '',
  description: '',
};

export default function RequestServicePage() {
  const [services, setServices] = useState<Service[]>([]);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<
    | { type: 'idle' }
    | { type: 'loading' }
    | { type: 'success'; leadId: number; providers: number[] }
    | { type: 'error'; message: string }
  >({ type: 'idle' });

  useEffect(() => {
    fetch('/api/services')
      .then((r) => r.json())
      .then(setServices)
      .catch(() => {});
  }, []);

  function handleChange(
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
  ) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    // Clear field error on change
    if (fieldErrors[name as keyof FieldErrors]) {
      setFieldErrors((prev) => ({ ...prev, [name]: undefined }));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus({ type: 'loading' });
    setFieldErrors({});

    const payload = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      city: form.city.trim(),
      serviceId: Number(form.serviceId),
      description: form.description.trim(),
    };

    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (res.status === 400 && data.details) {
        setFieldErrors(data.details as FieldErrors);
        setStatus({ type: 'idle' });
        return;
      }

      if (!res.ok) {
        setStatus({ type: 'error', message: data.error ?? 'Something went wrong.' });
        return;
      }

      setStatus({
        type: 'success',
        leadId: data.leadId,
        providers: data.assignedProviders,
      });
      setForm(EMPTY_FORM);
    } catch {
      setStatus({ type: 'error', message: 'Network error. Please try again.' });
    }
  }

  return (
    <div style={{ maxWidth: 600, margin: '0 auto' }}>
      <h1 className="page-title">Request a Service</h1>
      <p className="page-subtitle">
        Submit your enquiry and we&apos;ll connect you with the right providers.
      </p>

      {status.type === 'success' && (
        <div className="alert alert-success mb-24">
          <strong>Request submitted successfully!</strong>
          <br />
          Lead #{status.leadId} has been assigned to Provider
          {status.providers.length > 1 ? 's' : ''}{' '}
          {status.providers.map((id) => `P${id}`).join(', ')}.
          <br />
          <br />
          <a href="/dashboard" style={{ color: 'inherit', fontWeight: 600 }}>
            → View Provider Dashboard
          </a>
        </div>
      )}

      {status.type === 'error' && (
        <div className="alert alert-error mb-24">{status.message}</div>
      )}

      <div className="card">
        <form onSubmit={handleSubmit} noValidate>
          <div className="form-grid">
            <div className="form-group">
              <label className="form-label" htmlFor="name">
                Full Name
              </label>
              <input
                id="name"
                name="name"
                className="form-input"
                placeholder="John Smith"
                value={form.name}
                onChange={handleChange}
                disabled={status.type === 'loading'}
                autoComplete="name"
              />
              {fieldErrors.name && (
                <span className="form-error">{fieldErrors.name[0]}</span>
              )}
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="phone">
                Phone Number
              </label>
              <input
                id="phone"
                name="phone"
                className="form-input"
                placeholder="10-digit number"
                value={form.phone}
                onChange={handleChange}
                disabled={status.type === 'loading'}
                maxLength={10}
                inputMode="numeric"
              />
              {fieldErrors.phone && (
                <span className="form-error">{fieldErrors.phone[0]}</span>
              )}
            </div>
          </div>

          <div className="form-grid">
            <div className="form-group">
              <label className="form-label" htmlFor="city">
                City
              </label>
              <input
                id="city"
                name="city"
                className="form-input"
                placeholder="Mumbai"
                value={form.city}
                onChange={handleChange}
                disabled={status.type === 'loading'}
              />
              {fieldErrors.city && (
                <span className="form-error">{fieldErrors.city[0]}</span>
              )}
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="serviceId">
                Service Type
              </label>
              <select
                id="serviceId"
                name="serviceId"
                className="form-select"
                value={form.serviceId}
                onChange={handleChange}
                disabled={status.type === 'loading'}
              >
                <option value="">Select a service…</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              {fieldErrors.serviceId && (
                <span className="form-error">{fieldErrors.serviceId[0]}</span>
              )}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="description">
              Description
            </label>
            <textarea
              id="description"
              name="description"
              className="form-textarea"
              placeholder="Describe what you need help with…"
              value={form.description}
              onChange={handleChange}
              disabled={status.type === 'loading'}
            />
            {fieldErrors.description && (
              <span className="form-error">{fieldErrors.description[0]}</span>
            )}
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-lg btn-full"
            disabled={status.type === 'loading'}
          >
            {status.type === 'loading' ? (
              <>
                <span className="spinner" />
                Submitting…
              </>
            ) : (
              'Submit Request'
            )}
          </button>
        </form>

        <p
          className="text-dim text-small"
          style={{ marginTop: 16, textAlign: 'center' }}
        >
          The same phone number cannot be used for the same service twice.
        </p>
      </div>
    </div>
  );
}
