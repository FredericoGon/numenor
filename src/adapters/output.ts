import { writeSync } from "node:fs";
import type { Output } from "../core/ports.ts";

/** How long to wait before writing again when a non-blocking pipe is full. */
const RETRY_WAIT_MS = 5;

function errorCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

function waitBriefly(): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RETRY_WAIT_MS);
}

/**
 * Writes synchronously to file descriptor `fd`, so each check step's line appears before the
 * next blocking tool starts. Callers must not touch `process.stdout` beforehand, because Node then
 * marks fd 1 non-blocking on pipes.
 *
 * - When the descriptor is non-blocking and its pipe is full (`EAGAIN`), it waits briefly and
 *   writes the rest, so no output is lost to a slow reader.
 * - When the reader has gone (`EPIPE`, for example `numenor check | head -1`), it stops printing
 *   and ignores later writes, so the check still finishes, with its own exit code and log.
 */
export function createNodeOutput(fd: number): Output {
  let readerGone = false;
  return {
    write(text) {
      if (readerGone) return;
      const buffer = Buffer.from(text, "utf8");
      let offset = 0;
      while (offset < buffer.length) {
        try {
          offset += writeSync(fd, buffer, offset, buffer.length - offset);
        } catch (error) {
          const code = errorCode(error);
          if (code === "EAGAIN") {
            waitBriefly();
          } else if (code === "EPIPE") {
            readerGone = true;
            return;
          } else {
            throw error;
          }
        }
      }
    },
  };
}

/** Standard output, written synchronously; see `createNodeOutput`. */
export const nodeOutput: Output = createNodeOutput(1);
