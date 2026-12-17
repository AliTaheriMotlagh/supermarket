import { networkInterfaces } from 'node:os';

/** IPv4 addresses of this machine on the local network (what registers and PCs connect to). */
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a!.address);
}

/**
 * Where a phone on the store's network reaches this server, from the address a screen used: a
 * register on this same computer says «localhost», which means nothing to a customer's phone.
 */
export function publicBase(requestUrl: string, lan: () => string[] = lanAddresses): string {
  const url = new URL(requestUrl);
  if (['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname)) {
    const ip = lan()[0];
    if (ip) url.hostname = ip;
  }
  return url.origin;
}
