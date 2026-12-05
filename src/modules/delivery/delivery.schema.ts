import { z } from 'zod';

export const claimableDeliveriesQuerySchema = z.object({
  query: z.object({
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    zone: z.string().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  }),
});

export const myDeliveriesQuerySchema = z.object({
  query: z.object({
    filter: z.enum(['active', 'completed', 'all']).default('all'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
});

export const completeDeliverySchema = z.object({
  body: z.object({
    pin: z
      .string()
      .regex(/^\d{4,6}$/, 'Delivery PIN must be 4 to 6 digits'),
  }),
});

export const reportDeliveryIssueSchema = z.object({
  body: z.object({
    type: z.enum([
      'LATE_DELIVERY',
      'FAILED_DELIVERY',
      'RIDER_NO_SHOW',
      'ACCIDENT',
      'ITEM_MISSING',
      'SUSPECTED_FRAUD',
    ]),
    description: z.string().min(10, 'Description must be at least 10 characters'),
  }),
});
