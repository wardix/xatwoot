import db from "./client.ts";

async function migrate() {
  console.log("🚀 Running migrations...");

  // Enable extensions
  await db.unsafe(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
  await db.unsafe(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);

  // accounts table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS accounts (
      id BIGSERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255) NOT NULL UNIQUE,
      phone_number VARCHAR(50),
      domain VARCHAR(255),
      support_email VARCHAR(255),
      locale VARCHAR(10) DEFAULT 'en',
      settings JSONB DEFAULT '{}',
      branding JSONB DEFAULT '{}',
      limits JSONB DEFAULT '{"conversations": 1000}',
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_accounts_email ON accounts(email)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_accounts_domain ON accounts(domain)`);
  console.log("✅ accounts table ready");

  // users table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      email VARCHAR(255) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      name VARCHAR(255),
      role VARCHAR(20) DEFAULT 'agent' CHECK (role IN ('admin', 'agent', 'viewer')),
      availability VARCHAR(10) DEFAULT 'offline' CHECK (availability IN ('online', 'away', 'offline')),
      otp_secret VARCHAR(255),
      provider VARCHAR(50),
      uid VARCHAR(255),
      pubsub_token VARCHAR(255),
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_users_account ON users(account_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)`);
  console.log("✅ users table ready");

  // inboxes table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS inboxes (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      channel_type VARCHAR(50) CHECK (channel_type IN ('web_widget','email','whatsapp','meta_whatsapp','instagram','facebook','telegram')),
      integration_config JSONB DEFAULT '{}',
      enabled BOOLEAN DEFAULT true,
      greeting_enabled BOOLEAN DEFAULT false,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_inboxes_account ON inboxes(account_id)`);
  console.log("✅ inboxes table ready");

  // contacts table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS contacts (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      name VARCHAR(255),
      email VARCHAR(255),
      phone_number VARCHAR(50),
      avatar_url TEXT,
      additional_attributes JSONB DEFAULT '{}',
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE (account_id, email),
      UNIQUE (account_id, phone_number)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_contacts_account ON contacts(account_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_contacts_email_trgm ON contacts USING gin (email gin_trgm_ops)`);
  console.log("✅ contacts table ready");

  // conversations table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS conversations (
      id BIGSERIAL PRIMARY KEY,
      display_id BIGINT NOT NULL,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      inbox_id BIGINT REFERENCES inboxes(id),
      contact_id BIGINT REFERENCES contacts(id),
      assignee_id BIGINT REFERENCES users(id),
      status VARCHAR(20) DEFAULT 'open' CHECK (status IN ('open', 'pending', 'resolved', 'snoozed')),
      priority VARCHAR(10) DEFAULT 'normal' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
      waiting_since TIMESTAMP,
      last_activity_at TIMESTAMP,
      subject TEXT,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(account_id, display_id)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_conversations_account ON conversations(account_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_conversations_status ON conversations(status)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_conversations_assignee ON conversations(assignee_id)`);
  console.log("✅ conversations table ready");

  // messages table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS messages (
      id BIGSERIAL PRIMARY KEY,
      conversation_id BIGINT REFERENCES conversations(id) ON DELETE CASCADE,
      sender_type VARCHAR(10) CHECK (sender_type IN ('user', 'contact', 'bot')),
      sender_id BIGINT,
      body TEXT,
      message_type VARCHAR(10) DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'file', 'audio')),
      status VARCHAR(10) DEFAULT 'sent' CHECK (status IN ('sending', 'sent', 'delivered', 'read')),
      private BOOLEAN DEFAULT false,
      media_url TEXT,
      external_id VARCHAR(255) UNIQUE,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_messages_body_trgm ON messages USING gin (body gin_trgm_ops)`);
  console.log("✅ messages table ready");

  // labels table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS labels (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      color VARCHAR(7),
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(account_id, name)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_labels_account ON labels(account_id)`);
  console.log("✅ labels table ready");

  // conversation_labels table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS conversation_labels (
      conversation_id BIGINT REFERENCES conversations(id) ON DELETE CASCADE,
      label_id BIGINT REFERENCES labels(id) ON DELETE CASCADE,
      PRIMARY KEY (conversation_id, label_id),
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_conv_labels_label ON conversation_labels(label_id)`);
  console.log("✅ conversation_labels table ready");

  // attachments table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS attachments (
      id BIGSERIAL PRIMARY KEY,
      message_id BIGINT REFERENCES messages(id) ON DELETE CASCADE,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      file_type VARCHAR(50) DEFAULT 'file',
      mime_type VARCHAR(100),
      file_size BIGINT,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_attachments_message ON attachments(message_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_attachments_account ON attachments(account_id)`);
  console.log("✅ attachments table ready");

  // teams table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS teams (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      description TEXT,
      allow_auto_assign BOOLEAN DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(account_id, name)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_teams_account ON teams(account_id)`);
  console.log("✅ teams table ready");

  // team_memberships table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS team_memberships (
      id BIGSERIAL PRIMARY KEY,
      team_id BIGINT REFERENCES teams(id) ON DELETE CASCADE,
      user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      role VARCHAR(20) DEFAULT 'member' CHECK (role IN ('admin', 'member')),
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(team_id, user_id)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_team_memberships_team ON team_memberships(team_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_team_memberships_user ON team_memberships(user_id)`);
  console.log("✅ team_memberships table ready");

  // canned_responses table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS canned_responses (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      shortcut VARCHAR(255) NOT NULL,
      content TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(account_id, shortcut)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_canned_responses_account ON canned_responses(account_id)`);
  console.log("✅ canned_responses table ready");

  // audit_logs table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
      action VARCHAR(255) NOT NULL,
      metadata JSONB DEFAULT '{}',
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_audit_logs_account ON audit_logs(account_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action)`);
  console.log("✅ audit_logs table ready");

  // push_subscriptions table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL,
      keys JSONB NOT NULL,
      created_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(user_id, endpoint)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id)`);
  // automation_rules table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS automation_rules (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      description TEXT,
      event_type VARCHAR(50) DEFAULT 'conversation_created' CHECK (event_type IN ('conversation_created', 'message_created')),
      conditions JSONB NOT NULL DEFAULT '[]',
      actions JSONB NOT NULL DEFAULT '[]',
      active BOOLEAN DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_automation_rules_account ON automation_rules(account_id)`);
  // roles table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS roles (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      name VARCHAR(100) NOT NULL,
      description TEXT,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(account_id, name)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_roles_account ON roles(account_id)`);

  // role_permissions table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS role_permissions (
      id BIGSERIAL PRIMARY KEY,
      role_id BIGINT REFERENCES roles(id) ON DELETE CASCADE,
      permission VARCHAR(100) NOT NULL,
      created_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(role_id, permission)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_role_permissions_role ON role_permissions(role_id)`);
  // Enable pgvector if available
  try {
    await db.unsafe(`CREATE EXTENSION IF NOT EXISTS vector`);
  } catch {
    console.log("ℹ️ pgvector extension not available, falling back to JSONB text embeddings");
  }

  // knowledge_base_articles table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS knowledge_base_articles (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      title VARCHAR(255) NOT NULL,
      category VARCHAR(100) DEFAULT 'General',
      content TEXT NOT NULL,
      keywords TEXT[] DEFAULT '{}',
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_kb_articles_account ON knowledge_base_articles(account_id)`);
  // customer_events table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS customer_events (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      contact_id BIGINT REFERENCES contacts(id) ON DELETE CASCADE,
      event_type VARCHAR(50) NOT NULL,
      url TEXT,
      metadata JSONB DEFAULT '{}',
      created_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_customer_events_account ON customer_events(account_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_customer_events_contact ON customer_events(contact_id)`);
  // sla_policies table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS sla_policies (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      description TEXT,
      first_response_time_threshold_minutes INT DEFAULT 15,
      resolution_time_threshold_minutes INT DEFAULT 120,
      priority VARCHAR(20) DEFAULT 'urgent',
      active BOOLEAN DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_sla_policies_account ON sla_policies(account_id)`);
  // csat_surveys table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS csat_surveys (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      conversation_id BIGINT REFERENCES conversations(id) ON DELETE CASCADE,
      agent_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
      rating INT CHECK (rating >= 1 AND rating <= 5),
      comment TEXT,
      created_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(conversation_id)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_csat_surveys_account ON csat_surveys(account_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_csat_surveys_agent ON csat_surveys(agent_id)`);
  // Add custom_attributes to contacts and conversations if missing
  await db.unsafe(`ALTER TABLE contacts ADD COLUMN IF NOT EXISTS custom_attributes JSONB DEFAULT '{}'`);
  await db.unsafe(`ALTER TABLE conversations ADD COLUMN IF NOT EXISTS custom_attributes JSONB DEFAULT '{}'`);
  // campaigns table — VS-CAMPAIGN-001
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS campaigns (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      message TEXT NOT NULL,
      channel_type VARCHAR(50) DEFAULT 'web_widget' CHECK (channel_type IN ('web_widget', 'whatsapp', 'email')),
      inbox_id BIGINT REFERENCES inboxes(id) ON DELETE SET NULL,
      status VARCHAR(20) DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'running', 'completed', 'paused')),
      scheduled_at TIMESTAMP,
      created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_campaigns_account ON campaigns(account_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status)`);
  console.log("✅ campaigns table ready");

  // campaign_audiences table — VS-CAMPAIGN-001
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS campaign_audiences (
      id BIGSERIAL PRIMARY KEY,
      campaign_id BIGINT REFERENCES campaigns(id) ON DELETE CASCADE,
      contact_id BIGINT REFERENCES contacts(id) ON DELETE CASCADE,
      status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'delivered', 'read', 'failed')),
      sent_at TIMESTAMP,
      delivered_at TIMESTAMP,
      read_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(campaign_id, contact_id)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_campaign_audiences_campaign ON campaign_audiences(campaign_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_campaign_audiences_contact ON campaign_audiences(contact_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_campaign_audiences_status ON campaign_audiences(status)`);
  console.log("✅ campaign_audiences table ready");

  // VS-CORE-004: add team_id to conversations for team-based routing
  await db.unsafe(`ALTER TABLE conversations ADD COLUMN IF NOT EXISTS team_id BIGINT REFERENCES teams(id) ON DELETE SET NULL`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_conversations_team ON conversations(team_id)`);
  console.log("✅ conversations.team_id column ready");

  // VS-AI-003: extend messages with content_type and content_attributes
  await db.unsafe(`ALTER TABLE messages ADD COLUMN IF NOT EXISTS content_type VARCHAR(20) DEFAULT 'text' CHECK (content_type IN ('text', 'buttons', 'cards', 'input_select', 'form'))`);
  await db.unsafe(`ALTER TABLE messages ADD COLUMN IF NOT EXISTS content_attributes JSONB DEFAULT '{}'`);
  console.log("✅ messages content_type/content_attributes columns ready");

  // VS-AI-003: dialogflow_configs table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS dialogflow_configs (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      inbox_id BIGINT REFERENCES inboxes(id) ON DELETE CASCADE,
      project_id VARCHAR(255) NOT NULL,
      credentials JSONB NOT NULL,
      enabled BOOLEAN DEFAULT true,
      agent_type VARCHAR(10) DEFAULT 'es' CHECK (agent_type IN ('es', 'cx')),
      cx_location VARCHAR(100),
      cx_agent_id VARCHAR(255),
      handoff_intent VARCHAR(255) DEFAULT 'handoff',
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(account_id, inbox_id)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_dialogflow_configs_account ON dialogflow_configs(account_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_dialogflow_configs_inbox ON dialogflow_configs(inbox_id)`);
  console.log("✅ dialogflow_configs table ready");

  // VS-WEBHOOK-002: webhook_subscriptions table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS webhook_subscriptions (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      subscriptions TEXT[] NOT NULL DEFAULT '{}',
      secret_token VARCHAR(255),
      enabled BOOLEAN DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_webhook_subscriptions_account ON webhook_subscriptions(account_id)`);
  console.log("✅ webhook_subscriptions table ready");

  // VS-VOICE-001: voice_call_logs table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS voice_call_logs (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      conversation_id BIGINT REFERENCES conversations(id) ON DELETE SET NULL,
      contact_id BIGINT REFERENCES contacts(id) ON DELETE CASCADE,
      agent_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
      call_sid VARCHAR(255) UNIQUE,
      direction VARCHAR(10) CHECK (direction IN ('inbound', 'outbound')),
      status VARCHAR(20) DEFAULT 'initiated' CHECK (status IN ('initiated', 'ringing', 'in-progress', 'completed', 'failed', 'busy', 'no-answer', 'canceled')),
      to_number VARCHAR(50),
      from_number VARCHAR(50),
      duration_seconds INT DEFAULT 0,
      recording_url TEXT,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_voice_call_logs_account ON voice_call_logs(account_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_voice_call_logs_conversation ON voice_call_logs(conversation_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_voice_call_logs_call_sid ON voice_call_logs(call_sid)`);
  console.log("✅ voice_call_logs table ready");

  // VS-COPILOT-001: ai_tools table
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS ai_tools (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      description TEXT NOT NULL,
      endpoint_url TEXT NOT NULL,
      method VARCHAR(10) DEFAULT 'POST' CHECK (method IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE')),
      headers JSONB DEFAULT '{}',
      parameters_schema JSONB NOT NULL DEFAULT '{}',
      enabled BOOLEAN DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(account_id, name)
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_ai_tools_account ON ai_tools(account_id)`);
  console.log("✅ ai_tools table ready");

  // VS-COPILOT-004: requires_approval flag on ai_tools & ai_action_proposals table
  await db.unsafe(`ALTER TABLE ai_tools ADD COLUMN IF NOT EXISTS requires_approval BOOLEAN DEFAULT false`);
  console.log("✅ ai_tools.requires_approval column ready");

  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS ai_action_proposals (
      id BIGSERIAL PRIMARY KEY,
      account_id BIGINT REFERENCES accounts(id) ON DELETE CASCADE,
      conversation_id BIGINT REFERENCES conversations(id) ON DELETE CASCADE,
      tool_id BIGINT REFERENCES ai_tools(id) ON DELETE CASCADE,
      tool_name VARCHAR(255) NOT NULL,
      arguments JSONB NOT NULL DEFAULT '{}',
      status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
      result JSONB,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )
  `);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_ai_action_proposals_account ON ai_action_proposals(account_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_ai_action_proposals_conversation ON ai_action_proposals(conversation_id)`);
  await db.unsafe(`CREATE INDEX IF NOT EXISTS idx_ai_action_proposals_status ON ai_action_proposals(status)`);
  console.log("✅ ai_action_proposals table ready");

  console.log("✅ All migrations completed");
  await db.end?.();
}

migrate().catch((err) => {
  console.error("❌ Migration failed:", err);
  process.exit(1);
});
