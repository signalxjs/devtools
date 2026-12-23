import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeEvent, fakePort } from './chrome-fake';

let ports: Array<ReturnType<typeof fakePort>>;
let onMessage: ReturnType<typeof fakeEvent<[unknown]>>;

function fromPage(msg: unknown) {
    window.dispatchEvent(new MessageEvent('message', {
        data: { __sigx: 'SIGX_DEVTOOLS', dir: 'to-panel', msg },
        source: window,
    }));
}

beforeEach(async () => {
    vi.resetModules();
    ports = [];
    onMessage = fakeEvent<[unknown]>();
    vi.stubGlobal('chrome', {
        runtime: {
            onMessage,
            connect: ({ name }: { name: string }) => {
                const p = fakePort(name);
                ports.push(p);
                return p;
            },
        },
    });
    await import('../src/content-script/content-script');
});

describe('content script', () => {
    it('reopens its port when the service worker asks, once the page used SigX', () => {
        fromPage({ t: 'hello' });
        const first = ports.length;
        ports[first - 1].onDisconnect.emit();
        expect(ports).toHaveLength(first);
        onMessage.emit({ type: 'sigx-devtools:reconnect' });
        expect(ports).toHaveLength(first + 1);
    });

    it('stays unconnected on a page that never used SigX', () => {
        onMessage.emit({ type: 'sigx-devtools:reconnect' });
        expect(ports).toHaveLength(0);
    });
});
