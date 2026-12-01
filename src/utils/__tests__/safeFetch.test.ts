const globalScope = globalThis as any;
const originalFetch = globalScope.fetch;

function loadSafeFetch() {
  let safeFetch: (...args: any[]) => Promise<any>;
  jest.isolateModules(() => {
    safeFetch = require('../safeFetch').default;
  });
  // @ts-ignore assigned by the isolated require above
  return safeFetch;
}

describe('safeFetch', () => {
  let runtimeFetch: jest.Mock;

  beforeEach(() => {
    runtimeFetch = jest.fn().mockResolvedValue('runtime');
    globalScope.fetch = runtimeFetch;
  });

  afterEach(() => {
    globalScope.fetch = originalFetch;
    delete globalScope.EdgeRuntime;
    jest.dontMock('node-fetch');
    jest.resetModules();
  });

  it('uses node-fetch by default, even when the runtime has fetch', async () => {
    const nodeFetch = jest.fn().mockResolvedValue('node-fetch');
    jest.doMock('node-fetch', () => nodeFetch);

    await expect(loadSafeFetch()('https://statsig.com')).resolves.toEqual(
      'node-fetch',
    );

    expect(nodeFetch).toHaveBeenCalledWith('https://statsig.com');
    expect(runtimeFetch).not.toHaveBeenCalled();
  });

  it('unwraps a node-fetch that exports itself as default', async () => {
    const nodeFetch = jest.fn().mockResolvedValue('node-fetch-default');
    jest.doMock('node-fetch', () => ({ default: nodeFetch }));

    await expect(loadSafeFetch()('https://statsig.com')).resolves.toEqual(
      'node-fetch-default',
    );

    expect(nodeFetch).toHaveBeenCalledWith('https://statsig.com');
  });

  it('uses the runtime fetch when node-fetch cannot be loaded', async () => {
    jest.doMock('node-fetch', () => {
      throw new Error('Cannot find module node-fetch');
    });

    await expect(loadSafeFetch()('https://statsig.com')).resolves.toEqual(
      'runtime',
    );

    expect(runtimeFetch).toHaveBeenCalledWith('https://statsig.com');
  });

  it('uses the runtime fetch on edge runtimes without loading node-fetch', async () => {
    globalScope.EdgeRuntime = 'edge-runtime';
    const loadNodeFetch = jest.fn(() => jest.fn());
    jest.doMock('node-fetch', loadNodeFetch);

    await expect(loadSafeFetch()('https://statsig.com')).resolves.toEqual(
      'runtime',
    );

    expect(loadNodeFetch).not.toHaveBeenCalled();
  });
});
