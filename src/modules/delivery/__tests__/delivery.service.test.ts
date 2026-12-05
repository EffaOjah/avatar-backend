import { DeliveryService, calculateDistanceKm } from '../delivery.service';
import prisma from '../../../database/prisma';
import bcrypt from 'bcrypt';

jest.mock('../../../database/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    rider: {
      findUnique: jest.fn(),
    },
    delivery: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      count: jest.fn(),
    },
    order: {
      update: jest.fn(),
    },
    wallet: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    ledgerEntry: {
      create: jest.fn(),
    },
    incident: {
      create: jest.fn(),
    },
    notification: {
      create: jest.fn(),
      createMany: jest.fn(),
    },
    platformSetting: {
      findUnique: jest.fn(),
    },
    auditLog: {
      create: jest.fn(),
    },
  },
}));

describe('DeliveryService (Rider Claim & Fulfilment)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.$transaction as jest.Mock).mockImplementation((cb: any) => {
      if (typeof cb === 'function') return cb(prisma);
      return Promise.all(cb);
    });
  });

  describe('calculateDistanceKm', () => {
    it('computes accurate Haversine distance', () => {
      // Victoria Island to Ikeja in Lagos is ~16-18 km
      const dist = calculateDistanceKm(6.4281, 3.4219, 6.6018, 3.3515);
      expect(dist).toBeGreaterThan(15);
      expect(dist).toBeLessThan(25);
    });
  });

  describe('getClaimableDeliveries', () => {
    it('filters out deliveries outside claim_radius_km and sorts nearest first', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        verificationStatus: 'APPROVED',
        lastLocationLat: 6.4281,
        lastLocationLng: 3.4219,
      });
      (prisma.platformSetting.findUnique as jest.Mock).mockResolvedValue({
        key: 'claim_radius_km',
        value: '5',
      });
      (prisma.delivery.findMany as jest.Mock).mockResolvedValue([
        {
          id: 'del-far',
          orderId: 'o-far',
          deliveryZone: 'Ikeja',
          createdAt: new Date(),
          order: {
            deliveryFee: 1500,
            business: { id: 'b-2', name: 'Far Biz', locationLat: 6.6018, locationLng: 3.3515 },
            address: { street: '1 Far St', city: 'Lagos', state: 'LA' },
            items: [{ quantity: 1 }],
          },
        },
        {
          id: 'del-near',
          orderId: 'o-near',
          deliveryZone: 'VI',
          createdAt: new Date(),
          order: {
            deliveryFee: 1000,
            business: { id: 'b-1', name: 'Near Biz', locationLat: 6.4300, locationLng: 3.4250 },
            address: { street: '2 Near St', city: 'Lagos', state: 'LA' },
            items: [{ quantity: 2 }],
          },
        },
      ]);

      const result = await DeliveryService.getClaimableDeliveries('u-1', {});
      expect(result.deliveries).toHaveLength(1);
      expect(result.deliveries[0].id).toBe('del-near');
      expect(result.deliveries[0].itemsCount).toBe(2);
    });
  });

  describe('claimDelivery (atomic race)', () => {
    it('throws 422 RIDER_OFFLINE when rider is OFFLINE', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        verificationStatus: 'APPROVED',
        status: 'OFFLINE',
      });

      await expect(DeliveryService.claimDelivery('u-1', 'del-1')).rejects.toMatchObject({
        statusCode: 422,
        code: 'RIDER_OFFLINE',
      });
    });

    it('returns 409 ORDER_ALREADY_CLAIMED when concurrent claim wins first', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        verificationStatus: 'APPROVED',
        status: 'ONLINE',
      });
      (prisma.delivery.findUnique as jest.Mock).mockResolvedValue({
        id: 'del-1',
        orderId: 'o-1',
        riderId: null,
        claimLockedAt: null,
        order: {
          status: 'READY_FOR_PICKUP',
          customerId: 'c-1',
          business: { id: 'b-1', name: 'Burger Co', userId: 'bu-1' },
        },
      });
      // Simulate lost race: conditional updateMany matches 0 rows
      (prisma.delivery.updateMany as jest.Mock).mockResolvedValue({ count: 0 });

      await expect(DeliveryService.claimDelivery('u-1', 'del-1')).rejects.toMatchObject({
        statusCode: 409,
        code: 'ORDER_ALREADY_CLAIMED',
      });
    });

    it('claims delivery atomically when updateMany matches 1 row', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        verificationStatus: 'APPROVED',
        status: 'ONLINE',
      });
      (prisma.delivery.findUnique as jest.Mock)
        .mockResolvedValueOnce({
          id: 'del-1',
          orderId: 'o-1',
          riderId: null,
          claimLockedAt: null,
          order: {
            status: 'READY_FOR_PICKUP',
            customerId: 'c-1',
            business: { id: 'b-1', name: 'Burger Co', userId: 'bu-1' },
          },
        })
        .mockResolvedValueOnce({
          id: 'del-1',
          orderId: 'o-1',
          riderId: 'r-1',
          pinHash: 'secret-hash',
          order: { id: 'o-1' },
        });
      (prisma.delivery.updateMany as jest.Mock).mockResolvedValue({ count: 1 });

      const claimed = await DeliveryService.claimDelivery('u-1', 'del-1');
      expect(claimed?.riderId).toBe('r-1');
      expect((claimed as any).pinHash).toBeUndefined();
      expect(prisma.notification.createMany).toHaveBeenCalled();
      expect(prisma.auditLog.create).toHaveBeenCalled();
    });
  });

  describe('pickupDelivery', () => {
    it('transitions order to OUT_FOR_DELIVERY and sets pickupTime', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        verificationStatus: 'APPROVED',
      });
      (prisma.delivery.findUnique as jest.Mock).mockResolvedValue({
        id: 'del-1',
        orderId: 'o-1',
        riderId: 'r-1',
        pickupTime: null,
        pinHash: 'hash',
        order: { status: 'READY_FOR_PICKUP', customerId: 'c-1' },
      });
      (prisma.delivery.update as jest.Mock).mockResolvedValue({
        id: 'del-1',
        pickupTime: new Date(),
        pinHash: 'hash',
      });

      const res = await DeliveryService.pickupDelivery('u-1', 'del-1');
      expect(res.orderStatus).toBe('OUT_FOR_DELIVERY');
      expect((res as any).pinHash).toBeUndefined();
      expect(prisma.order.update).toHaveBeenCalledWith({
        where: { id: 'o-1' },
        data: { status: 'OUT_FOR_DELIVERY' },
      });
    });
  });

  describe('completeDelivery', () => {
    it('increments failedAttempts and flags Incident when max PIN attempts reached', async () => {
      const pinHash = await bcrypt.hash('123456', 4);
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        verificationStatus: 'APPROVED',
      });
      (prisma.platformSetting.findUnique as jest.Mock).mockResolvedValue({
        key: 'max_pin_attempts',
        value: '3',
      });
      (prisma.delivery.findUnique as jest.Mock).mockResolvedValue({
        id: 'del-1',
        orderId: 'o-1',
        riderId: 'r-1',
        pickupTime: new Date(),
        dropoffTime: null,
        failedAttempts: 2, // 3rd failed attempt triggers hard-stop & incident
        flaggedForReview: false,
        pinHash,
        order: {
          status: 'OUT_FOR_DELIVERY',
          businessId: 'b-1',
          business: { id: 'b-1', userId: 'bu-1', name: 'Biz' },
        },
      });

      await expect(DeliveryService.completeDelivery('u-1', 'del-1', '999999')).rejects.toMatchObject({
        statusCode: 422,
        code: 'PIN_ATTEMPTS_EXCEEDED',
      });

      expect(prisma.delivery.update).toHaveBeenCalledWith({
        where: { id: 'del-1' },
        data: { failedAttempts: 3, flaggedForReview: true },
      });
      expect(prisma.incident.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            type: 'SUSPECTED_FRAUD',
            orderId: 'o-1',
            riderId: 'r-1',
          }),
        }),
      );
    });

    it('completes delivery, credits rider wallet ledger, and notifies parties on valid PIN', async () => {
      const pinHash = await bcrypt.hash('654321', 4);
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        verificationStatus: 'APPROVED',
      });
      (prisma.platformSetting.findUnique as jest.Mock).mockResolvedValue({
        key: 'max_pin_attempts',
        value: '5',
      });
      (prisma.delivery.findUnique as jest.Mock).mockResolvedValue({
        id: 'del-1',
        orderId: 'o-1',
        riderId: 'r-1',
        pickupTime: new Date(),
        dropoffTime: null,
        failedAttempts: 0,
        flaggedForReview: false,
        pinHash,
        order: {
          status: 'OUT_FOR_DELIVERY',
          customerId: 'c-1',
          businessId: 'b-1',
          deliveryFee: 1200,
          business: { id: 'b-1', userId: 'bu-1', name: 'Biz' },
        },
      });
      (prisma.delivery.update as jest.Mock).mockResolvedValue({
        id: 'del-1',
        dropoffTime: new Date(),
        pinHash,
      });
      (prisma.wallet.findFirst as jest.Mock).mockResolvedValue({
        id: 'w-1',
        currency: 'NGN',
      });

      const res = await DeliveryService.completeDelivery('u-1', 'del-1', '654321');
      expect(res.orderStatus).toBe('DELIVERED');
      expect(res.creditedAmount).toBe(1200);
      expect((res.delivery as any).pinHash).toBeUndefined();
      expect(prisma.ledgerEntry.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            walletId: 'w-1',
            direction: 'CREDIT',
            type: 'ORDER_DELIVERY_CREDIT',
            amount: 1200,
            idempotencyKey: 'DELIVERY-CREDIT-del-1',
          }),
        }),
      );
      expect(prisma.wallet.update).toHaveBeenCalledWith({
        where: { id: 'w-1' },
        data: { balance: { increment: 1200 } },
      });
      expect(prisma.notification.createMany).toHaveBeenCalled();
    });
  });

  describe('reportIssue', () => {
    it('logs an operational Incident linked to the delivery', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({ id: 'r-1' });
      (prisma.delivery.findUnique as jest.Mock).mockResolvedValue({
        id: 'del-1',
        orderId: 'o-1',
        riderId: 'r-1',
        order: { businessId: 'b-1' },
      });
      (prisma.incident.create as jest.Mock).mockResolvedValue({
        id: 'inc-1',
        type: 'ACCIDENT',
        status: 'OPEN',
      });

      const incident = await DeliveryService.reportIssue('u-1', 'del-1', {
        type: 'ACCIDENT',
        description: 'Flat tire near Lekki toll gate',
      });

      expect(incident.id).toBe('inc-1');
      expect(prisma.auditLog.create).toHaveBeenCalled();
    });
  });
});
