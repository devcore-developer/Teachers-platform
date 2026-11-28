/**
 * Bun-test preload: neutralize the `server-only` guard package.
 *
 * The app's media/storage layer (and any RSC-only module) imports
 * `server-only`, which throws outside a React Server Component context.
 * Next.js resolves it via the `react-server` condition; bare `bun test`
 * does not, so the guard's throwing entrypoint would break suites that
 * legitimately exercise those services at the data layer.
 *
 * This preload stubs `server-only` to a no-op FOR BUN TEST RUNS ONLY
 * (wired through bunfig.toml [test].preload) — the production build and
 * dev server keep the real guard untouched.
 */
import { mock } from "bun:test";

mock.module("server-only", () => ({}));