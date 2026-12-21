export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.CAMPAIGNREPO_DB === ":memory:" && !process.env.CAMPAIGNREPO_READ_ONLY) return;
  try {
    const { startRecovery } = await import("./lib/recovery");
    await startRecovery();
  } catch (error) {
    // Standalone Next may keep listening after a rejected instrumentation hook.
    const fenced = error instanceof Error && error.message === "Writer fenced for maintenance.";
    console.error(JSON.stringify({ event: fenced ? "startup.writer_fenced" : "startup.recovery_failed" }));
    process.exit(1);
  }
}
