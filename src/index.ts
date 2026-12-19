import { loadConfig } from "./config.js";
import { createGateway } from "./gateway.js";
import { createMockUpstream } from "./mock-upstream.js";

async function main(): Promise<void> {
  const config = loadConfig();
  let effectiveUpstreamUrl = config.upstreamUrl;
  let mockHandle: ReturnType<typeof createMockUpstream> | null = null;

  if (config.mockUpstream) {
    mockHandle = createMockUpstream(false);
    const upstreamAddress = await mockHandle.app.listen({
      port: 0,
      host: "127.0.0.1",
    });
    effectiveUpstreamUrl = upstreamAddress;
    console.log(`[mock-upstream] ativo em ${effectiveUpstreamUrl}`);
  }

  const gateway = createGateway(
    { ...config, upstreamUrl: effectiveUpstreamUrl },
    { logger: false },
  );

  const address = await gateway.app.listen({
    port: config.port,
    host: config.host,
  });

  console.log(`[sentinel-api-gateway] escutando em ${address}`);
  console.log(`[sentinel-api-gateway] painel status: ${address}/`);
  console.log(`[sentinel-api-gateway] upstream: ${effectiveUpstreamUrl}`);

  const shutdown = async () => {
    await gateway.app.close();
    if (mockHandle) {
      await mockHandle.app.close();
    }
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Falha ao iniciar sentinel-api-gateway:", err);
  process.exit(1);
});
