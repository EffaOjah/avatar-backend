import prisma from '../../database/prisma';
import { AppError } from '../../utils/AppError';
import { uploadPrivateFile, createSignedFileUrl } from '../../utils/storage';

export class RidersService {
  /**
   * Retrieve the authenticated rider's full profile, including user fields,
   * verification summary, and active delivery count.
   */
  static async getMyProfile(userId: string) {
    const rider = await prisma.rider.findUnique({
      where: { userId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            phone: true,
            role: true,
            isActive: true,
            avatarUrl: true,
            createdAt: true,
          },
        },
      },
    });

    if (!rider) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    const [activeDeliveriesCount, completedDeliveriesCount, verificationRecords] = await Promise.all([
      prisma.delivery.count({
        where: {
          riderId: rider.id,
          dropoffTime: null,
          order: { status: { notIn: ['CANCELLED', 'DELIVERED'] } },
        },
      }),
      prisma.delivery.count({
        where: {
          riderId: rider.id,
          dropoffTime: { not: null },
        },
      }),
      prisma.verificationRecord.findMany({
        where: { userId },
        select: {
          id: true,
          documentType: true,
          status: true,
          reviewNotes: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return {
      ...rider,
      activeDeliveriesCount,
      completedDeliveriesCount,
      verificationRecords,
    };
  }

  /**
   * Convert an existing CUSTOMER account into a RIDER (mirroring UsersService.becomeBusiness).
   */
  static async becomeRider(
    userId: string,
    data: { vehicleType?: string; vehiclePlate?: string; deliveryZone?: string },
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { rider: true },
    });

    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    if (user.rider) {
      throw new AppError('User already has a rider profile', 409, 'RIDER_ALREADY_EXISTS');
    }

    await prisma.$transaction(async (tx) => {
      await tx.rider.create({
        data: {
          userId,
          vehicleType: data.vehicleType,
          vehiclePlate: data.vehiclePlate,
          deliveryZone: data.deliveryZone,
          status: 'OFFLINE',
          verificationStatus: 'PENDING',
        },
      });

      if (user.role === 'CUSTOMER') {
        await tx.user.update({
          where: { id: userId },
          data: { role: 'RIDER' },
        });
      }
    });

    return this.getMyProfile(userId);
  }

  /**
   * Update rider profile fields (vehicle details, zone, phone, payout bank info).
   */
  static async updateProfile(
    userId: string,
    data: {
      phone?: string;
      vehicleType?: string;
      vehiclePlate?: string;
      deliveryZone?: string;
      bankName?: string;
      bankCode?: string;
      accountNumber?: string;
      accountName?: string;
    },
  ) {
    const rider = await prisma.rider.findUnique({ where: { userId } });
    if (!rider) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    if (data.phone !== undefined) {
      const existingPhone = await prisma.user.findUnique({ where: { phone: data.phone } });
      if (existingPhone && existingPhone.id !== userId) {
        throw new AppError('Phone number is already in use', 409, 'PHONE_IN_USE');
      }
      await prisma.user.update({
        where: { id: userId },
        data: { phone: data.phone },
      });
    }

    const { phone: _phone, ...riderFields } = data;
    const hasBankChange =
      data.bankName !== undefined ||
      data.bankCode !== undefined ||
      data.accountNumber !== undefined ||
      data.accountName !== undefined;

    await prisma.rider.update({
      where: { userId },
      data: {
        ...riderFields,
        ...(hasBankChange ? { payoutVerified: false } : {}),
      },
    });

    return this.getMyProfile(userId);
  }

  /**
   * Toggle rider ONLINE / OFFLINE status.
   * Requires APPROVED verification status and no active suspension to go ONLINE.
   */
  static async updateStatus(userId: string, status: 'ONLINE' | 'OFFLINE') {
    const rider = await prisma.rider.findUnique({ where: { userId } });
    if (!rider) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    if (status === 'ONLINE') {
      if (rider.suspendedUntil && rider.suspendedUntil > new Date()) {
        throw new AppError(
          `Rider account is suspended until ${rider.suspendedUntil.toISOString()}`,
          403,
          'RIDER_SUSPENDED',
        );
      }

      if (rider.verificationStatus !== 'APPROVED') {
        throw new AppError(
          'Your KYC verification must be approved before going online',
          403,
          'VERIFICATION_REQUIRED',
        );
      }
    }

    if (status === 'OFFLINE') {
      const activeDeliveries = await prisma.delivery.count({
        where: {
          riderId: rider.id,
          dropoffTime: null,
          order: { status: { in: ['READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'] } },
        },
      });
      if (activeDeliveries > 0) {
        throw new AppError(
          'Complete or reassign active deliveries before going offline',
          422,
          'ACTIVE_DELIVERY_EXISTS',
        );
      }
    }

    const updated = await prisma.rider.update({
      where: { id: rider.id },
      data: { status },
    });

    return updated;
  }

  /**
   * Update rider coordinates (called on Rider Home load/refresh per Web TRD §5.4).
   */
  static async updateLocation(
    userId: string,
    coords: { lat: number; lng: number; deliveryZone?: string },
  ) {
    const rider = await prisma.rider.findUnique({ where: { userId } });
    if (!rider) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    return prisma.rider.update({
      where: { id: rider.id },
      data: {
        lastLocationLat: coords.lat,
        lastLocationLng: coords.lng,
        locationUpdatedAt: new Date(),
        ...(coords.deliveryZone ? { deliveryZone: coords.deliveryZone } : {}),
      },
      select: {
        id: true,
        status: true,
        lastLocationLat: true,
        lastLocationLng: true,
        locationUpdatedAt: true,
        deliveryZone: true,
      },
    });
  }

  /**
   * Get KYC verification status and document records (private paths omitted; use signed URL endpoint).
   */
  static async getVerificationStatus(userId: string) {
    const rider = await prisma.rider.findUnique({ where: { userId } });
    if (!rider) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    const documents = await prisma.verificationRecord.findMany({
      where: { userId },
      select: {
        id: true,
        documentType: true,
        status: true,
        reviewNotes: true,
        reviewedAt: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      verificationStatus: rider.verificationStatus,
      documents,
    };
  }

  /**
   * Upload a verification document to private storage (never public URL per Web TRD §5.6).
   */
  static async uploadVerificationDocument(
    userId: string,
    documentType: 'ID_CARD' | 'PASSPORT' | 'SELFIE' | 'VEHICLE_REG' | 'DRIVERS_LICENSE',
    file: Express.Multer.File,
  ) {
    const rider = await prisma.rider.findUnique({ where: { userId } });
    if (!rider) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    const ext = file.mimetype.split('/')[1] || 'bin';
    const storagePath = `riders/${rider.id}/${documentType.toLowerCase()}-${Date.now()}.${ext}`;
    await uploadPrivateFile('verifications', storagePath, file.buffer, file.mimetype);

    const record = await prisma.$transaction(async (tx) => {
      const created = await tx.verificationRecord.create({
        data: {
          userId,
          documentType,
          documentUrl: storagePath,
          status: 'PENDING',
        },
        select: {
          id: true,
          documentType: true,
          status: true,
          reviewNotes: true,
          createdAt: true,
        },
      });

      // If rider was previously rejected, re-submitting puts them back into PENDING review
      if (rider.verificationStatus === 'REJECTED') {
        await tx.rider.update({
          where: { id: rider.id },
          data: { verificationStatus: 'PENDING' },
        });
      }

      return created;
    });

    return record;
  }

  /**
   * Generate a short-lived signed URL for the rider to preview their own uploaded KYC document.
   */
  static async getSignedVerificationDocUrl(userId: string, documentId: string) {
    const record = await prisma.verificationRecord.findFirst({
      where: { id: documentId, userId },
    });

    if (!record) {
      throw new AppError('Verification document not found', 404, 'DOCUMENT_NOT_FOUND');
    }

    const signedUrl = await createSignedFileUrl('verifications', record.documentUrl, 300);
    return {
      id: record.id,
      documentType: record.documentType,
      signedUrl,
      expiresInSeconds: 300,
    };
  }
}
