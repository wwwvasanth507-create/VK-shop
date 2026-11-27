export interface PricedLineInput {
  unitPricePaise: number;
  discountPaise?: number;
  quantity: number;
  taxRateBps?: number; // basis points, e.g., 1800 = 18%
}

export interface CouponInput {
  type: 'PERCENT' | 'FLAT';
  value: number; // percent (1..100) or flat paise
  maxDiscountPaise?: number | null;
  minOrderPaise?: number | null;
}

export interface OrderPricingSummary {
  subtotalPaise: number;
  itemDiscountPaise: number;
  couponDiscountPaise: number;
  taxPaise: number;
  shippingPaise: number;
  totalPaise: number;
}

/**
 * Authoritative integer-paise calculation for multi-vendor carts & orders.
 * Never floats; all rounding is deterministic integer Math.round.
 */
export function calculateOrderPricing(
  lines: PricedLineInput[],
  shippingPaise: number,
  coupon?: CouponInput | null,
): OrderPricingSummary {
  if (lines.length === 0) {
    return {
      subtotalPaise: 0,
      itemDiscountPaise: 0,
      couponDiscountPaise: 0,
      taxPaise: 0,
      shippingPaise: 0,
      totalPaise: 0,
    };
  }

  let subtotalPaise = 0;
  let itemDiscountPaise = 0;
  let taxPaise = 0;

  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new Error('Line quantity must be a positive integer');
    }
    if (!Number.isInteger(line.unitPricePaise) || line.unitPricePaise < 0) {
      throw new Error('Unit price must be a non-negative integer in paise');
    }
    const lineGross = line.unitPricePaise * line.quantity;
    const perItemDiscount = Math.min(line.unitPricePaise, Math.max(0, line.discountPaise ?? 0));
    const lineDiscount = perItemDiscount * line.quantity;
    const taxableBase = lineGross - lineDiscount;
    const taxRateBps = Math.max(0, line.taxRateBps ?? 1800);
    const lineTax = Math.round((taxableBase * taxRateBps) / 10000);

    subtotalPaise += lineGross;
    itemDiscountPaise += lineDiscount;
    taxPaise += lineTax;
  }

  const netBeforeCoupon = subtotalPaise - itemDiscountPaise;
  let couponDiscountPaise = 0;

  if (coupon) {
    if (!coupon.minOrderPaise || netBeforeCoupon >= coupon.minOrderPaise) {
      if (coupon.type === 'PERCENT') {
        const raw = Math.round((netBeforeCoupon * Math.min(100, Math.max(0, coupon.value))) / 100);
        couponDiscountPaise = coupon.maxDiscountPaise
          ? Math.min(raw, coupon.maxDiscountPaise)
          : raw;
      } else {
        couponDiscountPaise = Math.min(netBeforeCoupon, Math.max(0, coupon.value));
      }
    }
  }

  const safeShipping = Math.max(0, Math.trunc(shippingPaise));
  const totalPaise = Math.max(0, netBeforeCoupon - couponDiscountPaise + taxPaise + safeShipping);

  return {
    subtotalPaise,
    itemDiscountPaise,
    couponDiscountPaise,
    taxPaise,
    shippingPaise: safeShipping,
    totalPaise,
  };
}

export function formatInrFromPaise(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}
