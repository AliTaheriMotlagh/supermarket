/**
 * A stand-in card reader bridge (see src/packages/cardreader/drivers.ts for the contract), to try the
 * register's card payments end to end before the PSP's own connector is installed:
 *
 *   node scripts/card-bridge-simulator.ts [port]      then set the register's card reader to
 *                                                     "bridge" with http://<this-pc>:8085
 *
 * Approves after two seconds; amounts whose Toman value ends in 99 are declined.
 */
import { randomInt } from 'node:crypto';
import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? 8085);
const answers = new Map<string, unknown>();
const digits = (n: number) => Array.from({ length: n }, () => randomInt(10)).join('');

createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => {
    raw += c;
  });
  req.on('end', () => {
    if (req.method !== 'POST' || req.url !== '/pay') {
      res.writeHead(404).end();
      return;
    }
    const { amount, reference, terminalId } = JSON.parse(raw || '{}') as {
      amount: number;
      reference: string;
      terminalId?: string;
    };
    console.log(`charge ${amount / 10} Toman (${reference}): waiting for the card…`);
    setTimeout(() => {
      if (!answers.has(reference))
        answers.set(
          reference,
          Math.floor(amount / 10) % 100 === 99
            ? { approved: false, message: 'موجودی کافی نیست', code: '51' }
            : {
                approved: true,
                rrn: digits(12),
                trace: digits(6),
                pan: `603799******${digits(4)}`,
                terminalId: terminalId ?? 'BRIDGE01',
                message: 'تراکنش موفق',
              },
        );
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answers.get(reference)));
    }, 2000);
  });
}).listen(port, () => console.log(`card bridge simulator on http://0.0.0.0:${port}/pay`));
