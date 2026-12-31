import { describe, it } from 'vitest';
import { identifyCases } from './util/identifyCases';

describe('raga identification on synthetic mixes', () => {
  it('ranks the right raga and tonic (half 2 of 2)', () => identifyCases(1, 2), 300000);
});
