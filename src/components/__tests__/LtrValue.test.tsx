/**
 * Latin bytes, clock strings and versions are read inside Arabic sentences. The
 * wrapper has to isolate their direction without translating their digits.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { LtrValue } from '@/components/LtrValue';
import { formatBytes } from '@/data/contentCatalog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('LTR values in RTL prose', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('isolates direction and keeps Latin digits for versions and byte units', async () => {
    await act(async () => {
      root.render(
        <p>
          الإصدار <LtrValue>v2.1.25</LtrValue> · <LtrValue>{formatBytes(3_145_728)}</LtrValue>
        </p>,
      );
    });
    const values = [...container.querySelectorAll<HTMLElement>('.ltr-value')];
    expect(values).toHaveLength(2);
    expect(values[0].textContent).toBe('v2.1.25');
    expect(values[1].textContent).toBe('٣٫٠\u00a0MB');
    for (const value of values) {
      expect(value.getAttribute('dir')).toBe('ltr');
      expect(value.getAttribute('lang')).toBe('en');
      expect(value.className).toContain('ltr-value');
    }
  });

  it('keeps a clock readable as 0:00 instead of Arabic-Indic numerals', async () => {
    await act(async () => {
      root.render(<LtrValue>0:00</LtrValue>);
    });
    expect(container.textContent).toBe('0:00');
  });
});
