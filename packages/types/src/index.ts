export enum UserRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ADMIN = 'ADMIN',
  SELLER = 'SELLER',
  CUSTOMER = 'CUSTOMER',
  SUPPORT = 'SUPPORT',
  DELIVERY_PARTNER = 'DELIVERY_PARTNER',
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  PENDING_VERIFICATION = 'PENDING_VERIFICATION',
  SUSPENDED = 'SUSPENDED',
  DELETED = 'DELETED',
}

export enum ShopStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  SUSPENDED = 'SUSPENDED',
}

export enum BucketStatus {
  ACTIVE = 'ACTIVE',
  DISABLED = 'DISABLED',
  FULL = 'FULL',
  DRAINING = 'DRAINING',
}

export enum BucketHealth {
  HEALTHY = 'HEALTHY',
  DEGRADED = 'DEGRADED',
  UNREACHABLE = 'UNREACHABLE',
  UNKNOWN = 'UNKNOWN',
}

export enum StorageAllocationStatus {
  ASSIGNED = 'ASSIGNED',
  PENDING_BUCKET = 'PENDING_BUCKET',
  MIGRATING = 'MIGRATING',
}

export enum MediaVisibility {
  PUBLIC = 'PUBLIC',
  PRIVATE = 'PRIVATE',
}

export enum MediaCategory {
  PRODUCTS = 'products',
  IMAGES = 'images',
  VIDEOS = 'videos',
  DOCUMENTS = 'documents',
  LOGO = 'logo',
  BANNER = 'banner',
}

export enum UploadStatus {
  RESERVED = 'RESERVED',
  UPLOADING = 'UPLOADING',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
  QUARANTINED = 'QUARANTINED',
}

export enum OrderStatus {
  PENDING_PAYMENT = 'PENDING_PAYMENT',
  PLACED = 'PLACED',
  PARTIALLY_FULFILLED = 'PARTIALLY_FULFILLED',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  REFUNDED = 'REFUNDED',
}

export enum SellerOrderStatus {
  NEW = 'NEW',
  CONFIRMED = 'CONFIRMED',
  PROCESSING = 'PROCESSING',
  PACKED = 'PACKED',
  SHIPPED = 'SHIPPED',
  DELIVERED = 'DELIVERED',
  CANCELLED = 'CANCELLED',
  RETURN_REQUESTED = 'RETURN_REQUESTED',
  RETURNED = 'RETURNED',
  REFUNDED = 'REFUNDED',
}

export enum PaymentMethod {
  UPI = 'UPI',
  CARD = 'CARD',
  NETBANKING = 'NETBANKING',
  WALLET = 'WALLET',
}

export enum PaymentStatus {
  INITIATED = 'INITIATED',
  AUTHORIZED = 'AUTHORIZED',
  CAPTURED = 'CAPTURED',
  FAILED = 'FAILED',
  REFUNDED = 'REFUNDED',
  PARTIALLY_REFUNDED = 'PARTIALLY_REFUNDED',
}

export enum LocaleCode {
  EN = 'en',
  TA = 'ta',
}

export enum RealtimeEventType {
  PRODUCT_UPDATED = 'product.updated',
  PRODUCT_CREATED = 'product.created',
  PRODUCT_DELETED = 'product.deleted',
  INVENTORY_UPDATED = 'inventory.updated',
  ORDER_CREATED = 'order.created',
  ORDER_STATUS_UPDATED = 'order.status_updated',
  CART_SYNCED = 'cart.synced',
  SHOP_STATUS_UPDATED = 'shop.status_updated',
  NOTIFICATION_CREATED = 'notification.created',
  STORAGE_ALERT = 'storage.alert',
  SYSTEM_CONFIG_UPDATED = 'system.config_updated',
}

export interface RealtimeEventEnvelope<T = unknown> {
  version: '1.0';
  eventId: string;
  type: RealtimeEventType;
  timestamp: string;
  tenantShopId?: string;
  targetUserId?: string;
  payload: T;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    nextCursor?: string | null;
    apiVersion: string;
  };
}

export interface BucketSummary {
  id: string;
  displayName: string;
  bucketName: string;
  accountIdMasked: string;
  endpoint: string;
  capacityBytes: string;
  actualBytes: string;
  reservedBytes: string;
  availableBytes: string;
  usagePercent: number;
  priority: number;
  status: BucketStatus;
  health: BucketHealth;
  assignedShopCount: number;
  lastHealthCheckAt: string | null;
  lastSuccessfulUploadAt: string | null;
  createdAt: string;
}
