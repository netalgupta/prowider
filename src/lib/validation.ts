import { z } from 'zod';

export const createLeadSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Name is required')
    .max(100, 'Name is too long'),
  phone: z
    .string()
    .trim()
    .regex(/^\d{10}$/, 'Phone must be exactly 10 digits'),
  city: z
    .string()
    .trim()
    .min(1, 'City is required')
    .max(100, 'City name is too long'),
  serviceId: z
    .number({ invalid_type_error: 'Service selection is required' })
    .int()
    .min(1)
    .max(3),
  description: z
    .string()
    .trim()
    .min(10, 'Description must be at least 10 characters')
    .max(1000, 'Description is too long'),
});

export const webhookSchema = z.object({
  idempotencyKey: z
    .string()
    .min(1, 'idempotencyKey is required')
    .max(255),
  action: z.enum(['reset_quota']),
  /** Optional: reset a specific provider. Omit to reset all providers. */
  providerId: z.number().int().min(1).max(8).optional(),
});

export type CreateLeadInput = z.infer<typeof createLeadSchema>;
export type WebhookInput = z.infer<typeof webhookSchema>;
