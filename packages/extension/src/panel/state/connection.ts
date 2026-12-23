/**
 * Panel-side connection to the inspected page.
 *
 * Opens a long-lived port to the service worker, keyed by the inspected
 * tab's id. The SW routes messages to/from the content script in that
 * tab, which in turn bridges to the page-world @sigx/devtools plugin.
 *
 * MV3 service workers are killed after ~30s without traffic, dragging
 * the port down with them. So the panel:
 *
 *   - probes with `get:apps`: every second until something answers, then
 *     as a heartbeat that keeps the service worker alive;
 *   - treats any inbound message as proof of liveness. The page plugin
 *     emits `hello` once, at install, which a later panel never sees;
 *   - reopens the port by itself if it drops anyway.
 */

import { signal } from '@sigx/reactivity';
import type {
    PageEvent,
    PanelRequestInput,
    PanelResponse,
} from '@sigx/devtools';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

/** Anything the page can send us back. */
type Inbound = PageEvent | PanelResponse;

export interface Connection {
    /** Object signal — read via `.value`, write via assignment. */
    status: { value: ConnectionStatus };
    /** Send a request and resolve with the response payload. */
    request<T = unknown>(req: PanelRequestInput): Promise<T>;
    /** Subscribe to push-style events from the page. */
    onEvent(listener: (event: PageEvent) => void): () => void;
    /** Force a reconnect (used after `disconnected` state, or to retry
     *  a stuck `connecting`). */
    reconnect(): void;
}

const TICK_MS = 1_000;
/** Must stay under the service worker's 30s idle limit. */
const HEARTBEAT_TICKS = 20;
/** Request ids start at 1, so nothing waits on the probe's answer. */
const PROBE_ID = 0;

export function createConnection(tabId: number): Connection {
    // Wrap in an object signal so the union type doesn't widen — a
    // bare `signal<ConnectionStatus>(...)` returns PrimitiveSignal
    // whose `.value` widens literal unions to `string` via Widen<T>.
    const status = signal({ value: 'connecting' as ConnectionStatus });

    let port: chrome.runtime.Port | null = null;
    let nextRequestId = 1;
    const pending = new Map<number, {
        resolve: (value: unknown) => void;
        reject: (err: Error) => void;
    }>();
    const eventListeners = new Set<(event: PageEvent) => void>();

    function open() {
        status.value = 'connecting';

        const p = chrome.runtime.connect({ name: `sigx-devtools:panel:${tabId}` });
        port = p;

        p.onMessage.addListener((msg: Inbound) => {
            // Any inbound message proves the wire is alive end-to-end
            // (SW → content script → page → and back). The original
            // code only flipped on `hello`, but the plugin emits hello
            // exactly once at install — so a panel that reconnected
            // after the page bootstrapped never saw it.
            if (status.value !== 'connected') status.value = 'connected';

            if ((msg as PanelResponse).t === 'response' || (msg as PanelResponse).t === 'error') {
                const r = msg as PanelResponse;
                const slot = pending.get(r.id);
                if (!slot) return;
                pending.delete(r.id);
                if (r.t === 'response') slot.resolve(r.payload);
                else slot.reject(new Error(r.message));
                return;
            }
            const event = msg as PageEvent;
            for (const l of eventListeners) {
                try { l(event); } catch (err) {
                    console.error('[sigx-panel] event listener threw:', err);
                }
            }
        });

        p.onDisconnect.addListener(() => {
            if (port !== p) return;
            port = null;
            status.value = 'disconnected';
            rejectPending();
        });

        probe();
    }

    function probe() {
        try {
            port?.postMessage({ t: 'get:apps', id: PROBE_ID });
        } catch {
            // Port wasn't usable — onDisconnect will follow.
        }
    }

    // Reject any outstanding requests so the panel doesn't hang.
    function rejectPending() {
        for (const [, slot] of pending) slot.reject(new Error('disconnected'));
        pending.clear();
    }

    let ticks = 0;
    setInterval(() => {
        ticks++;
        if (!port) open();
        else if (status.value !== 'connected' || ticks % HEARTBEAT_TICKS === 0) probe();
    }, TICK_MS);

    open();

    return {
        status,
        request<T>(req: PanelRequestInput): Promise<T> {
            return new Promise<T>((resolve, reject) => {
                if (!port) {
                    reject(new Error('not connected'));
                    return;
                }
                const id = nextRequestId++;
                pending.set(id, {
                    resolve: v => resolve(v as T),
                    reject,
                });
                try {
                    port.postMessage({ ...req, id });
                } catch (err) {
                    pending.delete(id);
                    reject(err as Error);
                }
            });
        },
        onEvent(listener) {
            eventListeners.add(listener);
            return () => { eventListeners.delete(listener); };
        },
        reconnect() {
            // Allow forcing a reconnect from any state. If a stale port
            // is still around, tear it down first so the new open()
            // sees `port === null`.
            if (port) {
                try { port.disconnect(); } catch { /* noop */ }
                port = null;
                rejectPending();
            }
            open();
        },
    };
}
