// Only what we use from web-push 4.0.0 (ESM, named exports).
declare module 'web-push' {
  export class WebPushError extends Error {
    statusCode: number;
  }
  export function sendNotification(
    sub: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
    options: {
      TTL: number;
      urgency?: 'very-low' | 'low' | 'normal' | 'high';
      timeout?: number;
      vapidDetails: { subject: string; publicKey: string; privateKey: string };
    },
  ): Promise<{ statusCode: number }>;
}
