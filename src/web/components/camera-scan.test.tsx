// Where the live camera is not allowed (the store's plain-HTTP address), the phone photographs the
// barcode instead; the same code reaches the page, and a photo without one says what to do.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CameraScanner } from './camera-scan.tsx';

const camera = vi.hoisted(() => ({ decoded: '6260123456786' as string | null }));
vi.mock('../lib/camera.ts', () => ({
  liveCameraPossible: () => false,
  secureAddress: async () => 'https://192.168.1.10:3443/visitor',
  decodeImage: async () => camera.decoded,
  frameReader: async () => async () => null,
  openCamera: async () => {
    throw new Error('not used');
  },
  hasTorch: () => false,
  setTorch: async () => false,
  scanFeedback: () => {},
}));

afterEach(cleanup);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
});

const photo = () => new File([new Uint8Array([1, 2, 3])], 'barcode.jpg', { type: 'image/jpeg' });

describe('scanning by photo', () => {
  it('a photographed barcode goes to the page, and the scanner closes', async () => {
    camera.decoded = '6260123456786';
    const onCode = vi.fn(() => ({ ok: true, text: 'شیر' }));
    const onClose = vi.fn();
    render(<CameraScanner onCode={onCode} onClose={onClose} />);
    expect(await screen.findByText('از بارکد عکس بگیرید')).toBeTruthy();
    // The secure address is offered for live scanning, with what the browser will say first.
    expect((await screen.findByRole('link', { name: /اسکن زنده/ })).getAttribute('href')).toBe(
      'https://192.168.1.10:3443/visitor',
    );
    await userEvent.upload(screen.getByLabelText('عکس گرفتن از بارکد'), photo());
    expect(onCode).toHaveBeenCalledWith('6260123456786');
    expect(onClose).toHaveBeenCalled();
  });

  it('a photo without a readable barcode says how to take a better one, and stays open', async () => {
    camera.decoded = null;
    const onCode = vi.fn();
    const onClose = vi.fn();
    render(<CameraScanner onCode={onCode} onClose={onClose} />);
    await userEvent.upload(await screen.findByLabelText('عکس گرفتن از بارکد'), photo());
    expect(await screen.findByText(/بارکدی در عکس پیدا نشد/)).toBeTruthy();
    expect(onCode).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('in continuous mode a code that is not in the store is shown and the scanner stays open', async () => {
    camera.decoded = '0000000000000';
    const onClose = vi.fn();
    render(
      <CameraScanner
        continuous
        onCode={() => ({ ok: false, text: 'کالایی با بارکد «0000000000000» پیدا نشد' })}
        onClose={onClose}
      />,
    );
    await userEvent.upload(await screen.findByLabelText('عکس گرفتن از بارکد'), photo());
    expect(await screen.findByText(/پیدا نشد/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'تمام' }));
    expect(onClose).toHaveBeenCalled();
  });
});
