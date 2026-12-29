import { createHash } from "node:crypto";

export function stateHash(snapshot) {
  return createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
}
