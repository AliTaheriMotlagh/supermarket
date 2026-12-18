import { describe, expect, it } from 'vitest';
import { updateError } from './update-error.ts';

describe('a failed update', () => {
  it('tells an app too old to update itself to install the new version once by hand', () => {
    expect(updateError('Command update_check not found')).toContain('یک بار از سایت برنامه');
  });
  it('passes the app’s own Persian advice on as it is', () => {
    expect(updateError('برنامه را به پوشه Applications بکشید')).toBe('برنامه را به پوشه Applications بکشید');
  });
  it('puts an English error from an older app under Persian advice', () => {
    const message = updateError(new Error('error sending request'));
    expect(message).toMatch(/^به‌روزرسانی انجام نشد/);
    expect(message).toContain('(error sending request)');
  });
});
