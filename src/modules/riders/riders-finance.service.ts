import prisma from '../../database/prisma';
import { AppError } from '../../utils/AppError';
import crypto from 'crypto';

interface WithdrawalLimits {
  min: number;
  max: number;
}

async function getWithdrawalLimits(): Promise<WithdrawalLimits> {
  const setting = await prisma.platformSetting.findUnique({
    where: { key: 'withdrawal_limits' },
  });

  if (setting?.value) {
    try {
      const parsed = JSON.parse(setting.value);
      return {
        min: typeof parsed.min === 'number' ? parsed.min : 500,
        max: typeof parsed.max === 'number' ? parsed.max : 500000,
      };
    } catch {
      // Fallback to defaults if malformed JSON
    }
  }

  return { min: 500, max: 500000 };
}

export class RidersFinanceService {
  /**
   * Ensure the rider has an NGN wallet row and return it.
   */
  private static async getOrCreateWallet(userId: string) {
    let wallet = await prisma.wallet.findFirst({
      where: { userId, currency: 'NGN' },
    });

    if (!wallet) {
      wallet = await prisma.wallet.create({
        data: { userId, currency: 'NGN', balance: 0, heldBalance: 0, status: 'ACTIVE' },
      });
    }

    return wallet;
  }

  /**
   * Compute derived wallet balance from immutable LedgerEntry rows (Web TRD §5.5).
   */
  private static async computeDerivedBalance(walletId: string): Promise<number> {
    const agg = await prisma.ledgerEntry.groupBy({
      by: ['direction'],
      where: { walletId },
      _sum: { amount: true },
    });

    let credits = 0;
    let debits = 0;
    for (const row of agg) {
      if (row.direction === 'CREDIT') credits = row._sum.amount ?? 0;
      if (row.direction === 'DEBIT') debits = row._sum.amount ?? 0;
    }

    return credits - debits;
  }

