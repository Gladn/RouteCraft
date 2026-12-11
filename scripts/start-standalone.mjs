import { dirname, join, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const portArgument = process.argv.find((argument) => argument.startsWith("--port="));
process.env.PORT ??= portArgument?.slice("--port=".length) || "3000";
process.env.HOSTNAME = process.env.ROUTECRAFT_TEST_HOST ?? "127.0.0.1";
await import(pathToFileURL(join(projectRoot, ".next", "standalone", "server.js")).href);
