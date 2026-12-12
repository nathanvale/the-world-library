const mcpKey = process.env.WORLD_LIBRARY_MCP_KEY?.trim() ?? "";
if (mcpKey.length === 0) {
  console.error("WORLD_LIBRARY_MCP_KEY is not set for the books agent");
  process.exit(1);
}

const keptNames = [
  "HOME",
  "PATH",
  "TERM",
  "USER",
  "LANG",
  "TMPDIR",
  "SHELL",
  "CLAUDE_CONFIG_DIR",
];
const env: Record<string, string> = { WORLD_LIBRARY_MCP_KEY: mcpKey };
for (const name of keptNames) {
  const value = process.env[name];
  if (value !== undefined) env[name] = value;
}

const claude = Bun.which("claude");
if (claude === null) {
  process.stderr.write(
    "claude is not on PATH: install Claude Code on the machine that runs books-web\n",
  );
  process.exit(1);
}

const agent = Bun.spawn([claude, ...process.argv.slice(2)], {
  env,
  stdio: ["inherit", "inherit", "inherit"],
});
process.exit(await agent.exited);
