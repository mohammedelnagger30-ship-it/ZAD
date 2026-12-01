/**
 * Phase 7: both theme paths must land on the same `[data-theme='dark']` root.
 * Per-palette dark CSS was collapsed into one block, so a manual switch and a
 * system-preference change must not leave the class and the attribute disagreeing.
 */
import { jest } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ReactElement } from 'react';

let systemDark = true;
let mediaListeners = new Set<() => void>();

const getSettings = jest.fn(async () => ({
  theme: 'light' as 'light' | 'dark' | 'system',
  colorPalette: 'qurra',
}));
const updateSettings = jest.fn(async (patch: Record<string, unknown>) => patch);

jest.unstable_mockModule('@/db/database', () => ({ getSettings, updateSettings }));
jest.unstable_mockModule('@/utils/colorThemes', () => ({
  COLOR_PALETTES: [{ id: 'qurra', color: '#0F6B4F' }],
}));
jest.unstable_mockModule('@/utils/moreUsage', () => ({ recordMoreUsage: jest.fn() }));

const { useTheme } = await import('@/hooks/useApp');

let controller: ReturnType<typeof useTheme> | null = null;

function Harness() {
  controller = useTheme();
  return <div>{controller.themeMode}</div>;
}

function installMatchMedia() {
  const media = {
    media: '(prefers-color-scheme: dark)',
    get matches() {
      return systemDark;
    },
    addEventListener: (_: string, listener: () => void) => mediaListeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => mediaListeners.delete(listener),
  };
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => media });
}

describe('useTheme dark activation', () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    await act(async () => {
      root.render(<Harness /> as ReactElement);
      await Promise.resolve();
    });
  };

  const fireSystemChange = async (dark: boolean) => {
    systemDark = dark;
    await act(async () => {
      mediaListeners.forEach((listener) => listener());
    });
  };

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    controller = null;
    systemDark = false;
    mediaListeners = new Set();
    installMatchMedia();
    getSettings.mockReset();
    getSettings.mockResolvedValue({ theme: 'light', colorPalette: 'qurra' });
    updateSettings.mockReset();
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.palette;
    document.documentElement.classList.remove('dark');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.palette;
    document.documentElement.classList.remove('dark');
  });

  it('writes the canonical root flags for manual dark and light choices', async () => {
    await render();
    expect(document.documentElement.dataset.theme).toBe('light');

    await act(async () => {
      await controller!.changeTheme('dark');
    });
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('zad:theme')).toBe('dark');
    expect(updateSettings).toHaveBeenCalledWith({ theme: 'dark' });

    await act(async () => {
      await controller!.changeTheme('light');
    });
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem('zad:theme')).toBe('light');
    // A saved palette is ignored: no mirror, no root flag, no second theme axis.
    expect(localStorage.getItem('zad:palette')).toBeNull();
    expect(document.documentElement.dataset.palette).toBeUndefined();
  });

  it('follows prefers-color-scheme through the same data-theme attribute', async () => {
    getSettings.mockResolvedValue({ theme: 'system', colorPalette: 'qurra' });
    await render();
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(mediaListeners.size).toBe(1);

    await fireSystemChange(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('zad:theme')).toBe('system');
    expect(controller!.theme).toBe('dark');

    await fireSystemChange(false);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(controller!.theme).toBe('light');
  });

  it('stops following the OS once the reader makes an explicit choice', async () => {
    getSettings.mockResolvedValue({ theme: 'system', colorPalette: 'qurra' });
    systemDark = true;
    await render();
    expect(document.documentElement.dataset.theme).toBe('dark');

    await act(async () => {
      await controller!.changeTheme('light');
    });
    expect(mediaListeners.size).toBe(0);

    await fireSystemChange(true);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(controller!.theme).toBe('light');
  });
});
