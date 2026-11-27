import type { RawTransaction } from './types';

export const SAMPLE_TRANSACTIONS: RawTransaction[] = [
  // ================= SEPTEMBER 2026 =================
  { id: 'tx-001', date: '2026-09-01', description: 'EMPLOYER PAYROLL DIRECT DEP', amount: 2200.00 },
  { id: 'tx-002', date: '2026-09-01', description: 'OAKWOOD APARTMENTS RENT', amount: -1850.00 },
  { id: 'tx-003', date: '2026-09-02', description: 'EQUINOX CLUB FEE', amount: -185.00 },
  { id: 'tx-004', date: '2026-09-03', description: 'TRADER JOES #104', amount: -142.60 },
  { id: 'tx-005', date: '2026-09-04', description: 'NETFLIX.COM', amount: -22.99 },
  { id: 'tx-006', date: '2026-09-05', description: 'SPOTIFY USA', amount: -11.99 },
  { id: 'tx-007', date: '2026-09-06', description: 'SQ *BLUE BOTTLE COFFEE', amount: -14.50 },
  { id: 'tx-008', date: '2026-09-08', description: 'PGE ELECTRIC & GAS', amount: -118.40 },
  { id: 'tx-009', date: '2026-09-09', description: 'ATT FIBER INTERNET', amount: -75.00 },
  { id: 'tx-010', date: '2026-09-10', description: 'ADOBE CREATIVE CLD', amount: -59.99 },
  { id: 'tx-011', date: '2026-09-11', description: 'WHOLEFDS MKT #102', amount: -168.25 },
  { id: 'tx-012', date: '2026-09-12', description: 'MAX STREAMING', amount: -16.99 },
  { id: 'tx-013', date: '2026-09-14', description: 'SHELL OIL 57442', amount: -54.20 },
  { id: 'tx-014', date: '2026-09-15', description: 'EMPLOYER PAYROLL DIRECT DEP', amount: 2200.00 },
  { id: 'tx-015', date: '2026-09-16', description: 'NOODLE HOUSE KITCHEN', amount: -48.90 },
  { id: 'tx-016', date: '2026-09-18', description: 'AMZN MKTP US*2K4L', amount: -94.30 },
  { id: 'tx-017', date: '2026-09-19', description: 'NYTIMES DIGITAL', amount: -17.00 },
  { id: 'tx-018', date: '2026-09-21', description: 'TRADER JOES #104', amount: -129.80 },
  { id: 'tx-019', date: '2026-09-22', description: 'APPLE.COM/BILL ICLOUD+', amount: -9.99 },
  { id: 'tx-020', date: '2026-09-24', description: 'UBER *TRIP', amount: -36.40 },
  { id: 'tx-021', date: '2026-09-26', description: 'OSTERIA BELLA DINNER', amount: -92.00 },
  { id: 'tx-022', date: '2026-09-28', description: 'CVS PHARMACY #0912', amount: -34.15 },

  // ================= OCTOBER 2026 =================
  { id: 'tx-023', date: '2026-10-01', description: 'EMPLOYER PAYROLL DIRECT DEP', amount: 2200.00 },
  { id: 'tx-024', date: '2026-10-01', description: 'OAKWOOD APARTMENTS RENT', amount: -1850.00 },
  { id: 'tx-025', date: '2026-10-02', description: 'EQUINOX CLUB FEE', amount: -185.00 },
  { id: 'tx-026', date: '2026-10-04', description: 'NETFLIX.COM', amount: -22.99 },
  { id: 'tx-027', date: '2026-10-05', description: 'SPOTIFY USA', amount: -11.99 },
  { id: 'tx-028', date: '2026-10-06', description: 'WHOLEFDS MKT #102', amount: -174.10 },
  { id: 'tx-029', date: '2026-10-08', description: 'PGE ELECTRIC & GAS', amount: -124.90 },
  { id: 'tx-030', date: '2026-10-09', description: 'ATT FIBER INTERNET', amount: -75.00 },
  { id: 'tx-031', date: '2026-10-10', description: 'ADOBE CREATIVE CLD', amount: -59.99 },
  { id: 'tx-032', date: '2026-10-12', description: 'MAX STREAMING', amount: -16.99 },
  // Duplicate same-day charge anomaly ($84.50 charged twice on 2026-10-14)
  { id: 'tx-033', date: '2026-10-14', description: 'BISTRO VERVE SAN FRAN', amount: -84.50 },
  { id: 'tx-034', date: '2026-10-14', description: 'BISTRO VERVE SAN FRAN', amount: -84.50 },
  { id: 'tx-035', date: '2026-10-15', description: 'EMPLOYER PAYROLL DIRECT DEP', amount: 2200.00 },
  { id: 'tx-036', date: '2026-10-16', description: 'TRADER JOES #104', amount: -138.45 },
  { id: 'tx-037', date: '2026-10-18', description: 'SHELL OIL 57442', amount: -58.10 },
  { id: 'tx-038', date: '2026-10-19', description: 'NYTIMES DIGITAL', amount: -17.00 },
  { id: 'tx-039', date: '2026-10-20', description: 'SQ *BLUE BOTTLE COFFEE', amount: -18.75 },
  // Unusual spending spike anomaly ($1,299.00 electronics/shopping spike)
  { id: 'tx-040', date: '2026-10-22', description: 'APPLE STORE #R042', amount: -1299.00 },
  { id: 'tx-041', date: '2026-10-22', description: 'APPLE.COM/BILL ICLOUD+', amount: -9.99 },
  { id: 'tx-042', date: '2026-10-25', description: 'UBER *TRIP', amount: -41.20 },
  { id: 'tx-043', date: '2026-10-27', description: 'SWEETGREEN #044', amount: -36.80 },
  { id: 'tx-044', date: '2026-10-29', description: 'TARGET 00018234', amount: -112.40 },

  // ================= NOVEMBER 2026 =================
  { id: 'tx-045', date: '2026-11-01', description: 'EMPLOYER PAYROLL DIRECT DEP', amount: 2200.00 },
  { id: 'tx-046', date: '2026-11-01', description: 'OAKWOOD APARTMENTS RENT', amount: -1850.00 },
  { id: 'tx-047', date: '2026-11-02', description: 'EQUINOX CLUB FEE', amount: -185.00 },
  { id: 'tx-048', date: '2026-11-04', description: 'NETFLIX.COM', amount: -22.99 },
  { id: 'tx-049', date: '2026-11-05', description: 'SPOTIFY USA', amount: -11.99 },
  { id: 'tx-050', date: '2026-11-06', description: 'TRADER JOES #104', amount: -151.30 },
  { id: 'tx-051', date: '2026-11-08', description: 'PGE ELECTRIC & GAS', amount: -131.20 },
  { id: 'tx-052', date: '2026-11-08', description: 'DELTA AIR LINES', amount: -448.00 },
  { id: 'tx-053', date: '2026-11-09', description: 'ATT FIBER INTERNET', amount: -75.00 },
  { id: 'tx-054', date: '2026-11-10', description: 'ADOBE CREATIVE CLD', amount: -59.99 },
  { id: 'tx-055', date: '2026-11-12', description: 'MAX STREAMING', amount: -16.99 },
  { id: 'tx-056', date: '2026-11-14', description: 'WHOLEFDS MKT #102', amount: -162.80 },
  { id: 'tx-057', date: '2026-11-15', description: 'EMPLOYER PAYROLL DIRECT DEP', amount: 2200.00 },
  { id: 'tx-058', date: '2026-11-17', description: 'SHELL OIL 57442', amount: -51.90 },
  { id: 'tx-059', date: '2026-11-19', description: 'NYTIMES DIGITAL', amount: -17.00 },
  { id: 'tx-060', date: '2026-11-20', description: 'RAMEN BAR IZAKAYA', amount: -64.50 },
  { id: 'tx-061', date: '2026-11-22', description: 'APPLE.COM/BILL ICLOUD+', amount: -9.99 },
  { id: 'tx-062', date: '2026-11-24', description: 'AMZN MKTP US*8M9P', amount: -88.75 },
  { id: 'tx-063', date: '2026-11-25', description: 'SQ *BLUE BOTTLE COFFEE', amount: -16.25 },
  { id: 'tx-064', date: '2026-11-26', description: 'CVS PHARMACY #0912', amount: -28.40 },
];

export function sampleTransactionsToCsv(transactions: RawTransaction[] = SAMPLE_TRANSACTIONS): string {
  const header = 'Date,Description,Amount';
  const rows = transactions.map((tx) => {
    const escaped = tx.description.includes(',')
      ? `"${tx.description.replace(/"/g, '""')}"`
      : tx.description;
    return `${tx.date},${escaped},${tx.amount.toFixed(2)}`;
  });
  return [header, ...rows].join('\n');
}
