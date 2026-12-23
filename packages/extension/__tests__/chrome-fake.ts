/** Minimal stand-ins for the `chrome.runtime` objects the extension touches. */
import { vi } from 'vitest';

export function fakeEvent<A extends unknown[]>() {
    const listeners: Array<(...args: A) => void> = [];
    return {
        addListener: (l: (...args: A) => void) => { listeners.push(l); },
        emit: (...args: A) => { for (const l of listeners) l(...args); },
    };
}

export function fakePort(name: string, tabId?: number) {
    return {
        name,
        sender: tabId === undefined ? undefined : { tab: { id: tabId } },
        onMessage: fakeEvent<[unknown]>(),
        onDisconnect: fakeEvent<[]>(),
        postMessage: vi.fn(),
        disconnect: vi.fn(),
    };
}
