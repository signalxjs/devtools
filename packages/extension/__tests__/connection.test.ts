import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConnection } from '../src/panel/state/connection';
import { fakePort } from './chrome-fake';

let ports: Array<ReturnType<typeof fakePort>>;

beforeEach(() => {
    vi.useFakeTimers();
    ports = [];
    vi.stubGlobal('chrome', {
        runtime: {
            connect: ({ name }: { name: string }) => {
                const p = fakePort(name);
                ports.push(p);
                return p;
            },
        },
    });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const probes = (p: ReturnType<typeof fakePort>) =>
    p.postMessage.mock.calls.filter(([m]) => (m as { t: string }).t === 'get:apps').length;

describe('panel connection', () => {
    it('is connected after any inbound message, not only hello', () => {
        const c = createConnection(1);
        ports[0].onMessage.emit({ t: 'response', id: 0, payload: [] });
        expect(c.status.value).toBe('connected');
    });

    it('probes again while nothing has answered', () => {
        createConnection(1);
        expect(probes(ports[0])).toBe(1);
        vi.advanceTimersByTime(3000);
        expect(probes(ports[0])).toBe(4);
    });

    it('sends a heartbeat within the 30s service worker idle limit', () => {
        createConnection(1);
        ports[0].onMessage.emit({ t: 'response', id: 0, payload: [] });
        ports[0].postMessage.mockClear();
        vi.advanceTimersByTime(29_000);
        expect(probes(ports[0])).toBeGreaterThanOrEqual(1);
        expect(probes(ports[0])).toBeLessThanOrEqual(2);
    });

    it('reconnects by itself after the port drops', () => {
        const c = createConnection(1);
        ports[0].onDisconnect.emit();
        expect(c.status.value).toBe('disconnected');
        vi.advanceTimersByTime(1000);
        expect(ports).toHaveLength(2);
        expect(probes(ports[1])).toBeGreaterThanOrEqual(1);
    });

    it('rejects outstanding requests on a forced reconnect', async () => {
        const c = createConnection(1);
        const request = c.request({ t: 'get:apps' });
        const rejected = expect(request).rejects.toThrow('disconnected');
        c.reconnect();
        await rejected;
        // Chrome does not fire onDisconnect on the side that disconnected.
        expect(ports[0].disconnect).toHaveBeenCalled();
        expect(ports).toHaveLength(2);
    });
});
