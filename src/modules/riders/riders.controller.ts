import { Response } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import { AppError } from '../../utils/AppError';
import { RidersService } from './riders.service';
import { RidersFinanceService } from './riders-finance.service';

const ok = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ success: true, data });

const okPaginated = (res: Response, data: unknown, pagination: unknown, status = 200) =>
  res.status(status).json({ success: true, data, pagination });

const fail = (res: Response, error: unknown) => {
  if (error instanceof AppError) {
    return res.status(error.statusCode).json({
      success: false,
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }
  const errObj = error as { status?: number; code?: string; message?: string };
  return res.status(errObj?.status ?? 500).json({
    success: false,
    error: {
      code: errObj?.code ?? 'INTERNAL_SERVER_ERROR',
      message: errObj?.message ?? 'An unexpected error occurred',
    },
  });
};

export class RidersController {
  static async becomeRider(req: AuthRequest, res: Response) {
    try {
      const profile = await RidersService.becomeRider(req.user!.id, req.body);
      ok(res, profile, 201);
    } catch (error) {
      fail(res, error);
    }
  }

  static async getMyProfile(req: AuthRequest, res: Response) {
    try {
      const profile = await RidersService.getMyProfile(req.user!.id);
      ok(res, profile);
    } catch (error) {
      fail(res, error);
    }
  }

  static async updateProfile(req: AuthRequest, res: Response) {
    try {
      const profile = await RidersService.updateProfile(req.user!.id, req.body);
      ok(res, profile);
    } catch (error) {
      fail(res, error);
    }
  }

  static async updateStatus(req: AuthRequest, res: Response) {
    try {
      const rider = await RidersService.updateStatus(req.user!.id, req.body.status);
      ok(res, rider);
    } catch (error) {
      fail(res, error);
    }
  }

  static async updateLocation(req: AuthRequest, res: Response) {
    try {
      const location = await RidersService.updateLocation(req.user!.id, req.body);
      ok(res, location);
    } catch (error) {
      fail(res, error);
    }
  }

  static async getVerificationStatus(req: AuthRequest, res: Response) {
    try {
      const result = await RidersService.getVerificationStatus(req.user!.id);
      ok(res, result);
    } catch (error) {
      fail(res, error);
    }
  }

  static async uploadVerificationDocument(req: AuthRequest, res: Response) {
    try {
      if (!req.file) {
        return fail(res, new AppError('No verification document file provided', 400, 'BAD_REQUEST'));
      }
      const record = await RidersService.uploadVerificationDocument(
        req.user!.id,
        req.body.documentType,
        req.file,
      );
      ok(res, record, 201);
    } catch (error) {
      fail(res, error);
    }
  }

  static async getSignedVerificationDocUrl(req: AuthRequest, res: Response) {
    try {
      const result = await RidersService.getSignedVerificationDocUrl(
        req.user!.id,
        req.params.id as string,
      );
      ok(res, result);
    } catch (error) {
      fail(res, error);
    }
  }

  // ── Wallet, Earnings & Withdrawals ─────────────────────────────────────────

  static async getWalletSummary(req: AuthRequest, res: Response) {
    try {
      const result = await RidersFinanceService.getWalletSummary(req.user!.id);
      ok(res, result);
    } catch (error) {
      fail(res, error);
    }
  }

  static async getEarningsHistory(req: AuthRequest, res: Response) {
    try {
      const page = req.query.page ? parseInt(req.query.page as string, 10) : 1;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
      const result = await RidersFinanceService.getEarningsHistory(req.user!.id, page, limit);
      okPaginated(res, result.entries, result.pagination);
    } catch (error) {
      fail(res, error);
    }
  }

  static async listWithdrawals(req: AuthRequest, res: Response) {
    try {
      const page = req.query.page ? parseInt(req.query.page as string, 10) : 1;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
      const result = await RidersFinanceService.listWithdrawals(req.user!.id, page, limit);
      okPaginated(res, result.withdrawals, result.pagination);
    } catch (error) {
      fail(res, error);
    }
  }

  static async requestWithdrawal(req: AuthRequest, res: Response) {
    try {
      const withdrawal = await RidersFinanceService.requestWithdrawal(req.user!.id, req.body);
      ok(res, withdrawal, 201);
    } catch (error) {
      fail(res, error);
    }
  }

  // ── Notifications ──────────────────────────────────────────────────────────

  static async listNotifications(req: AuthRequest, res: Response) {
    try {
      const unreadOnly = req.query.unreadOnly === 'true' ? true : undefined;
      const page = req.query.page ? parseInt(req.query.page as string, 10) : 1;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
      const result = await RidersFinanceService.listNotifications(
        req.user!.id,
        unreadOnly,
        page,
        limit,
      );
      okPaginated(
        res,
        { notifications: result.notifications, unreadCount: result.unreadCount },
        result.pagination,
      );
    } catch (error) {
      fail(res, error);
    }
  }

  static async markNotificationRead(req: AuthRequest, res: Response) {
    try {
      const updated = await RidersFinanceService.markNotificationRead(
        req.user!.id,
        req.params.id as string,
      );
      ok(res, updated);
    } catch (error) {
      fail(res, error);
    }
  }

  static async markAllNotificationsRead(req: AuthRequest, res: Response) {
    try {
      const result = await RidersFinanceService.markAllNotificationsRead(req.user!.id);
      ok(res, result);
    } catch (error) {
      fail(res, error);
    }
  }
}
