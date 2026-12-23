import fastify from "fastify";
import files from "@fastify/static";
import { resolve } from "node:path";
const app = fastify();
await app.register(files, {
  root: resolve("dist/pages"),
  prefix: "/NullPointer/",
});
const url = await app.listen({
  host: "127.0.0.1",
  port: Number(process.env["PORT"] ?? 4318),
});
console.log(url + "/NullPointer/");
