/**
 * Server-Sent Events broadcaster.
 *
 * Maintains a Set of active SSE client writers. When a lead is assigned or
 * quota is reset, all connected dashboard clients are notified without polling.
 *
 * Production note: For multi-instance deployments, replace this in-process
 * Set with a Redis pub/sub channel (e.g. ioredis subscribe/publish).
 * For a single-server deployment this is correct and sufficient.
 */

export type SSEClientWriter = {
  write: (data: Uint8Array) => Promise<void>;
};

// Module-level singleton — persists for the lifetime of the Node.js process
const clients = new Set<SSEClientWriter>();
const encoder = new TextEncoder();

/**
 * Register an SSE client. Returns a cleanup function that removes the client.
 */
export function addSSEClient(writer: SSEClientWriter): () => void {
  clients.add(writer);
  return () => {
    clients.delete(writer);
  };
}

export function getClientCount(): number {
  return clients.size;
}

/**
 * Broadcast a named SSE event to all connected clients.
 * Dead clients (write errors) are removed automatically.
 */
function broadcast(eventName: string, data: unknown): void {
  if (clients.size === 0) return;

  const message = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  const encoded = encoder.encode(message);
  const dead: SSEClientWriter[] = [];

  for (const client of Array.from(clients)) {
    client.write(encoded).catch(() => {
      dead.push(client);
    });
  }

  // Prune dead connections
  for (const client of dead) {
    clients.delete(client);
  }
}

/**
 * Notify all dashboards that a new lead has been assigned.
 */
export function broadcastLeadAssigned(payload: {
  leadId: number;
  serviceId: number;
  serviceName: string;
  providerIds: number[];
}): void {
  broadcast('lead_assigned', payload);
}

/**
 * Notify all dashboards that provider quotas have been reset.
 */
export function broadcastQuotaReset(payload: {
  providerIds: number[];
  newQuota: number;
}): void {
  broadcast('quota_reset', payload);
}
