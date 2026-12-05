import prisma from '../../database/prisma';
import { AppError } from '../../utils/AppError';
import bcrypt from 'bcrypt';

/**
 * Compute great-circle distance between two lat/lng points in kilometres (Haversine).
 */
export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371; // Earth radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

async function getNumericSetting(key: string, defaultValue: number): Promise<number> {
  const setting = await prisma.platformSetting.findUnique({ where: { key } });
  if (!setting) return defaultValue;
  const parsed = parseFloat(setting.value);
  return isNaN(parsed) ? defaultValue : parsed;
}

export class DeliveryService {
  /**
   * Ensure rider exists, is APPROVED, and is not suspended.
   */
  private static async assertEligibleRider(userId: string, requireOnline = false) {
    const rider = await prisma.rider.findUnique({ where: { userId } });
    if (!rider) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    if (rider.suspendedUntil && rider.suspendedUntil > new Date()) {
      throw new AppError(
        `Rider account is suspended until ${rider.suspendedUntil.toISOString()}`,
        403,
        'RIDER_SUSPENDED',
      );
    }

    if (rider.verificationStatus !== 'APPROVED') {
      throw new AppError(
        'Rider KYC verification is required before accessing deliveries',
        403,
        'VERIFICATION_REQUIRED',
      );
    }

    if (requireOnline && rider.status !== 'ONLINE') {
      throw new AppError(
        'You must be ONLINE to claim a delivery',
        422,
        'RIDER_OFFLINE',
      );
    }

    return rider;
  }

