import { describe, it, expect } from 'vitest';
import { fn } from '../src/index';

describe('library', () => {
    it('should match types', () => {
        expect(typeof fn()).toBe('number');
    });
});
