import test from "node:test";
import assert from "node:assert/strict";
import { createTailcatApi } from "../dist/common.js";
import { createTailcatRuntimeFromRpc } from "@jokoagent/linkspan-tailcat-runtime";

test("tailcat validates trusted material without loading the optional runtime", async () => {
  let loads = 0;
  const api = createTailcatApi(async () => { loads++; throw new Error("unavailable"); });
  await assert.rejects(api.connectTailcat({ address: "tcSECRET", expectedEndpointId: "forged", port: 80, expectedPublicKey: "missing" }),error => error.code === "invalid_argument");
  assert.equal(loads,0);
});

test("abort, stop and retry acknowledge the same listener before retiring its helper", async () => {
  const controller = new AbortController();
  const acknowledgements = [Promise.withResolvers(), Promise.withResolvers()];
  const exit = Promise.withResolvers();
  const handles = [];
  let disposals = 0;
  const runtime = createTailcatRuntimeFromRpc(async (method, args) => {
    if (method === "listen") return { handle: "7", port: 4318, address: "tcPrivate", endpointId: "test" };
    assert.equal(method, "closeListener");
    handles.push(args.handle);
    return acknowledgements[handles.length - 1].promise;
  });
  const api = createTailcatApi(async () => ({ ...runtime, dispose() { disposals++; return exit.promise; } }));
  const listener = await api.listenTailcat({ identity: { publicKey: `ed25519:${"1".repeat(64)}` },
    allowedClients: [], allowPrivateAddressPairing: true, signal: controller.signal });
  controller.abort();
  const first = listener.close();
  assert.equal(first, listener.close());
  assert.equal(disposals, 0);
  acknowledgements[0].reject(new Error("helper unavailable"));
  await assert.rejects(first, /helper unavailable/);
  assert.equal(disposals, 0);
  const retry = listener.close();
  assert.deepEqual(handles, ["7", "7"]);
  acknowledgements[1].resolve();
  let stopped = false;
  void retry.then(() => { stopped = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(disposals, 1);
  assert.equal(stopped, false);
  exit.resolve();
  await retry;
  await listener.close();
  assert.deepEqual(handles, ["7", "7"]);
});
test("tailcat listeners require explicit client admission and never implicitly enable a public allow-all", async () => {
  let loads = 0;
  const api = createTailcatApi(async () => { loads++; throw new Error("unavailable"); });
  await assert.rejects(api.listenTailcat({ identity: { publicKey: `ed25519:${"1".repeat(64)}` }, allowedClients: [] }),error => error.code === "invalid_argument");
  assert.equal(loads,0);
});
