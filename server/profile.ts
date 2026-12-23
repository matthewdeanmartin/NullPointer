import { homedir } from "node:os";
import { join } from "node:path";

/** Where the questions live. Every way of running NullPointer shares it. */
export const profile = () =>
  process.env["NULLPOINTER_HOME"] || join(homedir(), ".nullpointer");
