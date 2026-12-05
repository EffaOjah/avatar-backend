import { Response } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import { AppError } from '../../utils/AppError';
import { DeliveryService } from './delivery.service';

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

export class DeliveryController {
  static async getClaimable(req: AuthRequest, res: Response) {
    try {
      const { lat, lng, zone, page, limit } = req.query as Record<string, string | undefined>;
      const result = await DeliveryService.getClaimableDeliveries(req.user!.id, {
        lat: lat !== undefined ? parseFloat(lat) : undefined,
        lng: lng !== undefined ? parseFloat(lng) : undefined,
        zone,
        page: page ? parseInt(page, 10) : 1,
        limit: limit ? parseInt(limit, 10) : 20,
      });
      okPaginated(
        res,
        { deliveries: result.deliveries, radiusKm: result.radiusKm },
        result.pagination,
      );
    } catch (error) {
      fail(res, error);
    }
  }

  static async getMyDeliveries(req: AuthRequest, res: Response) {
    try {
      const { filter, page, limit } = req.query as Record<string, string | undefined>;
      const result = await DeliveryService.getMyDeliveries(req.user!.id, {
        filter: (filter as 'active' | 'completed' | 'all') || 'all',
        page: page ? parseInt(page, 10) : 1,
        limit: limit ? parseInt(limit, 10) : 20,
      });
      okPaginated(res, result.deliveries, result.pagination);
    } catch (error) {
      fail(res, error);
    }
  }

  static async getDeliveryById(req: AuthRequest, res: Response) {
    try {
      const delivery = await DeliveryService.getDeliveryById(
        req.user!.id,
        req.params.id as string,
      );
      ok(res, delivery);
    } catch (error) {
      fail(res, error);
    }
  }

  static async claimDelivery(req: AuthRequest, res: Response) {
    try {
      const claimed = await DeliveryService.claimDelivery(
        req.user!.id,
        req.params.id as string,
      );
      ok(res, claimed);
    } catch (error) {
      fail(res, error);
    }
  }

  static async pickupDelivery(req: AuthRequest, res: Response) {
    try {
      const result = await DeliveryService.pickupDelivery(
        req.user!.id,
        req.params.id as string,
      );
      ok(res, result);
    } catch (error) {
      fail(res, error);
    }
  }

  static async completeDelivery(req: AuthRequest, res: Response) {
    try {
      const result = await DeliveryService.completeDelivery(
        req.user!.id,
        req.params.id as string,
        req.body.pin,
      );
      ok(res, result);
    } catch (error) {
      fail(res, error);
    }
  }

  static async reportIssue(req: AuthRequest, res: Response) {
    try {
      const incident = await DeliveryService.reportIssue(
        req.user!.id,
        req.params.id as string,
        req.body,
      );
      ok(res, incident, 201);
    } catch (error) {
      fail(res, error);
    }
  }
}
