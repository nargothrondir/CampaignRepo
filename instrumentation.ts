export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.CAMPAIGNREPO_DB !== ":memory:") {
    const { startRecovery } = await import("./lib/recovery");
    await startRecovery();
  }
}
