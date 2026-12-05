// Показывает фактический набор инструментов MCP ЮKassa для профиля.
// Запуск: bun run mcp:tools dvizh
import '../src/config/load-env-file';
import { resolve } from 'node:path';
import { loadProfiles } from '../src/profiles/profiles.service';
import { YooKassaMcpService } from '../src/yookassa/yookassa-mcp.service';

async function main() {
  const profileId = process.argv[2] ?? 'dvizh';
  const profile = loadProfiles(resolve('profiles')).get(profileId);
  if (!profile) throw new Error(`Профиль ${profileId} не найден`);
  const mcp = new YooKassaMcpService();
  try {
    for (const tool of await mcp.listTools(profile))
      console.log(`${tool.name}\n  ${tool.description ?? ''}\n  ${JSON.stringify(tool.inputSchema)}\n`);
  } finally {
    await mcp.onModuleDestroy();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
