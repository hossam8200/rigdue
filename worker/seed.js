// Demo dataset. Dates are stored as day offsets from "today" and materialised at read time,
// so the data stays correct no matter when or where it was seeded.
// This is sample data shaped like FMCSA public records, not live FMCSA data.

// Evaluated per call, never at module load: module init can run with a frozen clock.
function basics(values) {
  return Object.entries(values).map(([basic_key, v]) => ({
    basic_key,
    percentile: v[0],
    violations: v[1],
    inspections: v[2],
  }));
}

export function seedData() {
  const year = new Date().getUTCFullYear();
  return [
  {
    carrier: {
      dot: '3125847',
      legal_name: 'Hawthorne Freight LLC',
      dba_name: 'Hawthorne Freight',
      state: 'OH',
      authority_status: 'active',
      authority_types: 'MC',
      authority_granted: -1180,
      power_units: 4,
      mcs150_date: -610,
      ucr_year: year,
      insurance_expiry: 18,
      insurance_carrier: 'Great West Casualty',
      boc3_on_file: 1,
      safety_rating: 'None',
      irp_year: year,
      random_pool_pct: 50,
    },
    drivers: [
      { name: 'M. Alvarez', cdl_expiry: 420, med_card_expiry: -6, mvr_date: -95, clearinghouse_query_date: -300 },
      { name: 'D. Whitfield', cdl_expiry: 210, med_card_expiry: 150, mvr_date: -430, clearinghouse_query_date: -40 },
      { name: 'R. Okafor', cdl_expiry: 95, med_card_expiry: 47, mvr_date: -160, clearinghouse_query_date: -210 },
    ],
    basics: basics({
      unsafe_driving: [44, 3, 22],
      hos_compliance: [71, 9, 22],
      driver_fitness: [52, 2, 22],
      controlled_substances: [null, 0, 22],
      vehicle_maintenance: [63, 6, 22],
      hm_compliance: [null, 0, 22],
      crash_indicator: [38, 1, 22],
    }),
  },
  {
    carrier: {
      dot: '2451890',
      legal_name: 'Delta Line Transport Inc',
      dba_name: 'Delta Line',
      state: 'TX',
      authority_status: 'inactive',
      authority_types: 'MC',
      authority_granted: -2600,
      power_units: 12,
      mcs150_date: -790,
      ucr_year: year - 1,
      insurance_expiry: -41,
      insurance_carrier: 'Sentinel Insurance',
      boc3_on_file: 1,
      safety_rating: 'Conditional',
      irp_year: year - 1,
      random_pool_pct: 35,
    },
    drivers: [
      { name: 'J. Pruitt', cdl_expiry: 310, med_card_expiry: -120, mvr_date: -400, clearinghouse_query_date: -500 },
      { name: 'L. Nguyen', cdl_expiry: -14, med_card_expiry: 60, mvr_date: -30, clearinghouse_query_date: -120 },
      { name: 'T. Brennan', cdl_expiry: 240, med_card_expiry: 190, mvr_date: -380, clearinghouse_query_date: -20 },
      { name: 'S. Osei', cdl_expiry: 600, med_card_expiry: 90, mvr_date: -200, clearinghouse_query_date: 0 },
    ],
    basics: basics({
      unsafe_driving: [88, 17, 61],
      hos_compliance: [92, 24, 61],
      driver_fitness: [79, 8, 61],
      controlled_substances: [null, 0, 61],
      vehicle_maintenance: [81, 11, 61],
      hm_compliance: [null, 0, 61],
      crash_indicator: [74, 4, 61],
    }),
  },
  {
    carrier: {
      dot: '3890221',
      legal_name: 'Cedar Creek Carriers LLC',
      dba_name: 'Cedar Creek',
      state: 'TN',
      authority_status: 'active',
      authority_types: 'MC',
      authority_granted: -210,
      power_units: 2,
      mcs150_date: -200,
      ucr_year: year,
      insurance_expiry: 240,
      insurance_carrier: 'Progressive Commercial',
      boc3_on_file: 1,
      safety_rating: 'None',
      irp_year: year,
      random_pool_pct: 100,
    },
    drivers: [
      { name: 'A. Boone', cdl_expiry: 700, med_card_expiry: 300, mvr_date: -60, clearinghouse_query_date: -15 },
      { name: 'K. Iverson', cdl_expiry: 520, med_card_expiry: 410, mvr_date: -75, clearinghouse_query_date: -15 },
    ],
    basics: basics({
      unsafe_driving: [12, 0, 9],
      hos_compliance: [28, 1, 9],
      driver_fitness: [null, 0, 9],
      controlled_substances: [null, 0, 9],
      vehicle_maintenance: [22, 1, 9],
      hm_compliance: [null, 0, 9],
      crash_indicator: [null, 0, 9],
    }),
  },
  ];
}
