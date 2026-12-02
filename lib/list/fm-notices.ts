/** What the page says after the Kroger connect flow sends the person back (the `fm` query value), named for the household's store. */
export function fmNotices(name: string): Record<"connected" | "denied" | "failed" | "disconnectFailed", string> {
  return {
    connected: `${name} is connected.`,
    denied: `${name} wasn’t connected.`,
    failed: "That didn’t work. Try connecting again.",
    disconnectFailed: "That didn’t disconnect. Try again.",
  };
}
