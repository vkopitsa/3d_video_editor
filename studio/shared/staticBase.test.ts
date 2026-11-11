import { describe, expect, it } from 'vitest';
import { staticBaseFromViteBase } from './staticBase';

describe('staticBaseFromViteBase', () => {
  it('drops the trailing slash (Remotion appends "/<file>")', () => {
    expect(staticBaseFromViteBase('/abc123/')).toBe('/abc123');
  });
  it('keeps a base without trailing slash', () => {
    expect(staticBaseFromViteBase('/abc123')).toBe('/abc123');
  });
  it('maps the root base to an empty string', () => {
    expect(staticBaseFromViteBase('/')).toBe('');
  });
});
