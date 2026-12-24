# Changelog

All notable changes to packages in this repo are documented here.

## [Unreleased]

## [0.0.1] - 2026-12-24

### Changed

- **Breaking:** `@sigx/devtools` now requires SignalX 1.0: its peer
  dependencies are `@sigx/reactivity` and `@sigx/runtime-core` `^1.0.0`.
- Built with TypeScript 7.
- `@sigx/devtools`: stores are now discovered automatically through the core
  inspection registry (`@sigx/runtime-core/inspect`, core 0.5.0) instead of
  duck-typing per-store handles — the `stores` option is replaced by
  `includeStores` (default `true`), and stores created after the plugin
  installs are observed too. (#6)

### Fixed

- `sigx-devtools-extension`: the panel recovers when Chrome stops the MV3
  service worker, without a page reload. It keeps the worker alive with a
  heartbeat while open, reconnects by itself, and no longer waits for the
  page's one-time `hello` before showing **Connected**. (#1)

### Added

- `packages/example`: a small SigX app for exercising the panel
  (`pnpm dev:example`). (#1)
- `store:event` wire event — store custom events (`defineEvents`) are now
  forwarded to the panel. Additive to protocol v1. (#6)
- Initial extraction from `signalxjs/core` to its own repo.
- `@sigx/devtools` page-side plugin: component tree, reactivity registry, store + router observers, postMessage and WebSocket transports, configurable throttling, reactivity opt-out.
- `sigx-devtools-extension`: Chrome/Edge MV3 extension with component tree, props inspector, per-component reactives view, activity timeline.
- `sigx-devtools-inspector`: Node CLI + standalone panel for non-browser hosts (Lynx, terminal, Node).
- Browse signal/computed values via `get:reactive-value`, with auto-refresh on update.

[Unreleased]: https://github.com/signalxjs/devtools/compare/v0.0.1...HEAD
[0.0.1]: https://github.com/signalxjs/devtools/releases/tag/v0.0.1
