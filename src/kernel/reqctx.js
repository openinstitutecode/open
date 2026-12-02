import { AsyncLocalStorage } from 'node:async_hooks';

/** Per-request context (correlation id, trace, deadline) carried through async work without passing it around (PRO-B5-API-005/006/021). */
const als = new AsyncLocalStorage();
export const runWithRequest = (store, fn) => als.run(store, fn);
export const currentRequest = () => als.getStore() || null;
