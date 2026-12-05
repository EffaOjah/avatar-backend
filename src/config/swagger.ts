import swaggerJSDoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';
import { Application } from 'express';

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'AVATAR API Documentation',
      version: '1.0.0',
      description: 'API documentation for the AVATAR backend',
    },
    servers: [
      {
        url: 'http://localhost:3000',
        description: 'Development Server',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
        cookieAuth: {
          type: 'apiKey',
          in: 'cookie',
          name: 'accessToken',
        },
      },
    },
    security: [
      {
        bearerAuth: [],
      },
    ],
    tags: [
      { name: 'Auth', description: 'Authentication operations' },
      { name: 'Users', description: 'User management operations' },
      { name: 'Categories', description: 'Product category operations' },
      { name: 'Products', description: 'Product catalog operations' },
      { name: 'Riders', description: 'Rider profile, location, KYC verification, wallet, withdrawals, and notifications' },
      { name: 'Deliveries', description: 'Rider claimable deliveries, atomic claiming, pickup, and PIN-verified delivery completion' },
    ],
    paths: {
      '/api/auth/register': {
        post: {
          summary: 'Register a new user',
          tags: ['Auth'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password', 'role'],
                  properties: {
                    email: { type: 'string' },
                    phone: { type: 'string' },
                    password: { type: 'string' },
                    role: { type: 'string', enum: ['CUSTOMER', 'BUSINESS', 'RIDER', 'ADMIN'] },
                    profileData: {
                      type: 'object',
                      properties: { name: { type: 'string' } },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'User registered successfully' },
            '400': { description: 'Bad request' },
          },
        },
      },
      '/api/auth/login': {
        post: {
          summary: 'Login user',
          tags: ['Auth'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password'],
                  properties: {
                    email: { type: 'string' },
                    password: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Login successful',
              headers: {
                'Set-Cookie': {
                  description: 'accessToken and refreshToken cookies',
                  schema: { type: 'string' },
                },
              },
            },
            '401': { description: 'Invalid credentials' },
          },
        },
      },
      '/api/auth/logout': {
        post: {
          summary: 'Logout user',
          tags: ['Auth'],
          responses: {
            '200': { description: 'Logged out successfully' },
          },
        },
      },
      '/api/auth/otp/request': {
        post: {
          summary: 'Request an OTP via Email',
          tags: ['Auth'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email'],
                  properties: { email: { type: 'string' } },
                },
              },
            },
          },
          responses: {
            '200': { description: 'OTP sent successfully' },
            '400': { description: 'Bad request' },
          },
        },
      },
      '/api/auth/otp/verify': {
        post: {
          summary: 'Verify OTP code',
          tags: ['Auth'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'code'],
                  properties: {
                    email: { type: 'string' },
                    code: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'OTP verified successfully' },
            '400': { description: 'Bad request' },
          },
        },
      },
      '/api/auth/forgot-password': {
        post: {
          summary: 'Request a password reset link',
          tags: ['Auth'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email'],
                  properties: { email: { type: 'string', format: 'email' } },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Reset link sent (always returns success to prevent user enumeration)' },
            '400': { description: 'Bad request' },
          },
        },
      },
      '/api/auth/reset-password': {
        post: {
          summary: 'Reset password using token from email',
          tags: ['Auth'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['token', 'newPassword'],
                  properties: {
                    token: { type: 'string', description: 'Token received in the reset email link' },
                    newPassword: { type: 'string', minLength: 6 },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Password reset successfully' },
            '400': { description: 'Invalid or expired token' },
          },
        },
      },
      '/api/users/me': {
        get: {
          summary: 'Get current user profile',
          tags: ['Users'],
          security: [{ cookieAuth: [] }, { bearerAuth: [] }],
          responses: {
            '200': { description: 'Current user profile' },
            '401': { description: 'Unauthorized' },
            '404': { description: 'User not found' },
          },
        },
        put: {
          summary: 'Update current user profile',
          tags: ['Users'],
          security: [{ cookieAuth: [] }, { bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    phone: { type: 'string' },
                    business: {
                      type: 'object',
                      properties: {
                        name: { type: 'string' },
                        description: { type: 'string' },
                        logoUrl: { type: 'string' },
                        coverImageUrl: { type: 'string' },
                        address: { type: 'string' },
                        locationLat: { type: 'number' },
                        locationLng: { type: 'number' },
                      },
                    },
                    rider: { type: 'object' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Profile updated successfully' },
            '400': { description: 'Bad request' },
            '401': { description: 'Unauthorized' },
          },
        },
      },
      '/api/users/become-business': {
        post: {
          summary: 'Upgrade account to a business account',
          tags: ['Users'],
          security: [{ cookieAuth: [] }, { bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name'],
                  properties: {
                    name: { type: 'string', description: 'Name of the business' },
                    description: { type: 'string' },
                    address: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Successfully converted to a business account' },
            '400': { description: 'Bad request or user already has a business' },
            '401': { description: 'Unauthorized' },
          },
        },
      },
      '/api/users/me/avatar': {
        post: {
          summary: 'Upload user avatar',
          tags: ['Users'],
          security: [{ cookieAuth: [] }, { bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: { type: 'object', properties: { avatar: { type: 'string', format: 'binary' } } },
              },
            },
          },
          responses: { '200': { description: 'Avatar uploaded successfully' }, '400': { description: 'Bad request' }, '401': { description: 'Unauthorized' } },
        },
      },
      '/api/users/business/logo': {
        post: {
          summary: 'Upload business logo',
          tags: ['Users'],
          security: [{ cookieAuth: [] }, { bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: { type: 'object', properties: { logo: { type: 'string', format: 'binary' } } },
              },
            },
          },
          responses: { '200': { description: 'Logo uploaded successfully' }, '400': { description: 'Bad request' }, '401': { description: 'Unauthorized' } },
        },
      },
      '/api/users/business/cover': {
        post: {
          summary: 'Upload business cover image',
          tags: ['Users'],
          security: [{ cookieAuth: [] }, { bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: { type: 'object', properties: { cover: { type: 'string', format: 'binary' } } },
              },
            },
          },
          responses: { '200': { description: 'Cover uploaded successfully' }, '400': { description: 'Bad request' }, '401': { description: 'Unauthorized' } },
        },
      },
      '/api/categories': {
        get: {
          summary: 'List all active categories',
          tags: ['Categories'],
          responses: {
            '200': { description: 'List of categories' },
          },
        },
        post: {
          summary: 'Create a new category (Admin only)',
          tags: ['Categories'],
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name'],
                  properties: {
                    name: { type: 'string' },
                    description: { type: 'string' },
                    imageUrl: { type: 'string', format: 'uri' },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Category created successfully' },
            '401': { description: 'Unauthorized' },
            '403': { description: 'Forbidden – Admin only' },
          },
        },
      },
      '/api/categories/{id}/image': {
        post: {
          summary: 'Upload category image (Admin only)',
          tags: ['Categories'],
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' }, description: 'Category ID' }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: { type: 'object', properties: { image: { type: 'string', format: 'binary' } } },
              },
            },
          },
          responses: { '200': { description: 'Category image uploaded' }, '400': { description: 'Bad request' }, '401': { description: 'Unauthorized' }, '403': { description: 'Forbidden' } },
        },
      },
      '/api/products': {
        get: {
          summary: 'List all products (with optional filters)',
          tags: ['Products'],
          parameters: [
            { in: 'query', name: 'businessId', schema: { type: 'string' }, description: 'Filter by business ID' },
            { in: 'query', name: 'categoryId', schema: { type: 'string' }, description: 'Filter by category ID' },
          ],
          responses: {
            '200': { description: 'List of products' },
          },
        },
        post: {
          summary: 'Create a new product (Business only)',
          tags: ['Products'],
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['categoryId', 'name', 'price'],
                  properties: {
                    categoryId: { type: 'string', format: 'uuid' },
                    name: { type: 'string' },
                    description: { type: 'string' },
                    price: { type: 'number' },
                    inventory: { type: 'integer', default: 0 },
                    variants: { type: 'array', items: { type: 'object' } },
                    isAvailable: { type: 'boolean' },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Product created successfully' },
            '400': { description: 'Bad request' },
            '401': { description: 'Unauthorized' },
            '403': { description: 'Forbidden – Business only' },
          },
        },
      },
      '/api/products/{id}': {
        get: {
          summary: 'Get a single product by ID',
          tags: ['Products'],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Product details' },
            '404': { description: 'Product not found' },
          },
        },
        put: {
          summary: 'Update a product (Business only, must be owner)',
          tags: ['Products'],
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    categoryId: { type: 'string', format: 'uuid' },
                    name: { type: 'string' },
                    description: { type: 'string' },
                    price: { type: 'number' },
                    inventory: { type: 'integer' },
                    variants: { type: 'array', items: { type: 'object' } },
                    isAvailable: { type: 'boolean' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Product updated successfully' },
            '400': { description: 'Bad request or ownership error' },
            '401': { description: 'Unauthorized' },
          },
        },
        delete: {
          summary: 'Delete a product (soft delete, Business only)',
          tags: ['Products'],
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Product deleted successfully' },
            '400': { description: 'Bad request or ownership error' },
            '401': { description: 'Unauthorized' },
          },
        },
      },
      '/api/products/{id}/images': {
        post: {
          summary: 'Upload product images (Business only, must be owner)',
          tags: ['Products'],
          security: [{ bearerAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  properties: {
                    images: { type: 'array', items: { type: 'string', format: 'binary' }, description: 'Up to 5 images' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Images uploaded successfully' }, '400': { description: 'Bad request' }, '401': { description: 'Unauthorized' } },
        },
      },
      '/api/v1/riders/become-rider': {
        post: {
          summary: 'Upgrade an existing Customer account to a Rider profile',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    vehicleType: { type: 'string', enum: ['BIKE', 'BICYCLE', 'CAR', 'VAN'] },
                    vehiclePlate: { type: 'string' },
                    deliveryZone: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Rider profile created' }, '409': { description: 'Already a rider' } },
        },
      },
      '/api/v1/riders/me': {
        get: {
          summary: 'Get authenticated rider profile & onboarding state',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Rider profile' }, '403': { description: 'Forbidden' } },
        },
        patch: {
          summary: 'Update rider profile, vehicle, zone, and payout bank details',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    phone: { type: 'string' },
                    vehicleType: { type: 'string', enum: ['BIKE', 'BICYCLE', 'CAR', 'VAN'] },
                    vehiclePlate: { type: 'string' },
                    deliveryZone: { type: 'string' },
                    bankName: { type: 'string' },
                    bankCode: { type: 'string' },
                    accountNumber: { type: 'string' },
                    accountName: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Rider profile updated' } },
        },
      },
      '/api/v1/riders/me/status': {
        patch: {
          summary: 'Toggle rider ONLINE / OFFLINE status',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['status'],
                  properties: { status: { type: 'string', enum: ['ONLINE', 'OFFLINE'] } },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Status updated' },
            '403': { description: 'Verification required or suspended' },
            '422': { description: 'Active delivery exists' },
          },
        },
      },
      '/api/v1/riders/me/location': {
        patch: {
          summary: 'Update rider current coordinates (shared on Rider Home load/refresh)',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['lat', 'lng'],
                  properties: {
                    lat: { type: 'number', example: 6.5244 },
                    lng: { type: 'number', example: 3.3792 },
                    deliveryZone: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Location updated' } },
        },
      },
      '/api/v1/riders/me/verification': {
        get: {
          summary: 'Get rider KYC verification status and document records',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Verification status and records' } },
        },
      },
      '/api/v1/riders/me/verification/documents': {
        post: {
          summary: 'Upload private KYC verification document',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: ['documentType', 'document'],
                  properties: {
                    documentType: { type: 'string', enum: ['ID_CARD', 'PASSPORT', 'SELFIE', 'VEHICLE_REG', 'DRIVERS_LICENSE'] },
                    document: { type: 'string', format: 'binary' },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Document uploaded to private storage' } },
        },
      },
      '/api/v1/riders/me/verification/documents/{id}/url': {
        get: {
          summary: 'Get short-lived signed URL for viewing uploaded KYC document',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Signed URL generated' }, '404': { description: 'Document not found' } },
        },
      },
      '/api/v1/riders/me/wallet': {
        get: {
          summary: 'Get read-only wallet & earnings summary derived from ledger',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Wallet summary and recent entries' } },
        },
      },
      '/api/v1/riders/me/earnings': {
        get: {
          summary: 'Get paginated rider ledger earnings history',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          parameters: [
            { in: 'query', name: 'page', schema: { type: 'integer', default: 1 } },
            { in: 'query', name: 'limit', schema: { type: 'integer', default: 20 } },
          ],
          responses: { '200': { description: 'Paginated ledger entries' } },
        },
      },
      '/api/v1/riders/me/withdrawals': {
        get: {
          summary: 'List rider withdrawal requests',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          parameters: [
            { in: 'query', name: 'page', schema: { type: 'integer', default: 1 } },
            { in: 'query', name: 'limit', schema: { type: 'integer', default: 20 } },
          ],
          responses: { '200': { description: 'Paginated withdrawals' } },
        },
        post: {
          summary: 'Submit a withdrawal request',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['amount'],
                  properties: {
                    amount: { type: 'number', example: 5000 },
                    bankName: { type: 'string' },
                    accountNumber: { type: 'string' },
                    accountName: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Withdrawal request created and funds held' },
            '403': { description: 'Wallet frozen' },
            '422': { description: 'Insufficient balance or limit exceeded' },
          },
        },
      },
      '/api/v1/riders/me/notifications': {
        get: {
          summary: 'List rider in-app notifications',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          parameters: [
            { in: 'query', name: 'unreadOnly', schema: { type: 'boolean' } },
            { in: 'query', name: 'page', schema: { type: 'integer', default: 1 } },
            { in: 'query', name: 'limit', schema: { type: 'integer', default: 20 } },
          ],
          responses: { '200': { description: 'Notifications list' } },
        },
      },
      '/api/v1/riders/me/notifications/{id}/read': {
        patch: {
          summary: 'Mark single notification as read',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Marked as read' } },
        },
      },
      '/api/v1/riders/me/notifications/read-all': {
        post: {
          summary: 'Mark all rider notifications as read',
          tags: ['Riders'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'All notifications marked as read' } },
        },
      },
      '/api/v1/deliveries/claimable': {
        get: {
          summary: 'List nearby claimable deliveries within configured claim_radius_km',
          tags: ['Deliveries'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          parameters: [
            { in: 'query', name: 'lat', schema: { type: 'number' } },
            { in: 'query', name: 'lng', schema: { type: 'number' } },
            { in: 'query', name: 'zone', schema: { type: 'string' } },
            { in: 'query', name: 'page', schema: { type: 'integer', default: 1 } },
            { in: 'query', name: 'limit', schema: { type: 'integer', default: 20 } },
          ],
          responses: {
            '200': { description: 'Nearby claimable deliveries' },
            '403': { description: 'Verification required' },
            '422': { description: 'Rider location required' },
          },
        },
      },
      '/api/v1/deliveries/my': {
        get: {
          summary: 'List deliveries assigned to the authenticated rider',
          tags: ['Deliveries'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          parameters: [
            { in: 'query', name: 'filter', schema: { type: 'string', enum: ['active', 'completed', 'all'], default: 'all' } },
            { in: 'query', name: 'page', schema: { type: 'integer', default: 1 } },
            { in: 'query', name: 'limit', schema: { type: 'integer', default: 20 } },
          ],
          responses: { '200': { description: 'Assigned deliveries' } },
        },
      },
      '/api/v1/deliveries/{id}': {
        get: {
          summary: 'Get delivery details (never exposes raw PIN)',
          tags: ['Deliveries'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Delivery details' }, '403': { description: 'Forbidden' }, '404': { description: 'Not found' } },
        },
      },
      '/api/v1/deliveries/{id}/claim': {
        post: {
          summary: 'Atomically claim an available delivery',
          tags: ['Deliveries'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Delivery claimed successfully' },
            '409': { description: 'ORDER_ALREADY_CLAIMED - Another rider won the race' },
            '422': { description: 'Rider offline or order not claimable' },
          },
        },
      },
      '/api/v1/deliveries/{id}/pickup': {
        post: {
          summary: 'Confirm package pickup from business (moves order to OUT_FOR_DELIVERY)',
          tags: ['Deliveries'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Pickup confirmed' }, '409': { description: 'Already picked up' } },
        },
      },
      '/api/v1/deliveries/{id}/complete': {
        post: {
          summary: 'Complete delivery using customer PIN (credits rider wallet)',
          tags: ['Deliveries'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['pin'],
                  properties: { pin: { type: 'string', example: '482910' } },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Delivery completed and earnings credited' },
            '422': { description: 'INVALID_DELIVERY_PIN or PIN_ATTEMPTS_EXCEEDED' },
          },
        },
      },
      '/api/v1/deliveries/{id}/report-issue': {
        post: {
          summary: 'Report an operational incident mid-delivery',
          tags: ['Deliveries'],
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['type', 'description'],
                  properties: {
                    type: { type: 'string', enum: ['LATE_DELIVERY', 'FAILED_DELIVERY', 'RIDER_NO_SHOW', 'ACCIDENT', 'ITEM_MISSING', 'SUSPECTED_FRAUD'] },
                    description: { type: 'string', minLength: 10 },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Incident logged for Operations Admin' } },
        },
      },
    },
  },
  apis: ['./src/routes/*.ts', './src/modules/**/*.routes.ts', './src/app.ts'], // Path to the API docs
};

const swaggerSpec = swaggerJSDoc(options);

export const setupSwagger = (app: Application) => {
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
};
