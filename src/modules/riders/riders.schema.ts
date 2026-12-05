import { z } from 'zod';

export const becomeRiderSchema = z.object({
  body: z.object({
    vehicleType: z.enum(['BIKE', 'BICYCLE', 'CAR', 'VAN']).optional(),
    vehiclePlate: z.string().min(2).max(20).optional(),
    deliveryZone: z.string().min(2).max(100).optional(),
  }),
});

export const updateRiderProfileSchema = z.object({
  body: z.object({
    phone: z.string().min(7).max(20).optional(),
    vehicleType: z.enum(['BIKE', 'BICYCLE', 'CAR', 'VAN']).optional(),
    vehiclePlate: z.string().min(2).max(20).optional(),
    deliveryZone: z.string().min(2).max(100).optional(),
    bankName: z.string().min(2).max(100).optional(),
    bankCode: z.string().min(2).max(20).optional(),
    accountNumber: z.string().min(6).max(20).optional(),
    accountName: z.string().min(2).max(100).optional(),
  }),
});

export const updateRiderStatusSchema = z.object({
  body: z.object({
    status: z.enum(['ONLINE', 'OFFLINE']),
  }),
});

export const updateRiderLocationSchema = z.object({
  body: z.object({
    lat: z.number().min(-90, 'Latitude must be >= -90').max(90, 'Latitude must be <= 90'),
    lng: z.number().min(-180, 'Longitude must be >= -180').max(180, 'Longitude must be <= 180'),
    deliveryZone: z.string().min(2).max(100).optional(),
  }),
});

export const uploadVerificationDocSchema = z.object({
  body: z.object({
    documentType: z.enum(['ID_CARD', 'PASSPORT', 'SELFIE', 'VEHICLE_REG', 'DRIVERS_LICENSE']),
  }),
});

export const requestWithdrawalSchema = z.object({
  body: z.object({
    amount: z.number().positive('Withdrawal amount must be greater than zero'),
    bankName: z.string().min(2).max(100).optional(),
    accountNumber: z.string().min(6).max(20).optional(),
    accountName: z.string().min(2).max(100).optional(),
  }),
});

export const riderPaginationQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
});

export const riderNotificationsQuerySchema = z.object({
  query: z.object({
    unreadOnly: z
      .string()
      .optional()
      .transform((v) => (v === 'true' ? true : v === 'false' ? false : undefined)),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
});
