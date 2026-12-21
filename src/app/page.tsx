import Inbox from "./inbox";
export const dynamic = "force-dynamic";
export default function Home() {
  return (
    <Inbox
      live={!!(process.env.COVE_ORIGIN || process.env.SYNAPSE_URL)}
      matrixServerName={process.env.SYNAPSE_SERVER_NAME ?? ""}
    />
  );
}
