import ErrorBoundary, { ExceptionEndpoint } from '../ErrorBoundary';
import { NetworkOverrideFunc } from '../StatsigOptions';
import StatsigServer from '../StatsigServer';

jest.mock('node-fetch', () => jest.fn());

const ID_LIST_URL = 'https://idlists.statsig.test/list_1';

function respond(body: string, status = 200): Promise<Response> {
  return Promise.resolve({
    ok: status < 300,
    status,
    headers: {
      get: (name: string) =>
        name === 'content-length' ? String(body.length) : null,
    },
    text: () => Promise.resolve(body),
    json: () => Promise.resolve(JSON.parse(body)),
  } as unknown as Response);
}

function makeOverride() {
  return jest.fn<
    ReturnType<NetworkOverrideFunc>,
    Parameters<NetworkOverrideFunc>
  >((url) => {
    if (url.includes('download_config_specs')) {
      return respond(
        JSON.stringify({
          has_updates: true,
          time: 1,
          feature_gates: [],
          dynamic_configs: [],
          layer_configs: [],
        }),
      );
    }
    if (url.includes('get_id_lists')) {
      return respond(
        JSON.stringify({
          list_1: {
            name: 'list_1',
            size: 3,
            url: ID_LIST_URL,
            creationTime: 1,
            fileID: 'file_1',
          },
        }),
      );
    }
    if (url === ID_LIST_URL) {
      return respond('+a\n');
    }
    return respond('{}', 202);
  });
}

function requestedUrls(override: ReturnType<typeof makeOverride>): string[] {
  return override.mock.calls.map(([url]) => url);
}

describe('networkOverrideFunc', () => {
  let server: StatsigServer | null = null;

  afterEach(() => {
    server?.shutdown();
    server = null;
    jest.clearAllMocks();
  });

  async function initializeWith(override: NetworkOverrideFunc) {
    server = new StatsigServer('secret-key', {
      networkOverrideFunc: override,
      disableDiagnostics: true,
    });
    await server.initializeAsync();
    return server;
  }

  it('fetches config specs and ID lists through the override', async () => {
    const override = makeOverride();
    await initializeWith(override);

    const urls = requestedUrls(override);
    expect(urls).toEqual(
      expect.arrayContaining([
        expect.stringContaining('/download_config_specs/'),
        expect.stringContaining('/get_id_lists'),
        ID_LIST_URL,
      ]),
    );
    const idListCall = override.mock.calls.find(([url]) => url === ID_LIST_URL);
    expect(idListCall?.[1].headers).toEqual({ Range: 'bytes=0-' });
    expect(require('node-fetch')).not.toHaveBeenCalled();
  });

  it('posts logged events through the override', async () => {
    const override = makeOverride();
    const statsig = await initializeWith(override);

    statsig.logEvent({ userID: 'a-user' }, 'an_event');
    await statsig.flush();

    const logCall = override.mock.calls.find(([url]) =>
      url.includes('/log_event'),
    );
    expect(logCall?.[1].method).toEqual('POST');
    expect(JSON.parse(logCall?.[1].body as string).events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventName: 'an_event' }),
      ]),
    );
    expect(require('node-fetch')).not.toHaveBeenCalled();
  });

  it('reports SDK exceptions through the override', () => {
    const override = makeOverride();
    const boundary = new ErrorBoundary('secret-key', override);

    boundary.swallow(() => {
      throw new URIError();
    });

    expect(requestedUrls(override)).toEqual([ExceptionEndpoint]);
    expect(require('node-fetch')).not.toHaveBeenCalled();
  });
});
