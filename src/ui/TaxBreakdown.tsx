import type { TaxResult } from '../engine/taxes';
import { money } from './format';

/** Gross → taxes → deductions → net, laid out like a payslip. */
export default function TaxBreakdown({ r }: { r: TaxResult }) {
  const row = (label: string, amount: number, cls = '') => (
    <tr className={cls}>
      <td>{label}</td>
      <td className="num">{money(amount)}</td>
    </tr>
  );
  return (
    <>
    {r.tablesYear !== r.year && <MissingTablesWarning year={r.year} using={r.tablesYear} />}
    <table className="breakdown">
      <tbody>
        {row('Gross pay', r.gross, 'strong')}
        {r.pretax > 0 && row('Pre-tax deductions', -r.pretax)}
        {r.retirement > 0 && row('Retirement (pre-tax)', -r.retirement)}
        {row('Federal withholding', -r.federal)}
        {row('Social Security', -r.socialSecurity)}
        {row('Medicare', -r.medicare)}
        {row('California withholding', -r.california)}
        {row('CA SDI', -r.sdi)}
        {r.aftertax > 0 && row('After-tax deductions', -r.aftertax)}
        {row('Take-home pay', r.net, 'strong total')}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={2} className="muted small">
            Taxes {money(r.totalTaxes)} · deductions {money(r.totalDeductions)} · taxable wages {money(r.wages.incomeTax)}
            {` · ${r.tablesYear} tax tables`}
          </td>
        </tr>
      </tfoot>
    </table>
    </>
  );
}

/** Shown when a paycheck's year has no tax tables in the app yet, so its take-home uses an older year's. */
export function MissingTablesWarning({ year, using }: { year: number; using: number }) {
  return <p className="warn">⚠ {year} tax tables aren't in the app yet. Take-home is estimated with {using} tables.</p>;
}
