// `npm run balance` (D125): prints the balance report as Markdown, then the
// economy check (D181).
// Options: --factors=1,2,5,10  --seconds=20
import {
  balanceReport,
  DEFAULT_BALANCE_OPTIONS,
  formatBalanceReport,
  formatMoneyReport,
  moneyReport,
} from '../src/sim/balance';

// The project has no Node type definitions; this is the one Node global used here.
declare const process: { readonly argv: readonly string[] };

const arg = (name: string): string | undefined =>
  process.argv.find((value) => value.startsWith(`--${name}=`))?.split('=')[1];

const factors = arg('factors')?.split(',').map(Number);
const seconds = Number(arg('seconds'));

const options = {
  ...DEFAULT_BALANCE_OPTIONS,
  ...(factors && factors.every((value) => value > 0) ? { userFactors: factors } : {}),
  ...(seconds > 0 ? { measureSeconds: seconds } : {}),
};

console.log(formatBalanceReport(balanceReport(options)));
console.log(formatMoneyReport(moneyReport(options.seed)));
