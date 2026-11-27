import type { AddressProfileSet, LegitAddressArchetype } from './address-model';

const ROLE_SHIPPER_LED = [
  ['shipper', 70],
  ['consignee', 25],
  ['unknown', 5],
] as const;

/** Shared by ambiguous_legit and ambiguous_fraud: the same visible profile with opposite labels. */
export const AMBIGUOUS_PROFILE: AddressProfileSet = {
  base: {
    channel: [
      ['email', 35],
      ['chat', 25],
      ['phone', 25],
      ['web_portal', 15],
    ],
    status: [
      ['booked', 10],
      ['picked_up', 10],
      ['in_transit', 35],
      ['out_for_delivery', 25],
      ['delivery_attempted', 20],
    ],
    role: [
      ['consignee', 40],
      ['unknown', 40],
      ['shipper', 20],
    ],
    verified: 0.5,
    address: [
      ['residence', 35],
      ['parcel_locker', 20],
      ['business_dock', 15],
      ['freight_forwarder', 15],
      ['storage_unit', 10],
      ['hotel', 5],
    ],
    distance: [120, 1.0, 5, 1500],
    value: [2500, 1.0, 100, 40000],
  },
};

export const LEGIT_ADDRESS_PROFILES: Record<LegitAddressArchetype, AddressProfileSet> = {
  consignee_moved: {
    base: {
      segment: [
        ['enterprise', 20],
        ['sme', 45],
        ['consumer', 35],
      ],
      status: [
        ['booked', 20],
        ['picked_up', 15],
        ['in_transit', 40],
        ['out_for_delivery', 10],
        ['delivery_attempted', 15],
      ],
      role: [
        ['consignee', 55],
        ['shipper', 40],
        ['unknown', 5],
      ],
      verified: 0.88,
      address: [
        ['business_dock', 35],
        ['residence', 55],
        ['parcel_locker', 6],
        ['freight_forwarder', 2],
        ['storage_unit', 1],
        ['hotel', 1],
      ],
      distance: [40, 1.1, 2, 2500],
    },
    medium: {
      verified: 0.7,
      role: [
        ['consignee', 45],
        ['shipper', 35],
        ['unknown', 20],
      ],
      channel: [
        ['web_portal', 25],
        ['email', 35],
        ['phone', 20],
        ['chat', 15],
        ['driver_app', 5],
      ],
      distance: [90, 1.2, 2, 3000],
    },
    hard: {
      verified: 0.5,
      role: [
        ['consignee', 35],
        ['shipper', 25],
        ['unknown', 40],
      ],
      distance: [350, 1.0, 40, 3500],
      address: [
        ['business_dock', 25],
        ['residence', 45],
        ['parcel_locker', 8],
        ['freight_forwarder', 12],
        ['storage_unit', 5],
        ['hotel', 5],
      ],
    },
  },
  typo_correction: {
    base: {
      segment: [
        ['enterprise', 25],
        ['sme', 50],
        ['consumer', 25],
      ],
      status: [
        ['booked', 65],
        ['picked_up', 15],
        ['in_transit', 12],
        ['out_for_delivery', 4],
        ['delivery_attempted', 4],
      ],
      role: ROLE_SHIPPER_LED,
      verified: 0.92,
      address: [
        ['business_dock', 45],
        ['residence', 55],
      ],
      distance: [4, 0.8, 1, 40],
      prior: [
        [0, 90],
        [1, 9],
        [2, 1],
      ],
    },
    medium: {
      verified: 0.8,
      role: [
        ['shipper', 55],
        ['consignee', 33],
        ['unknown', 12],
      ],
    },
    hard: {
      verified: 0.6,
      distance: [20, 1.0, 2, 120],
      role: [
        ['shipper', 40],
        ['consignee', 30],
        ['unknown', 30],
      ],
      channel: [
        ['email', 40],
        ['chat', 30],
        ['phone', 20],
        ['web_portal', 10],
      ],
    },
  },
  business_relocation: {
    base: {
      segment: [
        ['enterprise', 45],
        ['sme', 55],
      ],
      channel: [
        ['web_portal', 35],
        ['email', 35],
        ['phone', 25],
        ['chat', 5],
      ],
      status: [
        ['booked', 20],
        ['picked_up', 20],
        ['in_transit', 40],
        ['out_for_delivery', 10],
        ['delivery_attempted', 10],
      ],
      role: [
        ['shipper', 45],
        ['consignee', 50],
        ['unknown', 5],
      ],
      verified: 0.88,
      address: [['business_dock', 100]],
      distance: [60, 1.0, 5, 800],
      value: [5000, 1.0, 300, 90000],
    },
    medium: {
      verified: 0.72,
      distance: [120, 1.0, 5, 1500],
      address: [
        ['business_dock', 85],
        ['freight_forwarder', 10],
        ['storage_unit', 5],
      ],
      role: [
        ['shipper', 40],
        ['consignee', 45],
        ['unknown', 15],
      ],
    },
    hard: {
      verified: 0.5,
      distance: [300, 1.0, 20, 2500],
      value: [9000, 1.0, 500, 90000],
      address: [
        ['business_dock', 60],
        ['freight_forwarder', 25],
        ['storage_unit', 15],
      ],
      role: [
        ['shipper', 30],
        ['consignee', 35],
        ['unknown', 35],
      ],
    },
  },
  absent_redirect_to_locker: {
    base: {
      segment: [
        ['sme', 10],
        ['consumer', 90],
      ],
      channel: [
        ['web_portal', 45],
        ['chat', 25],
        ['driver_app', 20],
        ['phone', 5],
        ['email', 5],
      ],
      status: [
        ['out_for_delivery', 35],
        ['delivery_attempted', 55],
        ['in_transit', 10],
      ],
      role: [
        ['consignee', 85],
        ['shipper', 5],
        ['unknown', 10],
      ],
      verified: 0.85,
      address: [['parcel_locker', 100]],
      distance: [5, 0.8, 1, 40],
      value: [200, 0.9, 40, 1500],
    },
    medium: {
      verified: 0.7,
      value: [400, 0.9, 40, 2500],
      role: [
        ['consignee', 70],
        ['shipper', 5],
        ['unknown', 25],
      ],
    },
    hard: {
      verified: 0.5,
      distance: [14, 1.0, 2, 80],
      role: [
        ['consignee', 50],
        ['shipper', 10],
        ['unknown', 40],
      ],
    },
  },
  gift_recipient_provided: {
    base: {
      segment: [
        ['consumer', 85],
        ['sme', 15],
      ],
      channel: [
        ['web_portal', 35],
        ['email', 25],
        ['chat', 25],
        ['phone', 15],
      ],
      status: [
        ['booked', 45],
        ['picked_up', 20],
        ['in_transit', 25],
        ['out_for_delivery', 5],
        ['delivery_attempted', 5],
      ],
      role: [
        ['shipper', 85],
        ['consignee', 10],
        ['unknown', 5],
      ],
      verified: 0.85,
      address: [
        ['residence', 92],
        ['hotel', 5],
        ['business_dock', 3],
      ],
      distance: [120, 1.2, 5, 2500],
      value: [250, 0.9, 40, 2500],
    },
    medium: {
      verified: 0.7,
      address: [
        ['residence', 80],
        ['parcel_locker', 10],
        ['hotel', 8],
        ['storage_unit', 2],
      ],
      role: [
        ['shipper', 75],
        ['consignee', 13],
        ['unknown', 12],
      ],
    },
    hard: {
      verified: 0.55,
      distance: [300, 1.0, 10, 3000],
      address: [
        ['residence', 65],
        ['hotel', 15],
        ['parcel_locker', 12],
        ['storage_unit', 8],
      ],
      role: [
        ['shipper', 60],
        ['consignee', 15],
        ['unknown', 25],
      ],
    },
  },
  urgent_forwarder_verified: {
    base: {
      segment: [
        ['enterprise', 40],
        ['sme', 60],
      ],
      channel: [
        ['email', 45],
        ['phone', 35],
        ['web_portal', 20],
      ],
      status: [
        ['booked', 25],
        ['picked_up', 25],
        ['in_transit', 40],
        ['out_for_delivery', 10],
      ],
      role: [
        ['shipper', 70],
        ['consignee', 20],
        ['unknown', 10],
      ],
      verified: 0.66,
      address: [
        ['freight_forwarder', 90],
        ['storage_unit', 10],
      ],
      distance: [500, 0.9, 30, 4000],
      value: [8000, 0.9, 800, 80000],
    },
    hard: {
      verified: 0.55,
      role: [
        ['shipper', 55],
        ['consignee', 20],
        ['unknown', 25],
      ],
      value: [11000, 0.9, 1000, 90000],
    },
  },
  ambiguous_legit: AMBIGUOUS_PROFILE,
};
