import { NextRequest, NextResponse } from "next/server";
import { sendNotification } from "web-push";
import { parseNotification } from "@/push-protocol";
import { vapid } from "@/vapid";

/**
 * Matrix push gateway: Synapse calls this over the private network and it
 * forwards to the phone's push service (Apple, Google, Mozilla). The public
 * edge blocks this path. Only an unread count is sent, encrypted to the phone;
 * never a message, sender or chat name.
 */
export async function POST(req: NextRequest) {
  const keys = vapid();
  if (!keys) return NextResponse.json({}, { status: 503 });
  let parsed;
  try {
    parsed = parseNotification(await req.json());
  } catch {
    return NextResponse.json({}, { status: 400 });
  }
  const rejected: string[] = [];
  let retry = false;
  await Promise.all(
    parsed.targets.map(async ({ pushkey, subscription }) => {
      if (!subscription) return rejected.push(pushkey);
      try {
        await sendNotification(subscription, JSON.stringify({ unread: parsed.unread }), {
          vapidDetails: keys,
          TTL: 24 * 60 * 60,
          urgency: "high",
          timeout: 10000,
        });
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        // Gone for good: tell Synapse to forget this phone. A server or network
        // problem is worth retrying; Synapse backs off by itself.
        if (status === 404 || status === 410) rejected.push(pushkey);
        else if (!status || status === 429 || status >= 500) retry = true;
        // The push service's reply never contains message content.
        if (!rejected.includes(pushkey)) console.error("Push not delivered:", status ?? "network");
      }
    }),
  );
  if (retry) return NextResponse.json({}, { status: 502 });
  return NextResponse.json({ rejected });
}
