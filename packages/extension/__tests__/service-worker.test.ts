import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fakeEvent, fakePort } from './chrome-fake';

const onConnect = fakeEvent<[ReturnType<typeof fakePort>]>();
const sendMessage = vi.fn(() => Promise.reject(new Error('no receiver')));

beforeAll(async () => {
    vi.stubGlobal('chrome', {
        runtime: { onConnect },
        tabs: { onRemoved: fakeEvent<[number]>(), sendMessage },
    });
    await import('../src/background/service-worker');
});

describe('service worker', () => {
    it('asks the content script to reconnect when a panel message has nowhere to go', () => {
        const panel = fakePort('sigx-devtools:panel:7');
        onConnect.emit(panel);
        panel.onMessage.emit({ t: 'get:apps', id: 0 });
        expect(sendMessage).toHaveBeenCalledWith(7, { type: 'sigx-devtools:reconnect' });

        sendMessage.mockClear();
        const content = fakePort('sigx-devtools:content-script', 7);
        onConnect.emit(content);
        panel.onMessage.emit({ t: 'get:apps', id: 0 });
        expect(content.postMessage).toHaveBeenCalledWith({ t: 'get:apps', id: 0 });
        expect(sendMessage).not.toHaveBeenCalled();
    });
});
