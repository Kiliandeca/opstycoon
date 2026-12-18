import { describe, expect, it } from 'vitest';
import { getDefinition, outputProtocols } from './registry';

describe('ports (D023)', () => {
  it('gives each component one input protocol and one output per protocol it sends', () => {
    expect(getDefinition('website').input).toBeNull();
    expect(outputProtocols('website')).toEqual(['http']);
    expect(getDefinition('loadBalancer').input).toBe('http');
    expect(outputProtocols('loadBalancer')).toEqual(['http']);
    expect(outputProtocols('appServer')).toEqual(['postgres', 'mysql', 'redis', 'elasticsearch']);
    expect(getDefinition('postgres').input).toBe('postgres');
    expect(outputProtocols('postgres')).toEqual([]);
  });
});
