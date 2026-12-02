CREATE TABLE relay_rooms (
  code TEXT PRIMARY KEY,
  instance TEXT NOT NULL UNIQUE,
  host_hash TEXT NOT NULL,
  host_seen INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX relay_rooms_expiry ON relay_rooms(host_seen);
--> statement-breakpoint
CREATE TABLE relay_members (
  instance TEXT NOT NULL REFERENCES relay_rooms(instance) ON DELETE CASCADE,
  id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  admission TEXT NOT NULL,
  seen INTEGER NOT NULL,
  closed INTEGER,
  last_batch INTEGER NOT NULL DEFAULT 0,
  rate_second INTEGER NOT NULL DEFAULT 0,
  rate_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (instance, id)
);
--> statement-breakpoint
CREATE TABLE relay_packets (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  instance TEXT NOT NULL,
  destination TEXT NOT NULL,
  source TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT,
  FOREIGN KEY (instance, destination) REFERENCES relay_members(instance, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX relay_inbox ON relay_packets(instance, destination, seq);
