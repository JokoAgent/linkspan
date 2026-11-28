import type { EventEmitter } from "node:events";
import type { Connector, ConnectorConfig, ConnectorOptions, LocaltunnelConfig } from "@jokoagent/linkspan-connector-runtime";
import { boundedText, invalid, publicOrigin, startWithLifecycle } from "@jokoagent/linkspan-connector-runtime/runtime";
interface Tunnel extends EventEmitter { readonly url: string; close(): void }
export async function start(input: ConnectorConfig, options: ConnectorOptions): Promise<Connector> {
  if (input.provider !== "localtunnel") invalid("The localtunnel adapter requires localtunnel configuration.");
  const config = input as LocaltunnelConfig;
  if (config.host !== undefined) publicOrigin(config.host);
  if (config.subdomain !== undefined && !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(config.subdomain)) invalid("The requested localtunnel name is invalid.");
  return startWithLifecycle(config, options, "http", async (bridge, signal) => {
    const packageName = "./client.cjs";
    const sdk = await import(packageName) as { default: (options: object, callback: (error?: Error) => void) => Tunnel };
    signal.throwIfAborted();
    let tunnel!: Tunnel;
    const opened = new Promise<void>((resolve, reject) => {
      tunnel = sdk.default({ port: bridge.port, local_host: bridge.host, local_https: false, ...(config.host === undefined ? {} : { host: config.host }), ...(config.subdomain === undefined ? {} : { subdomain: config.subdomain }) }, error => error ? reject(error) : resolve());
    });
    const closeConfirmed = new Promise<void>(resolve => tunnel.once("close", resolve));
    const disconnected = new Promise<never>((_, reject) => {
      tunnel.on("error", () => reject(new Error("The public localtunnel carrier disconnected.")));
    });
    const closed = Promise.race([closeConfirmed, disconnected]);
    void closed.catch(() => {});
    const cancel = (): void => tunnel.close();
    signal.addEventListener("abort", cancel, { once: true });
    void closeConfirmed.then(() => signal.removeEventListener("abort", cancel));
    try { if (signal.aborted) cancel(); await opened; signal.throwIfAborted(); publicOrigin(tunnel.url); }
    catch (error) { tunnel.close(); throw error; }
    return { publicOrigin: tunnel.url, resource: { provider: "localtunnel", requestId: options.requestId, id: tunnel.url, createdByHost: true }, closed,
      async close() { tunnel.close(); await closeConfirmed; } };
  });
}
