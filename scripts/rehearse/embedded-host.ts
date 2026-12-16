// Starts the server the way a program that embeds Galley does: startServer
// from the server package's public entry, in hosted mode, so a rehearsal can
// pass ServerOptions the command line can't. scripts/rehearse/embedded.mjs
// starts it in place of `galley serve`, through the same harness, so it says
// what that waits for ("Press Ctrl+C to stop.") once serving and stops the
// same way. Notices and the server's log go to stderr, as `galley serve`'s do.
// An option a rehearsal needs that the command line lacks goes in `options`.
//
//   node --import tsx scripts/rehearse/embedded-host.ts --host 127.0.0.1 --port 4400
import { parseArgs } from "node:util";
import { stamped, startServer, StartupError, type RunningServer, type ServerOptions } from "../../packages/server/src/index.ts";

const { values } = parseArgs({ options: { host: { type: "string" }, port: { type: "string" } } });
const port = Number(values.port);

if (!values.host || !Number.isInteger(port) || port < 1 || port > 65535) {
  process.stderr.write("Say where to listen: --host <address> --port <port>.\n");
  process.exit(2);
}

const options: ServerOptions = {
  mode: "hosted",
  host: values.host,
  port,
  env: process.env,
  notice: (line) => process.stderr.write(`${stamped(`! ${line}`)}\n`),
  log: (line) => process.stderr.write(`${stamped(line)}\n`),
};
let server: RunningServer;

try {
  server = await startServer(options);
} catch (error) {
  if (!(error instanceof StartupError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}
process.stdout.write("Press Ctrl+C to stop.\n");

const stopped = new Promise<void>((resolve) => {
  const stop = () => {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    // A second signal while stopping means now.
    process.once("SIGINT", () => process.exit(130));
    process.once("SIGTERM", () => process.exit(143));
    resolve();
  };

  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
});
// Another server took the data folder: this one has said why and writes nothing more to it.
const displaced = await Promise.race([stopped.then(() => false), server.displaced?.then(() => true) ?? new Promise<boolean>(() => undefined)]);

await server.close();
// Pipes are asynchronous on macOS: what was written goes out before the process ends.
process.stdout.write("", () => process.stderr.write("", () => process.exit(displaced ? 1 : 0)));
