import { commands } from "./commands.ts";
import { contractFor, runProcess } from "agent-cli-kernel";

const contract = contractFor({
  cli: "the-world-library",
  commands,
  installedAddons: [],
});

await runProcess(contract)(process.argv.slice(2));
