// SPDX-License-Identifier: MIT
// Copyright 2026 Pier Carlo Cadoppi
//
// The smallest bb a plugin can be loaded into: settings with a 0600-file stand-in
// for secrets, kv rows, http routes, the rpc registry and a realtime sink. It is
// a test double, and it is deliberately not a simulator: it does what the suite
// asserts and nothing else.

export interface FakeBb {
  rpcCalls: Array<{ pluginId: string; method: string; input: unknown }>;
  seenLines: string[];
  bb: any;
  kv: Map<string, unknown>;
  routes: Map<string, { method: string; path: string; handler: any; opts: any }>;
  rpc: Map<string, any>;
  contracts: Map<string, any>;
  settings: Record<string, unknown>;
  published: Array<{ event: string; payload: unknown }>;
}

export interface FakeBbExtra { rpcCalls: unknown[]; seenLines: string[] }

export function fakeBb(seed: Record<string, unknown> = {}): FakeBb {
  const kv = new Map<string, unknown>();
  const routes = new Map<string, { method: string; path: string; handler: any; opts: any }>();
  const rpc = new Map<string, any>();
  const contracts = new Map<string, any>();
  const settings: Record<string, unknown> = { ...seed };
  // The fake's own push.send: the suite sets callRpc to a stub, or leaves it
  // answering the way a healthy Push plugin would.
  const callRpc = new Map<string, (input: unknown) => Promise<any>>();
  const published: Array<{ event: string; payload: unknown }> = [];
  const rpcCalls: Array<{ pluginId: string; method: string; input: unknown }> = [];
  const seenLines: string[] = [];
  const clone = (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  const bb = {
    storage: {
      kv: {
        get: async (key: string) => clone(kv.get(key)),
        set: async (key: string, value: unknown) => {
          kv.set(key, clone(value));
        },
        delete: async (key: string) => {
          kv.delete(key);
        },
        list: async (prefix = "") => [...kv.keys()].filter((key) => key.startsWith(prefix)).sort(),
      },
    },
    settings: {
      define: (descriptors: Record<string, any>) => ({
        get: async () => {
          const values: Record<string, unknown> = {};
          for (const [name, descriptor] of Object.entries(descriptors)) {
            values[name] = name in settings ? settings[name] : descriptor.default;
          }
          return values;
        },
        experimental_set: async (next: Record<string, unknown>) => {
          for (const [name, value] of Object.entries(next)) {
            if (value === null) delete settings[name];
            else settings[name] = value;
          }
          return settings;
        },
        onChange: () => {},
      }),
    },
    http: {
      route: (method: string, path: string, handler: any, opts: any = {}) => {
        routes.set(method + " " + path, { method, path, handler, opts });
      },
    },
    rpc: {
      register: (contract: any, handlers: Record<string, any>) => {
        for (const [method, handler] of Object.entries(handlers)) {
          rpc.set(method, handler);
          contracts.set(method, contract[method]);
        }
      },
    },
    realtime: {
      publish: (event: string, payload: unknown) => {
        published.push({ event, payload });
      },
    },
    onDispose: () => {},
    loopbackBaseUrl: "http://127.0.0.1:38886",
    log: { debug: (line: string) => seenLines.push(line), info: (line: string) => seenLines.push(line), warn: (line: string) => seenLines.push(line), error: (line: string) => seenLines.push(line) },
    sdk: {
      plugins: {
        callRpc: async (args: { pluginId: string; method: string; input: unknown }) => {
          rpcCalls.push(args);
          const handler = callRpc.get(args.method) ?? rpc.get(args.method);
          if (handler === undefined) throw new Error("no such method: " + args.method);
          return handler(args.input);
        },
      },
    },
  };
  return { bb, kv, routes, rpc, contracts, settings, published, rpcCalls, seenLines };
}
