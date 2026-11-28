import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { jest } from '@jest/globals';
import { TasbihScreen } from '@/screens/TasbihScreen';

describe('TasbihScreen phase 6 feedback', () => {
  let container: HTMLDivElement;
  let root: Root;
  let vibrate: ReturnType<typeof jest.fn>;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    vibrate = jest.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: vibrate,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    delete (navigator as { vibrate?: unknown }).vibrate;
  });

  const render = async () => {
    await act(async () => {
      root.render(<TasbihScreen />);
    });
  };

  const button = (label: string) =>
    Array.from(container.querySelectorAll('button')).find((item) =>
      (item.getAttribute('aria-label') ?? item.textContent ?? '').includes(label),
    );

  it('vibrates for 10ms on a supported device and survives an unsupported one', async () => {
    await render();
    const counter = button('عدّاد التسبيح');
    expect(counter).toBeDefined();

    await act(async () => counter!.click());
    expect(vibrate).toHaveBeenCalledWith(10);

    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: undefined });
    await act(async () => counter!.click());
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('undoes a reset from the Arabic undo control', async () => {
    await render();
    const counter = button('عدّاد التسبيح');
    await act(async () => counter!.click());
    expect(counter!.getAttribute('aria-label')).toContain('العدد الحالي ١');

    await act(async () => button('تصفير العداد')!.click());
    expect(counter!.getAttribute('aria-label')).toContain('العدد الحالي ٠');

    const undo = button('تراجع عن التصفير');
    expect(undo).toBeDefined();
    await act(async () => undo!.click());
    expect(counter!.getAttribute('aria-label')).toContain('العدد الحالي ١');
    expect(button('تراجع عن التصفير')).toBeUndefined();
  });

  it('keeps state-aware Arabic labels for both feedback switches', async () => {
    await render();
    let haptic = button('إيقاف الاهتزاز');
    let sound = button('إيقاف الصوت');
    expect(haptic!.getAttribute('aria-pressed')).toBe('true');
    expect(sound!.getAttribute('aria-pressed')).toBe('true');

    await act(async () => haptic!.click());
    await act(async () => sound!.click());

    haptic = button('تفعيل الاهتزاز');
    sound = button('تفعيل الصوت');
    expect(haptic).toBeDefined();
    expect(sound).toBeDefined();
    expect(haptic!.getAttribute('aria-pressed')).toBe('false');
    expect(sound!.getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem('qura:tasbih-haptics')).toBe('0');
    expect(localStorage.getItem('qura:tasbih-sound')).toBe('0');
  });
});
