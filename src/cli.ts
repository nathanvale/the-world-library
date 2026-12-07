import { runProcess } from "agent-cli-kernel";
import { createLibraryCli } from "./commands.ts";

if (import.meta.main) {
  const { contract, setup } = createLibraryCli({ env: process.env });
  await runProcess(contract, setup)(process.argv.slice(2));
}
