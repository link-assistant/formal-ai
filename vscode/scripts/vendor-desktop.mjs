import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export function copyDesktopVendorResources(source, destination) {
  mkdirSync(destination, { recursive: true });
  for (const resource of [
    "tool-router.cjs",
    "confinement.cjs",
    "tool-router-confinement.lino",
    "memory-sync.cjs",
    "shared-memory.cjs",
  ]) {
    copyFileSync(join(source, resource), join(destination, resource));
  }
}
