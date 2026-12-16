import { networkInterfaces } from 'node:os';

/** IPv4 addresses of this machine on the local network (what registers and PCs connect to). */
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a!.address);
}
