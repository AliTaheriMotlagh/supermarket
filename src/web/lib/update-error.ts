// Desktop app: what a failed update check or install says to the store's staff.

/** An update error in words staff can act on: older apps answer in English or not at all. */
export function updateError(e: unknown): string {
  const message = String(e instanceof Error ? e.message : e).replace(/^Error:\s*/, '');
  if (/command .*not found|unknown command|not allowed by acl/i.test(message))
    return 'این نسخه از برنامه خودش به‌روز نمی‌شود. نسخه تازه را یک بار از سایت برنامه دریافت و نصب کنید؛ از آن پس به‌روزرسانی از همین‌جا انجام می‌شود.';
  if (/[\u0600-\u06FF]/.test(message)) return message;
  return `به‌روزرسانی انجام نشد. اینترنت این رایانه را بررسی کنید و دوباره تلاش کنید؛ یا نسخه تازه را از سایت برنامه دریافت و نصب کنید.\n\n(${message})`;
}
