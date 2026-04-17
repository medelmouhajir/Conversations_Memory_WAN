export class AgentNotFoundError extends Error {
  readonly agentId: string;
  constructor(agentId: string) {
    super(`Agent profile not found: ${agentId}`);
    this.name = 'AgentNotFoundError';
    this.agentId = agentId;
  }
}
