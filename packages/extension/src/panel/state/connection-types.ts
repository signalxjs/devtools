/**
 * The contract the shared panel components need from a connection. The
 * extension (chrome.runtime port) and the inspector (WebSocket) each
 * implement it; it lives apart so neither build pulls in the other's.
 */

import type { PageEvent, PanelRequestInput } from '@sigx/devtools';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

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
