// A process starts in one mode. Switching requires draining and stopping it.
export function isReadOnly() {
  const value = process.env.CAMPAIGNREPO_READ_ONLY;
  if (value !== undefined && value !== "0" && value !== "1") {
    throw new Error("Invalid CAMPAIGNREPO_READ_ONLY setting.");
  }
  return value === "1";
}
