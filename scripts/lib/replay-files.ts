/** Node-only ReplayStore: one JSON file per request hash in a folder (tests/fixtures/ai/). */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { Recording, ReplayStore } from "../../src/ai/replay";

export class FileReplayStore implements ReplayStore {
  constructor(readonly dir: string) {}
  get(hash: string): Recording | null {
    const p = join(this.dir, `${hash}.json`);
    return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as Recording) : null;
  }
  put(hash: string, rec: Recording): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, `${hash}.json`), JSON.stringify(rec, null, 2) + "\n");
  }
}