  /**
   * Get read-only wallet & earnings summary for the rider (Web TRD §5.5).
   */
  static async getWalletSummary(userId: string) {
    const rider = await prisma.rider.findUnique({ where: { userId } });
    if (!rider) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    const wallet = await this.getOrCreateWallet(userId);
    const derivedBalance = await this.computeDerivedBalance(wallet.id);
    const availableBalance = Math.max(0, derivedBalance - wallet.heldBalance);

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const [totalEarnedAgg, todayEarnedAgg, totalWithdrawnAgg, recentEntries] = await Promise.all([
      prisma.ledgerEntry.aggregate({
        where: { walletId: wallet.id, direction: 'CREDIT', type: 'ORDER_DELIVERY_CREDIT' },
        _sum: { amount: true },
      }),
      prisma.ledgerEntry.aggregate({
        where: {
          walletId: wallet.id,
          direction: 'CREDIT',
          type: 'ORDER_DELIVERY_CREDIT',
          createdAt: { gte: startOfDay },
        },
        _sum: { amount: true },
      }),
      prisma.withdrawal.aggregate({
        where: { walletId: wallet.id, status: { in: ['APPROVED', 'PROCESSED'] } },
        _sum: { amount: true },
      }),
      prisma.ledgerEntry.findMany({
        where: { walletId: wallet.id },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    return {
      wallet: {
        id: wallet.id,
        currency: wallet.currency,
        status: wallet.status,
        frozenReason: wallet.frozenReason,
        balance: derivedBalance,
        heldBalance: wallet.heldBalance,
        availableBalance,
      },
      summary: {
        totalEarned: totalEarnedAgg._sum.amount ?? 0,
        todayEarned: todayEarnedAgg._sum.amount ?? 0,
        totalWithdrawn: totalWithdrawnAgg._sum.amount ?? 0,
      },
      recentEntries,
    };
  }

  /**
   * Paginated read-only ledger earnings entries.
   */
  static async getEarningsHistory(userId: string, page = 1, limit = 20) {
    const wallet = await this.getOrCreateWallet(userId);
    const skip = (page - 1) * limit;

    const [entries, total] = await Promise.all([
      prisma.ledgerEntry.findMany({
        where: { walletId: wallet.id },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.ledgerEntry.count({ where: { walletId: wallet.id } }),
    ]);

    return {
      entries,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * List rider's withdrawal requests.
   */
  static async listWithdrawals(userId: string, page = 1, limit = 20) {
    const wallet = await this.getOrCreateWallet(userId);
    const skip = (page - 1) * limit;

    const [withdrawals, total] = await Promise.all([
      prisma.withdrawal.findMany({
        where: { walletId: wallet.id },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.withdrawal.count({ where: { walletId: wallet.id } }),
    ]);

    return {
      withdrawals,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Request a withdrawal from available wallet balance.
   * Validated server-side against wallet status, withdrawal_limits, and derived balance.
   */
  static async requestWithdrawal(
    userId: string,
    data: {
      amount: number;
      bankName?: string;
      accountNumber?: string;
      accountName?: string;
    },
  ) {
    const rider = await prisma.rider.findUnique({ where: { userId } });
    if (!rider) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    const bankName = data.bankName ?? rider.bankName;
    const accountNumber = data.accountNumber ?? rider.accountNumber;
    const accountName = data.accountName ?? rider.accountName;

    if (!bankName || !accountNumber || !accountName) {
      throw new AppError(
        'Bank details (bankName, accountNumber, accountName) are required to request a withdrawal',
        400,
        'BANK_DETAILS_REQUIRED',
      );
    }

    const limits = await getWithdrawalLimits();
    if (data.amount < limits.min || data.amount > limits.max) {
      throw new AppError(
        `Withdrawal amount must be between NGN ${limits.min} and NGN ${limits.max}`,
        422,
        'WITHDRAWAL_LIMIT_EXCEEDED',
      );
    }

    const wallet = await this.getOrCreateWallet(userId);
    if (wallet.status === 'FROZEN') {
      throw new AppError(
        `Wallet is frozen: ${wallet.frozenReason ?? 'Contact Finance support'}`,
        403,
        'WALLET_FROZEN',
      );
    }

    return prisma.$transaction(async (tx) => {
      const agg = await tx.ledgerEntry.groupBy({
        by: ['direction'],
        where: { walletId: wallet.id },
        _sum: { amount: true },
      });

      let credits = 0;
      let debits = 0;
      for (const row of agg) {
        if (row.direction === 'CREDIT') credits = row._sum.amount ?? 0;
        if (row.direction === 'DEBIT') debits = row._sum.amount ?? 0;
      }

      const derivedBalance = credits - debits;
      const availableBalance = Math.max(0, derivedBalance - wallet.heldBalance);

      if (data.amount > availableBalance) {
        throw new AppError(
          `Insufficient available balance (${availableBalance} NGN) for withdrawal of ${data.amount} NGN`,
          422,
          'INSUFFICIENT_BALANCE',
        );
      }

      // Hold funds immediately so concurrent withdrawal requests cannot double-spend
      await tx.wallet.update({
        where: { id: wallet.id },
        data: { heldBalance: { increment: data.amount } },
      });

      const reference = `WDR-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      const withdrawal = await tx.withdrawal.create({
        data: {
          walletId: wallet.id,
          amount: data.amount,
          status: 'PENDING',
          bankName,
          accountNumber,
          accountName,
          reference,
        },
      });

      await tx.notification.create({
        data: {
          userId,
          title: 'Withdrawal Request Submitted',
          message: `Your withdrawal request of NGN ${data.amount} (${reference}) has been submitted for review.`,
          type: 'IN_APP',
        },
      });

      await tx.auditLog.create({
        data: {
          action: 'rider.withdrawal_request',
          actorId: userId,
          actorRole: 'RIDER',
          entityType: 'Withdrawal',
          entityId: withdrawal.id,
          after: JSON.stringify({ amount: data.amount, reference, status: 'PENDING' }),
        },
      });

      return withdrawal;
    });
  }

  /**
   * List in-app notifications for the rider (Web TRD §5.7).
   */
  static async listNotifications(userId: string, unreadOnly?: boolean, page = 1, limit = 20) {
    const skip = (page - 1) * limit;
    const where: Record<string, unknown> = {
      userId,
      ...(unreadOnly ? { isRead: false } : {}),
    };

    const [notifications, total, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { userId, isRead: false } }),
    ]);

    return {
      notifications,
      unreadCount,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  static async markNotificationRead(userId: string, notificationId: string) {
    const notification = await prisma.notification.findFirst({
      where: { id: notificationId, userId },
    });
    if (!notification) {
      throw new AppError('Notification not found', 404, 'NOTIFICATION_NOT_FOUND');
    }

    return prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true },
    });
  }

  static async markAllNotificationsRead(userId: string) {
    const result = await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
    return { updatedCount: result.count };
  }
}
