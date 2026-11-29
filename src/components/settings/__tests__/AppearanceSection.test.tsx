import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { jest } from '@jest/globals';
import { AppearanceSection } from '@/components/settings/AppearanceSection';

describe('AppearanceSection', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onChangeTheme = jest.fn();

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    onChangeTheme.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const render = async (themeMode: 'light' | 'dark' | 'system' = 'light') => {
    await act(async () => {
      root.render(<AppearanceSection themeMode={themeMode} onChangeTheme={onChangeTheme} />);
    });
  };

  it('offers only the three display modes with readable pressed state', async () => {
    await render();
    const buttons = Array.from(container.querySelectorAll('button'));
    expect(buttons.map((button) => button.textContent)).toEqual(['فاتح', 'داكن', 'النظام']);
    expect(buttons.every((button) => button.getAttribute('aria-label'))).toBe(true);
    expect(buttons.filter((button) => button.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
    expect(container.textContent).not.toContain('اختر اللون');
    expect(container.textContent).not.toContain('لوحة الألوان');
  });

  it('saves the chosen mode', async () => {
    await render();
    const system = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'النظام',
    );
    await act(async () => system!.click());
    expect(onChangeTheme).toHaveBeenCalledWith('system');
  });
});
