/**
 * The command-line agents that carry requests on a subscription, by the name
 * that is also their block in the config. Each is a function of the same
 * interface (agyChat); a third one is added here, in config.js, and in the
 * interface's routes/agents.js, which asks an agent for its models and quota.
 */
import config from '../config.js';
import { agyChat } from './agy_chat.js';
import { claudeChat } from './claude_chat.js';

const AGENT_CHATS = { agy: agyChat, claude: claudeChat };
export const AGENTS = Object.keys(AGENT_CHATS);
export const DEFAULT_AGENT = 'agy';

export const isAgent = (name) => AGENTS.includes(name);

/** The agent holding a chat, from a record of them: one kept before there was a choice is agy's. */
export const agentOf = (agents, chat) => agents?.[chat] || DEFAULT_AGENT;

/** The agent requests go through until one is chosen: the large model's, when it is on one. */
export const settingsAgent = (cfg = config) => (isAgent(cfg.book_model?.provider) ? cfg.book_model.provider : DEFAULT_AGENT);

/** The turns of one chat, by the agent named. */
export const agentChat = (agent, prompts, opts) => AGENT_CHATS[agent](prompts, opts);
