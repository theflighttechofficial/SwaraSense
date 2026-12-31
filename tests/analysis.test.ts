import { describe, it } from 'vitest';
import { identifyCases } from './util/identifyCases';

describe('raga identification on synthetic mixes', () => {
  it('ranks the right raga and tonic (half 1 of 2)', () => identifyCases(0, 2), 300000);
});
