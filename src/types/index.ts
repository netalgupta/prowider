// ─── API Response Types ───────────────────────────────────────────────────────

export interface ApiError {
  error: string;
  details?: unknown;
}

export interface CreateLeadResponse {
  success: boolean;
  leadId: number;
  assignedProviders: number[];
  assignedCount: number;
  createdAt: string;
}

export interface WebhookResponse {
  success: boolean;
  message: string;
  idempotent: boolean;
}

// ─── Provider / Dashboard Types ───────────────────────────────────────────────

export interface LeadSummary {
  id: number;
  name: string;
  phone: string;
  city: string;
  description: string;
  createdAt: string;
  service: {
    id: number;
    name: string;
  };
}

export interface AssignmentSummary {
  id: number;
  assignedAt: string;
  lead: LeadSummary;
}

export interface ProviderWithAssignments {
  id: number;
  name: string;
  monthlyQuota: number;
  leadsReceived: number;
  assignments: AssignmentSummary[];
}

// ─── SSE Event Payloads ───────────────────────────────────────────────────────

export interface LeadAssignedEvent {
  leadId: number;
  serviceId: number;
  serviceName: string;
  providerIds: number[];
}

export interface QuotaResetEvent {
  providerIds: number[];
  newQuota: number;
}
