import { RidersService } from '../riders.service';
import { RidersFinanceService } from '../riders-finance.service';
import prisma from '../../../database/prisma';
import * as storage from '../../../utils/storage';

jest.mock('../../../database/prisma', () => ({
  __esModule: true,
  default: {
    $transaction: jest.fn(),
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    rider: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    delivery: {
      count: jest.fn(),
    },
    verificationRecord: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    wallet: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    ledgerEntry: {
      groupBy: jest.fn(),
      aggregate: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    withdrawal: {
      aggregate: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
    },
    notification: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    platformSetting: {
      findUnique: jest.fn(),
    },
    auditLog: {
      create: jest.fn(),
    },
  },
}));

jest.mock('../../../utils/storage', () => ({
  uploadPrivateFile: jest.fn(),
  createSignedFileUrl: jest.fn(),
}));

describe('Riders Module Services', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.$transaction as jest.Mock).mockImplementation((cb: any) => {
      if (typeof cb === 'function') return cb(prisma);
      return Promise.all(cb);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // RidersService: Profile, Status, Location & KYC
  // ───────────────────────────────────────────────────────────────────────────
  describe('RidersService', () => {
    it('becomeRider converts a CUSTOMER to a RIDER profile', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'u-1',
        role: 'CUSTOMER',
        rider: null,
      });
      (prisma.rider.create as jest.Mock).mockResolvedValue({ id: 'r-1', userId: 'u-1' });
      (prisma.user.update as jest.Mock).mockResolvedValue({});
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        userId: 'u-1',
        vehicleType: 'BIKE',
        user: { id: 'u-1', role: 'RIDER' },
      });
      (prisma.delivery.count as jest.Mock).mockResolvedValue(0);
      (prisma.verificationRecord.findMany as jest.Mock).mockResolvedValue([]);

      const profile = await RidersService.becomeRider('u-1', { vehicleType: 'BIKE' });
      expect(profile.id).toBe('r-1');
      expect(prisma.rider.create).toHaveBeenCalled();
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u-1' },
        data: { role: 'RIDER' },
      });
    });

    it('updateStatus blocks going ONLINE when verificationStatus is not APPROVED', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        userId: 'u-1',
        verificationStatus: 'PENDING',
        suspendedUntil: null,
      });

      await expect(RidersService.updateStatus('u-1', 'ONLINE')).rejects.toMatchObject({
        statusCode: 403,
        code: 'VERIFICATION_REQUIRED',
      });
    });

    it('updateStatus blocks going OFFLINE when active deliveries exist', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        userId: 'u-1',
        verificationStatus: 'APPROVED',
        status: 'ONLINE',
      });
      (prisma.delivery.count as jest.Mock).mockResolvedValue(1);

      await expect(RidersService.updateStatus('u-1', 'OFFLINE')).rejects.toMatchObject({
        statusCode: 422,
        code: 'ACTIVE_DELIVERY_EXISTS',
      });
    });

    it('updateStatus succeeds going ONLINE when APPROVED and not suspended', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        userId: 'u-1',
        verificationStatus: 'APPROVED',
        suspendedUntil: null,
      });
      (prisma.rider.update as jest.Mock).mockResolvedValue({ id: 'r-1', status: 'ONLINE' });

      const updated = await RidersService.updateStatus('u-1', 'ONLINE');
      expect(updated.status).toBe('ONLINE');
    });

    it('updateLocation updates coordinates and timestamp', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({ id: 'r-1' });
      (prisma.rider.update as jest.Mock).mockResolvedValue({
        id: 'r-1',
        lastLocationLat: 6.5244,
        lastLocationLng: 3.3792,
      });

      const loc = await RidersService.updateLocation('u-1', {
        lat: 6.5244,
        lng: 3.3792,
        deliveryZone: 'Lekki',
      });
      expect(loc.lastLocationLat).toBe(6.5244);
      expect(prisma.rider.update).toHaveBeenCalled();
    });

    it('uploadVerificationDocument stores file in private storage and resets REJECTED rider to PENDING', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        userId: 'u-1',
        verificationStatus: 'REJECTED',
      });
      (storage.uploadPrivateFile as jest.Mock).mockResolvedValue('riders/r-1/id_card-123.jpeg');
      (prisma.verificationRecord.create as jest.Mock).mockResolvedValue({
        id: 'doc-1',
        documentType: 'ID_CARD',
        status: 'PENDING',
      });

      const mockFile = {
        mimetype: 'image/jpeg',
        buffer: Buffer.from('img'),
      } as Express.Multer.File;

      const doc = await RidersService.uploadVerificationDocument('u-1', 'ID_CARD', mockFile);
      expect(doc.id).toBe('doc-1');
      expect(storage.uploadPrivateFile).toHaveBeenCalledWith(
        'verifications',
        expect.stringContaining('riders/r-1/id_card-'),
        mockFile.buffer,
        'image/jpeg',
      );
      expect(prisma.rider.update).toHaveBeenCalledWith({
        where: { id: 'r-1' },
        data: { verificationStatus: 'PENDING' },
      });
    });

    it('getSignedVerificationDocUrl generates a 5-minute signed URL', async () => {
      (prisma.verificationRecord.findFirst as jest.Mock).mockResolvedValue({
        id: 'doc-1',
        documentType: 'SELFIE',
        documentUrl: 'riders/r-1/selfie.png',
      });
      (storage.createSignedFileUrl as jest.Mock).mockResolvedValue('https://signed.url/doc');

      const res = await RidersService.getSignedVerificationDocUrl('u-1', 'doc-1');
      expect(res.signedUrl).toBe('https://signed.url/doc');
      expect(res.expiresInSeconds).toBe(300);
    });
  });

  // ───────────────────────────────────────────────────────────────────────────
  // RidersFinanceService: Wallet, Earnings, Withdrawals & Notifications
  // ───────────────────────────────────────────────────────────────────────────
  describe('RidersFinanceService', () => {
    it('getWalletSummary derives balance strictly from ledger entries', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({ id: 'r-1' });
      (prisma.wallet.findFirst as jest.Mock).mockResolvedValue({
        id: 'w-1',
        userId: 'u-1',
        currency: 'NGN',
        status: 'ACTIVE',
        heldBalance: 1000,
      });
      (prisma.ledgerEntry.groupBy as jest.Mock).mockResolvedValue([
        { direction: 'CREDIT', _sum: { amount: 15000 } },
        { direction: 'DEBIT', _sum: { amount: 2500 } },
      ]);
      (prisma.ledgerEntry.aggregate as jest.Mock)
        .mockResolvedValueOnce({ _sum: { amount: 15000 } })
        .mockResolvedValueOnce({ _sum: { amount: 3000 } });
      (prisma.withdrawal.aggregate as jest.Mock).mockResolvedValue({ _sum: { amount: 2500 } });
      (prisma.ledgerEntry.findMany as jest.Mock).mockResolvedValue([]);

      const res = await RidersFinanceService.getWalletSummary('u-1');
      expect(res.wallet.balance).toBe(12500);
      expect(res.wallet.availableBalance).toBe(11500); // 12500 - 1000 held
      expect(res.summary.todayEarned).toBe(3000);
    });

    it('requestWithdrawal blocks when wallet is FROZEN', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        bankName: 'GTBank',
        accountNumber: '0123456789',
        accountName: 'Rider One',
      });
      (prisma.platformSetting.findUnique as jest.Mock).mockResolvedValue({
        key: 'withdrawal_limits',
        value: '{"min": 500, "max": 500000}',
      });
      (prisma.wallet.findFirst as jest.Mock).mockResolvedValue({
        id: 'w-1',
        status: 'FROZEN',
        frozenReason: 'Suspicious activity',
      });

      await expect(
        RidersFinanceService.requestWithdrawal('u-1', { amount: 2000 }),
      ).rejects.toMatchObject({ statusCode: 403, code: 'WALLET_FROZEN' });
    });

    it('requestWithdrawal blocks when amount exceeds availableBalance', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        bankName: 'GTBank',
        accountNumber: '0123456789',
        accountName: 'Rider One',
      });
      (prisma.platformSetting.findUnique as jest.Mock).mockResolvedValue({
        key: 'withdrawal_limits',
        value: '{"min": 500, "max": 500000}',
      });
      (prisma.wallet.findFirst as jest.Mock).mockResolvedValue({
        id: 'w-1',
        status: 'ACTIVE',
        heldBalance: 1000,
      });
      (prisma.ledgerEntry.groupBy as jest.Mock).mockResolvedValue([
        { direction: 'CREDIT', _sum: { amount: 3000 } },
      ]);

      await expect(
        RidersFinanceService.requestWithdrawal('u-1', { amount: 2500 }), // available = 2000
      ).rejects.toMatchObject({ statusCode: 422, code: 'INSUFFICIENT_BALANCE' });
    });

    it('requestWithdrawal holds balance and creates PENDING withdrawal', async () => {
      (prisma.rider.findUnique as jest.Mock).mockResolvedValue({
        id: 'r-1',
        bankName: 'GTBank',
        accountNumber: '0123456789',
        accountName: 'Rider One',
      });
      (prisma.platformSetting.findUnique as jest.Mock).mockResolvedValue({
        key: 'withdrawal_limits',
        value: '{"min": 500, "max": 500000}',
      });
      (prisma.wallet.findFirst as jest.Mock).mockResolvedValue({
        id: 'w-1',
        status: 'ACTIVE',
        heldBalance: 0,
      });
      (prisma.ledgerEntry.groupBy as jest.Mock).mockResolvedValue([
        { direction: 'CREDIT', _sum: { amount: 10000 } },
      ]);
      (prisma.withdrawal.create as jest.Mock).mockResolvedValue({
        id: 'wdr-1',
        amount: 4000,
        status: 'PENDING',
      });

      const wdr = await RidersFinanceService.requestWithdrawal('u-1', { amount: 4000 });
      expect(wdr.status).toBe('PENDING');
      expect(prisma.wallet.update).toHaveBeenCalledWith({
        where: { id: 'w-1' },
        data: { heldBalance: { increment: 4000 } },
      });
      expect(prisma.notification.create).toHaveBeenCalled();
      expect(prisma.auditLog.create).toHaveBeenCalled();
    });
  });
});
