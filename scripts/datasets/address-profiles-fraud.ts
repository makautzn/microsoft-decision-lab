import type { AddressProfileSet, FraudAddressArchetype } from './address-model';
import { AMBIGUOUS_PROFILE } from './address-profiles-legit';

export const FRAUD_ADDRESS_PROFILES: Record<FraudAddressArchetype, AddressProfileSet> = {
  consignee_impersonation_diversion: {
    base: {
      segment: [
        ['enterprise', 20],
        ['sme', 40],
        ['consumer', 40],
      ],
      channel: [
        ['email', 40],
        ['chat', 30],
        ['phone', 25],
        ['web_portal', 5],
      ],
      status: [
        ['picked_up', 15],
        ['in_transit', 45],
        ['out_for_delivery', 25],
        ['delivery_attempted', 15],
      ],
      role: [
        ['unknown', 50],
        ['consignee', 45],
        ['shipper', 5],
      ],
      verified: 0.12,
      address: [
        ['residence', 30],
        ['freight_forwarder', 25],
        ['storage_unit', 15],
        ['hotel', 10],
        ['parcel_locker', 15],
        ['business_dock', 5],
      ],
      distance: [450, 1.0, 20, 4000],
      value: [5500, 1.0, 300, 80000],
      prior: [
        [0, 75],
        [1, 18],
        [2, 7],
      ],
    },
    medium: {
      verified: 0.3,
      role: [
        ['unknown', 35],
        ['consignee', 55],
        ['shipper', 10],
      ],
      address: [
        ['residence', 38],
        ['parcel_locker', 20],
        ['freight_forwarder', 15],
        ['storage_unit', 10],
        ['hotel', 5],
        ['business_dock', 12],
      ],
      distance: [250, 1.1, 10, 4000],
    },
  },
  takeover_redirect: {
    base: {
      segment: [
        ['enterprise', 20],
        ['sme', 55],
        ['consumer', 25],
      ],
      channel: [
        ['web_portal', 60],
        ['chat', 20],
        ['email', 15],
        ['phone', 5],
      ],
      status: [
        ['booked', 30],
        ['picked_up', 20],
        ['in_transit', 35],
        ['out_for_delivery', 10],
        ['delivery_attempted', 5],
      ],
      role: [
        ['shipper', 92],
        ['consignee', 5],
        ['unknown', 3],
      ],
      verified: 0.55,
      address: [
        ['residence', 30],
        ['freight_forwarder', 30],
        ['storage_unit', 15],
        ['hotel', 10],
        ['parcel_locker', 10],
        ['business_dock', 5],
      ],
      distance: [600, 0.9, 30, 4500],
      value: [6500, 1.0, 400, 90000],
      prior: [
        [0, 40],
        [1, 30],
        [2, 20],
        [3, 10],
      ],
    },
    medium: {
      verified: 0.65,
      distance: [350, 1.0, 20, 4500],
      address: [
        ['residence', 35],
        ['business_dock', 15],
        ['freight_forwarder', 20],
        ['parcel_locker', 15],
        ['storage_unit', 10],
        ['hotel', 5],
      ],
    },
    hard: {
      verified: 0.75,
      distance: [200, 1.0, 10, 3000],
      address: [
        ['business_dock', 25],
        ['residence', 35],
        ['parcel_locker', 20],
        ['freight_forwarder', 10],
        ['storage_unit', 10],
      ],
    },
  },
  forwarder_redirect: {
    base: {
      segment: [
        ['enterprise', 15],
        ['sme', 55],
        ['consumer', 30],
      ],
      channel: [
        ['email', 55],
        ['phone', 20],
        ['chat', 20],
        ['web_portal', 5],
      ],
      status: [
        ['booked', 15],
        ['picked_up', 20],
        ['in_transit', 45],
        ['out_for_delivery', 15],
        ['delivery_attempted', 5],
      ],
      role: [
        ['consignee', 40],
        ['unknown', 40],
        ['shipper', 20],
      ],
      verified: 0.2,
      address: [
        ['freight_forwarder', 70],
        ['storage_unit', 20],
        ['hotel', 10],
      ],
      distance: [700, 0.9, 40, 4500],
      value: [7000, 1.0, 500, 90000],
    },
    medium: {
      verified: 0.35,
      address: [
        ['freight_forwarder', 55],
        ['storage_unit', 15],
        ['business_dock', 15],
        ['residence', 15],
      ],
    },
  },
  stealth_small_change: {
    base: {
      segment: [
        ['enterprise', 10],
        ['sme', 40],
        ['consumer', 50],
      ],
      channel: [
        ['web_portal', 40],
        ['chat', 25],
        ['email', 20],
        ['phone', 15],
      ],
      status: [
        ['booked', 25],
        ['in_transit', 25],
        ['out_for_delivery', 25],
        ['delivery_attempted', 25],
      ],
      role: [
        ['consignee', 60],
        ['shipper', 20],
        ['unknown', 20],
      ],
      verified: 0.62,
      address: [
        ['residence', 45],
        ['parcel_locker', 25],
        ['business_dock', 20],
        ['storage_unit', 10],
      ],
      distance: [22, 1.0, 2, 200],
      value: [1800, 1.0, 100, 30000],
      prior: [
        [0, 60],
        [1, 30],
        [2, 10],
      ],
    },
  },
  ambiguous_fraud: AMBIGUOUS_PROFILE,
};
