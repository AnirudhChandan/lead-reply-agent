-- Team replies need a new role and voice notes need a flag. SQLite can't change a CHECK, so the table is rebuilt.
CREATE TABLE messages_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL REFERENCES leads(id),
  msg_id TEXT UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('lead', 'agent', 'team')),
  text TEXT NOT NULL,
  voice INTEGER NOT NULL DEFAULT 0,
  reply_to TEXT,
  created_at INTEGER NOT NULL
);
INSERT INTO messages_new (id, lead_id, msg_id, role, text, reply_to, created_at)
  SELECT id, lead_id, msg_id, role, text, reply_to, created_at FROM messages;
DROP TABLE messages;
ALTER TABLE messages_new RENAME TO messages;
CREATE INDEX messages_by_lead ON messages(lead_id, id);

-- token: a secret only the lead's own browser knows; in this public demo it is what lets you reply as the team.
-- note: the handoff note the model writes for the salesperson.
ALTER TABLE leads ADD COLUMN token TEXT;
ALTER TABLE leads ADD COLUMN note TEXT;
