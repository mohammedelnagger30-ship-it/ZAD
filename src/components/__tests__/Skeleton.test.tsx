import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Skeleton } from '@/components/ui';

describe('Skeleton', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('announces loading once in Arabic and renders the requested lines', async () => {
    await act(async () => {
      root.render(<Skeleton lines={3} />);
    });

    const status = container.querySelector('[role="status"][aria-label="جارٍ التحميل"]');
    expect(status).not.toBeNull();
    const bars = container.querySelectorAll('[aria-hidden="true"]');
    expect(bars).toHaveLength(3);
    expect((bars[2] as HTMLElement).style.width).toBe('62%');
  });
});
