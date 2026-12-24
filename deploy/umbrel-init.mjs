// First-run setup for the Umbrel package. Safe to run on every start:
// secrets are created once and reused; only rendered config is rewritten.
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from "node:fs";

const { WEB_HOST, MATRIX_HOST, DATA_DIR = "/data", EDGE_TEMPLATE = "/app/deploy/edge.conf", BACKUP_SCRIPT = "/app/deploy/umbrel-backup.sh" } = process.env;
const HOST = /^[a-z0-9][a-z0-9.-]+\.[a-z]+$/;
if (!HOST.test(WEB_HOST ?? "") || !HOST.test(MATRIX_HOST ?? "") || WEB_HOST === MATRIX_HOST)
  throw new Error("WEB_HOST and MATRIX_HOST must be two different lowercase host names");

const isRoot = process.getuid?.() === 0;
function dir(name, uid, mode) {
  const path = `${DATA_DIR}/${name}`;
  mkdirSync(path, { recursive: true });
  chmodSync(path, mode);
  if (isRoot) chownSync(path, uid, uid);
  return path;
}
function file(path, content, uid, mode) {
  rmSync(path, { force: true });
  writeFileSync(path, content, { mode });
  chmodSync(path, mode);
  if (isRoot) chownSync(path, uid, uid);
}

const secretsDir = dir("secrets", 0, 0o700);
const secretsFile = `${secretsDir}/secrets.json`;
if (!existsSync(secretsFile)) {
  // Never invent new secrets over an existing database: they would not match.
  if (existsSync(`${DATA_DIR}/postgres/PG_VERSION`))
    throw new Error("Database exists but secrets.json is missing: restore it from backup");
  const key = () => randomBytes(32).toString("hex");
  file(secretsFile, JSON.stringify({ pg: key(), synapse: key(), health: key(), registration: key(), macaroon: key(), form: key() }), 0, 0o600);
}
const s = JSON.parse(readFileSync(secretsFile, "utf8"));
// Added in 0.5.0. Phones subscribe to this key, so it must stay the same.
if (!s.vapid) {
  const { x, y, d } = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);
  s.vapid = { publicKey: point.toString("base64url"), privateKey: d };
  file(`${secretsFile}.new`, JSON.stringify(s), 0, 0o600);
  renameSync(`${secretsFile}.new`, secretsFile);
}

// postgres:17-alpine runs as uid 70, synapse as 991, the web image as 1000.
dir("postgres", 70, 0o700);
const pg = dir("pg", 70, 0o500);
file(`${pg}/password`, s.pg, 70, 0o400);
// Applied on every start (idempotent), so existing installs get it too.
file(`${pg}/invites.sql`, `CREATE TABLE IF NOT EXISTS invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  used_by text
);
CREATE TABLE IF NOT EXISTS calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  day date NOT NULL,
  at time,
  repeats text NOT NULL DEFAULT 'never',
  notes text NOT NULL DEFAULT '',
  created_by text NOT NULL
);
CREATE TABLE IF NOT EXISTS games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  first text NOT NULL,
  second text NOT NULL,
  moves int[] NOT NULL DEFAULT '{}',
  over boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Lets COVE itself notify a phone ("your turn"). Chat alerts go via Synapse.
CREATE TABLE IF NOT EXISTS phones (
  pushkey text PRIMARY KEY,
  username text NOT NULL,
  device text NOT NULL,
  subscription jsonb NOT NULL,
  seen_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON invites, calendar_events, games, phones TO health;
`, 70, 0o400);
// The backup container uses the stock postgres image, so hand it the script.
file(`${dir("backup", 0, 0o700)}/umbrel-backup.sh`, readFileSync(BACKUP_SCRIPT, "utf8"), 0, 0o500);
const pgInit = dir("pg-init", 70, 0o500);
file(`${pgInit}/01-cove.sql`, `CREATE ROLE homeserver LOGIN PASSWORD '${s.synapse}';
CREATE DATABASE synapse OWNER homeserver ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0;
REVOKE CONNECT ON DATABASE synapse FROM PUBLIC;
GRANT CONNECT ON DATABASE synapse TO homeserver;
CREATE ROLE health LOGIN PASSWORD '${s.health}';
CREATE DATABASE cove;
REVOKE CONNECT ON DATABASE cove FROM PUBLIC;
GRANT CONNECT ON DATABASE cove TO health;
`, 70, 0o400);

const web = dir("web", 1000, 0o500);
file(`${web}/registration-secret`, s.registration, 1000, 0o400);
file(`${web}/database-url`, `postgresql://health:${s.health}@cove-postgres:5432/cove`, 1000, 0o400);

file(`${web}/vapid.json`, JSON.stringify({ subject: `https://${WEB_HOST}`, ...s.vapid }), 1000, 0o400);

const synapse = dir("synapse", 991, 0o700);
file(`${synapse}/homeserver.yaml`, `server_name: '${MATRIX_HOST}'
public_baseurl: 'https://${MATRIX_HOST}/'
report_stats: false
listeners:
  - port: 8008
    type: http
    tls: false
    x_forwarded: false
    resources:
      - names: [client]
        compress: false
database:
  name: psycopg2
  args:
    host: cove-postgres
    database: synapse
    user: homeserver
    password: '${s.synapse}'
    cp_min: 2
    cp_max: 10
registration_shared_secret: '${s.registration}'
macaroon_secret_key: '${s.macaroon}'
form_secret: '${s.form}'
signing_key_path: /data/server.signing.key
media_store_path: /data/media_store
enable_registration: false
federation_domain_whitelist: []
trusted_key_servers: []
allow_public_rooms_without_auth: false
allow_public_rooms_over_federation: false
allow_guest_access: false
url_preview_enabled: false
# Lets Synapse reach COVE's own push gateway, whose Docker address varies. Only
# the web server can register pushers; the edge blocks everyone else.
ip_range_whitelist: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16']
encryption_enabled_by_default_for_room_type: all
# Everyone here is family, so anyone signed in can find anyone else by name.
user_directory: {enabled: true, search_all_users: true}
password_config:
  enabled: true
  policy:
    enabled: true
    minimum_length: 16
rc_login:
  address: {per_second: 0.1, burst_count: 8}
  account: {per_second: 0.03, burst_count: 4}
`, 991, 0o400);

// Unique upstream names: "web" and "synapse" could collide on Umbrel's shared network.
const edge = readFileSync(EDGE_TEMPLATE, "utf8")
  .replaceAll("WEB_HOST", WEB_HOST)
  .replaceAll("MATRIX_HOST", MATRIX_HOST)
  .replaceAll("http://web:3000", "http://cove-web:3000")
  .replaceAll("http://synapse:8008", "http://cove-synapse:8008");
const info = `server {
 listen 8082;
 location / {default_type text/plain; return 200 'COVE is running. Open https://${WEB_HOST}\\n';}
}
`;
file(`${dir("edge", 0, 0o755)}/default.conf`, edge + info, 0, 0o444);
console.log("COVE setup complete");
