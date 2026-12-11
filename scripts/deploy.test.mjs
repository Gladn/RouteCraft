import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("deployment worker lifecycle", () => {
  it("arms worker restoration before stopping it and disarms only after a successful restart", async () => {
    const script = await readFile(new URL("./deploy.sh", import.meta.url), "utf8");
    const detect = script.indexOf("worker_was_running=0");
    const arm = script.indexOf("trap restore_worker EXIT");
    const stop = script.indexOf('"${COMPOSE[@]}" stop map-worker');
    const restart = script.lastIndexOf('"${COMPOSE[@]}" up -d map-worker');
    const disarm = script.indexOf("trap - EXIT", restart);

    expect(detect).toBeGreaterThan(-1);
    expect(arm).toBeGreaterThan(detect);
    expect(stop).toBeGreaterThan(arm);
    expect(restart).toBeGreaterThan(stop);
    expect(disarm).toBeGreaterThan(restart);
    expect(script).toContain('if [ "$worker_was_running" -eq 1 ]');
  });
});