  /**
   * Web TRD §4.2 & §5.4 — List claimable deliveries within `claim_radius_km` of rider's location.
   */
  static async getClaimableDeliveries(
    userId: string,
    opts: { lat?: number; lng?: number; zone?: string; page?: number; limit?: number },
  ) {
    const rider = await this.assertEligibleRider(userId, false);
    const { page = 1, limit = 20, zone } = opts;

    const riderLat = opts.lat ?? rider.lastLocationLat;
    const riderLng = opts.lng ?? rider.lastLocationLng;

    if (riderLat == null || riderLng == null) {
      throw new AppError(
        'Rider location is required to discover nearby claimable deliveries',
        422,
        'LOCATION_REQUIRED',
      );
    }

    const claimRadiusKm = await getNumericSetting('claim_radius_km', 10);

    const candidateDeliveries = await prisma.delivery.findMany({
      where: {
        riderId: null,
        claimLockedAt: null,
        ...(zone ? { deliveryZone: zone } : {}),
        order: {
          status: 'READY_FOR_PICKUP',
        },
      },
      include: {
        order: {
          include: {
            business: {
              select: {
                id: true,
                name: true,
                address: true,
                locationLat: true,
                locationLng: true,
              },
            },
            address: {
              select: {
                street: true,
                city: true,
                state: true,
              },
            },
            items: {
              select: { quantity: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    // Filter by configurable radius around business pickup location
    const withinRadius = candidateDeliveries
      .map((del) => {
        const bizLat = del.order.business.locationLat;
        const bizLng = del.order.business.locationLng;
        const distanceKm =
          bizLat != null && bizLng != null
            ? calculateDistanceKm(riderLat, riderLng, bizLat, bizLng)
            : null;

        return {
          delivery: del,
          distanceKm,
        };
      })
      .filter(({ distanceKm }) => distanceKm === null || distanceKm <= claimRadiusKm)
      .sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));

    const total = withinRadius.length;
    const start = (page - 1) * limit;
    const paged = withinRadius.slice(start, start + limit).map(({ delivery, distanceKm }) => ({
      id: delivery.id,
      orderId: delivery.orderId,
      deliveryZone: delivery.deliveryZone,
      distanceKm,
      deliveryFee: delivery.order.deliveryFee,
      itemsCount: delivery.order.items.reduce((acc, i) => acc + i.quantity, 0),
      business: delivery.order.business,
      dropoffAddress: delivery.order.address,
      createdAt: delivery.createdAt,
    }));

    return {
      deliveries: paged,
      radiusKm: claimRadiusKm,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Web TRD §4.2, §4.3 & §5.4 — Atomic delivery claim race.
   *
   * Uses a single-statement conditional UPDATE (`updateMany` where `riderId: null`)
   * inside a PostgreSQL transaction so concurrent claim requests resolve atomically:
   * the winner gets `count === 1` and losers receive `409 ORDER_ALREADY_CLAIMED`.
   */
  static async claimDelivery(userId: string, deliveryId: string) {
    const rider = await this.assertEligibleRider(userId, true);

    return prisma.$transaction(async (tx) => {
      const existing = await tx.delivery.findUnique({
        where: { id: deliveryId },
        include: {
          order: {
            include: {
              business: { select: { id: true, name: true, userId: true } },
            },
          },
        },
      });

      if (!existing) {
        throw new AppError('Delivery not found', 404, 'DELIVERY_NOT_FOUND');
      }

      if (existing.riderId !== null) {
        throw new AppError('This delivery has already been claimed.', 409, 'ORDER_ALREADY_CLAIMED');
      }

      if (existing.claimLockedAt) {
        throw new AppError(
          'This delivery is currently locked for reassignment.',
          409,
          'ORDER_ALREADY_CLAIMED',
        );
      }

      if (existing.order.status !== 'READY_FOR_PICKUP') {
        throw new AppError(
          `Order is not ready for claim (current status: ${existing.order.status})`,
          422,
          'ORDER_NOT_CLAIMABLE',
        );
      }

      // Atomic conditional claim: only succeeds if riderId is still null at commit time
      const claimResult = await tx.delivery.updateMany({
        where: {
          id: deliveryId,
          riderId: null,
          claimLockedAt: null,
        },
        data: {
          riderId: rider.id,
          claimedAt: new Date(),
        },
      });

      if (claimResult.count === 0) {
        throw new AppError('This delivery has already been claimed.', 409, 'ORDER_ALREADY_CLAIMED');
      }

      const claimed = await tx.delivery.findUnique({
        where: { id: deliveryId },
        include: {
          order: {
            include: {
              business: { select: { id: true, name: true, address: true, locationLat: true, locationLng: true } },
              address: true,
              customer: { select: { id: true, phone: true } },
            },
          },
        },
      });

      // Notify Customer and Business (Web TRD §5.7)
      await tx.notification.createMany({
        data: [
          {
            userId: existing.order.customerId,
            title: 'Rider Assigned',
            message: `A rider has claimed your order and is heading to ${existing.order.business.name} for pickup.`,
            type: 'IN_APP',
          },
          {
            userId: existing.order.business.userId,
            title: 'Order Claimed by Rider',
            message: `Order ${existing.orderId} has been claimed by a rider for pickup.`,
            type: 'IN_APP',
          },
        ],
      });

      await tx.auditLog.create({
        data: {
          action: 'delivery.claim',
          actorId: userId,
          actorRole: 'RIDER',
          entityType: 'Delivery',
          entityId: deliveryId,
          after: JSON.stringify({ riderId: rider.id, orderId: existing.orderId }),
        },
      });

      if (claimed) {
        (claimed as Record<string, unknown>).pinHash = undefined;
      }

      return claimed;
    });
  }

  /**
   * List deliveries assigned to the authenticated rider.
   */
  static async getMyDeliveries(
    userId: string,
    opts: { filter?: 'active' | 'completed' | 'all'; page?: number; limit?: number },
  ) {
    const rider = await prisma.rider.findUnique({ where: { userId } });
    if (!rider) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    const { filter = 'all', page = 1, limit = 20 } = opts;
    const skip = (page - 1) * limit;

    const statusWhere =
      filter === 'active'
        ? { dropoffTime: null, order: { status: { not: 'CANCELLED' as const } } }
        : filter === 'completed'
        ? { dropoffTime: { not: null } }
        : {};

    const where = {
      riderId: rider.id,
      ...statusWhere,
    };

    const [deliveries, total] = await Promise.all([
      prisma.delivery.findMany({
        where,
        select: {
          id: true,
          orderId: true,
          riderId: true,
          failedAttempts: true,
          flaggedForReview: true,
          deliveryZone: true,
          claimedAt: true,
          pickupTime: true,
          dropoffTime: true,
          createdAt: true,
          order: {
            select: {
              id: true,
              status: true,
              deliveryFee: true,
              totalAmount: true,
              business: { select: { id: true, name: true, address: true } },
              address: { select: { street: true, city: true, state: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.delivery.count({ where }),
    ]);

    return {
      deliveries,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Get single delivery detail for the assigned rider. Never returns `pinHash`.
   */
  static async getDeliveryById(userId: string, deliveryId: string) {
    const rider = await prisma.rider.findUnique({ where: { userId } });
    if (!rider) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    const delivery = await prisma.delivery.findUnique({
      where: { id: deliveryId },
      include: {
        order: {
          include: {
            business: {
              select: { id: true, name: true, address: true, locationLat: true, locationLng: true },
            },
            address: true,
            customer: { select: { id: true, phone: true } },
            items: {
              include: { product: { select: { id: true, name: true } } },
            },
          },
        },
      },
    });

    if (!delivery) {
      throw new AppError('Delivery not found', 404, 'DELIVERY_NOT_FOUND');
    }

    if (delivery.riderId !== rider.id) {
      throw new AppError('You are not assigned to this delivery', 403, 'FORBIDDEN');
    }

    const { pinHash, ...safeDelivery } = delivery;
    return {
      ...safeDelivery,
      hasPinSet: Boolean(pinHash),
    };
  }

  /**
   * Confirm package pickup from the business -> transitions order to OUT_FOR_DELIVERY.
   */
  static async pickupDelivery(userId: string, deliveryId: string) {
    const rider = await this.assertEligibleRider(userId, false);

    return prisma.$transaction(async (tx) => {
      const delivery = await tx.delivery.findUnique({
        where: { id: deliveryId },
        include: { order: true },
      });

      if (!delivery) {
        throw new AppError('Delivery not found', 404, 'DELIVERY_NOT_FOUND');
      }

      if (delivery.riderId !== rider.id) {
        throw new AppError('You are not assigned to this delivery', 403, 'FORBIDDEN');
      }

      if (delivery.pickupTime !== null) {
        throw new AppError('Delivery has already been picked up', 409, 'ALREADY_PICKED_UP');
      }

      if (delivery.order.status !== 'READY_FOR_PICKUP') {
        throw new AppError(
          `Cannot mark pickup when order status is ${delivery.order.status}`,
          422,
          'INVALID_ORDER_STATE',
        );
      }

      const now = new Date();
      const updatedDelivery = await tx.delivery.update({
        where: { id: deliveryId },
        data: { pickupTime: now },
      });

      await tx.order.update({
        where: { id: delivery.orderId },
        data: { status: 'OUT_FOR_DELIVERY' },
      });

      await tx.notification.create({
        data: {
          userId: delivery.order.customerId,
          title: 'Order Out for Delivery',
          message: 'Your rider has picked up your order and is on the way!',
          type: 'IN_APP',
        },
      });

      await tx.auditLog.create({
        data: {
          action: 'delivery.pickup',
          actorId: userId,
          actorRole: 'RIDER',
          entityType: 'Delivery',
          entityId: deliveryId,
          before: JSON.stringify({ orderStatus: delivery.order.status, pickupTime: null }),
          after: JSON.stringify({ orderStatus: 'OUT_FOR_DELIVERY', pickupTime: now }),
        },
      });

      const { pinHash: _pinHash, ...safeDelivery } = updatedDelivery;
      return { ...safeDelivery, orderStatus: 'OUT_FOR_DELIVERY' };
    });
  }

  /**
   * Web TRD §4.2 & §5.4 — Complete delivery by verifying the customer's PIN.
   *
   * - Enforces max failed attempts (hard-stop UX case) & flags Ops incident on abuse.
   * - On success: marks DELIVERED, credits rider Wallet via immutable LedgerEntry, notifies parties.
   */
  static async completeDelivery(userId: string, deliveryId: string, pin: string) {
    const rider = await this.assertEligibleRider(userId, false);
    const maxPinAttempts = await getNumericSetting('max_pin_attempts', 5);

    const delivery = await prisma.delivery.findUnique({
      where: { id: deliveryId },
      include: {
        order: {
          include: {
            business: { select: { id: true, userId: true, name: true } },
          },
        },
      },
    });

    if (!delivery) {
      throw new AppError('Delivery not found', 404, 'DELIVERY_NOT_FOUND');
    }

    if (delivery.riderId !== rider.id) {
      throw new AppError('You are not assigned to this delivery', 403, 'FORBIDDEN');
    }

    if (delivery.dropoffTime !== null || delivery.order.status === 'DELIVERED') {
      throw new AppError('Delivery has already been completed', 409, 'ALREADY_DELIVERED');
    }

    if (delivery.order.status !== 'OUT_FOR_DELIVERY' || !delivery.pickupTime) {
      throw new AppError(
        'Delivery must be picked up and OUT_FOR_DELIVERY before completion',
        422,
        'INVALID_ORDER_STATE',
      );
    }

    if (delivery.flaggedForReview || delivery.failedAttempts >= maxPinAttempts) {
      throw new AppError(
        'Maximum PIN attempts exceeded. Delivery is flagged for Operations Admin review.',
        422,
        'PIN_ATTEMPTS_EXCEEDED',
      );
    }

    if (!delivery.pinHash) {
      throw new AppError(
        'Delivery PIN has not been issued for this order',
        422,
        'DELIVERY_PIN_NOT_SET',
      );
    }

    const isPinValid = await bcrypt.compare(pin, delivery.pinHash);

    if (!isPinValid) {
      const nextAttempts = delivery.failedAttempts + 1;
      const shouldFlag = nextAttempts >= maxPinAttempts;

      await prisma.$transaction(async (tx) => {
        await tx.delivery.update({
          where: { id: deliveryId },
          data: {
            failedAttempts: nextAttempts,
            ...(shouldFlag ? { flaggedForReview: true } : {}),
          },
        });

        if (shouldFlag) {
          await tx.incident.create({
            data: {
              type: 'SUSPECTED_FRAUD',
              status: 'OPEN',
              orderId: delivery.orderId,
              riderId: rider.id,
              businessId: delivery.order.businessId,
              description: `Delivery ${deliveryId} exceeded maximum PIN verification attempts (${nextAttempts}/${maxPinAttempts}). Flagged for Ops review.`,
              reportedBy: userId,
            },
          });
        }
      });

      if (shouldFlag) {
        throw new AppError(
          'Maximum PIN attempts exceeded. Delivery has been flagged for Operations Admin review.',
          422,
          'PIN_ATTEMPTS_EXCEEDED',
        );
      }

      throw new AppError(
        `Invalid delivery PIN. ${maxPinAttempts - nextAttempts} attempt(s) remaining.`,
        422,
        'INVALID_DELIVERY_PIN',
      );
    }

    // Valid PIN: complete delivery and credit rider wallet atomically
    return prisma.$transaction(async (tx) => {
      const dropoffTime = new Date();

      const updatedDelivery = await tx.delivery.update({
        where: { id: deliveryId },
        data: { dropoffTime },
      });

      await tx.order.update({
        where: { id: delivery.orderId },
        data: { status: 'DELIVERED' },
      });

      let wallet = await tx.wallet.findFirst({
        where: { userId, currency: 'NGN' },
      });
      if (!wallet) {
        wallet = await tx.wallet.create({
          data: { userId, currency: 'NGN', balance: 0, heldBalance: 0, status: 'ACTIVE' },
        });
      }

      const riderEarning = delivery.order.deliveryFee;
      if (riderEarning > 0) {
        await tx.ledgerEntry.create({
          data: {
            walletId: wallet.id,
            direction: 'CREDIT',
            type: 'ORDER_DELIVERY_CREDIT',
            amount: riderEarning,
            currency: wallet.currency,
            reference: `DEL-${delivery.id}`,
            referenceId: delivery.orderId,
            idempotencyKey: `DELIVERY-CREDIT-${delivery.id}`,
            description: `Delivery fee earned for order ${delivery.orderId}`,
          },
        });

        await tx.wallet.update({
          where: { id: wallet.id },
          data: { balance: { increment: riderEarning } },
        });
      }

      await tx.notification.createMany({
        data: [
          {
            userId: delivery.order.customerId,
            title: 'Order Delivered',
            message: 'Your order has been delivered. Thank you for choosing AVATAR!',
            type: 'IN_APP',
          },
          {
            userId: delivery.order.business.userId,
            title: 'Order Delivered',
            message: `Order ${delivery.orderId} has been delivered to the customer.`,
            type: 'IN_APP',
          },
          {
            userId,
            title: 'Delivery Completed',
            message: `Delivery completed! NGN ${riderEarning} has been credited to your wallet.`,
            type: 'IN_APP',
          },
        ],
      });

      await tx.auditLog.create({
        data: {
          action: 'delivery.complete',
          actorId: userId,
          actorRole: 'RIDER',
          entityType: 'Delivery',
          entityId: deliveryId,
          after: JSON.stringify({
            orderStatus: 'DELIVERED',
            dropoffTime,
            creditedAmount: riderEarning,
          }),
        },
      });

      const { pinHash: _pinHash, ...safeDelivery } = updatedDelivery;
      return {
        delivery: safeDelivery,
        orderStatus: 'DELIVERED',
        creditedAmount: riderEarning,
      };
    });
  }

  /**
   * Allow an assigned rider to report an operational incident mid-delivery.
   */
  static async reportIssue(
    userId: string,
    deliveryId: string,
    data: { type: string; description: string },
  ) {
    const rider = await prisma.rider.findUnique({ where: { userId } });
    if (!rider) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    const delivery = await prisma.delivery.findUnique({
      where: { id: deliveryId },
      include: { order: true },
    });

    if (!delivery) {
      throw new AppError('Delivery not found', 404, 'DELIVERY_NOT_FOUND');
    }

    if (delivery.riderId !== rider.id) {
      throw new AppError('You are not assigned to this delivery', 403, 'FORBIDDEN');
    }

    const incident = await prisma.incident.create({
      data: {
        type: data.type as any,
        status: 'OPEN',
        orderId: delivery.orderId,
        riderId: rider.id,
        businessId: delivery.order.businessId,
        description: data.description,
        reportedBy: userId,
      },
    });

    await prisma.auditLog.create({
      data: {
        action: 'delivery.report_issue',
        actorId: userId,
        actorRole: 'RIDER',
        entityType: 'Incident',
        entityId: incident.id,
        after: JSON.stringify({ deliveryId, orderId: delivery.orderId, type: data.type }),
      },
    });

    return incident;
  }
}
