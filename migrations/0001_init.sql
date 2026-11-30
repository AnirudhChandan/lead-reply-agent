CREATE TABLE leads (
  id TEXT PRIMARY KEY,
  name TEXT, need TEXT, budget TEXT, timeline TEXT, location TEXT, call_time TEXT,
  language TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'handoff')),
  handoff_reason TEXT,
  nudged_at INTEGER,
  created_at INTEGER NOT NULL
);

-- msg_id is the channel's delivery id; UNIQUE is what makes a retried delivery a no-op.
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL REFERENCES leads(id),
  msg_id TEXT UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('lead', 'agent')),
  text TEXT NOT NULL,
  reply_to TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX messages_by_lead ON messages(lead_id, id);

CREATE TABLE turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL,
  msg_id TEXT,
  path TEXT NOT NULL,
  saw TEXT NOT NULL,
  decided TEXT NOT NULL,
  sent TEXT,
  ms INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX turns_by_lead ON turns(lead_id, id);

-- slot PRIMARY KEY stops double booking; lead_id UNIQUE keeps one call per lead.
CREATE TABLE bookings (
  slot TEXT PRIMARY KEY,
  lead_id TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
