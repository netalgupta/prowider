/**
 * SSE endpoint — keeps a persistent HTTP connection open and pushes events
 * to the client whenever leads are assigned or quotas reset.
 *
 * Uses TransformStream so Next.js App Router can stream the response.
 * The AbortSignal fires when the client closes the tab/connection.
 */

import { NextRequest } from 'next/server';
import { addSSEClient } from '@/lib/sse';

// Force Node.js runtime — Edge runtime doesn't support TransformStream cleanup
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const encoder = new TextEncoder();

  // Register this connection with the broadcaster
  const unregister = addSSEClient({
    write: (data: Uint8Array) => writer.write(data),
  });

  // Send initial ping so the browser knows the connection is live
  writer.write(encoder.encode(': connected\n\n')).catch(() => {});

  // Keep-alive ping every 25 seconds (prevents proxy timeouts)
  const pingInterval = setInterval(() => {
    writer.write(encoder.encode(': ping\n\n')).catch(() => {
      clearInterval(pingInterval);
    });
  }, 25_000);

  // Clean up when client disconnects
  req.signal.addEventListener('abort', () => {
    clearInterval(pingInterval);
    unregister();
    writer.close().catch(() => {});
  });

  return new Response(stream.readable, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // disable Nginx buffering
    },
  });
}
