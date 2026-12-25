import { writeSync } from "node:fs";
import type { Output } from "../core/ports.ts";

/**
 * Writes synchronously to file descriptor 1 so each check step's line appears before the next
 * blocking tool starts. Callers must not touch `process.stdout` beforehand, because Node then
 * marks fd 1 non-blocking on pipes and `writeSync` stops at the pipe buffer size.
 */
export const nodeOutput: Output = {
  write(text) {
    const buffer = Buffer.from(text, "utf8");
    let offset = 0;
    while (offset < buffer.length) {
      offset += writeSync(1, buffer, offset, buffer.length - offset);
    }
  },
};
