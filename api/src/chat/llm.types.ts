export interface ToolParameterSchema {
  type: 'STRING' | 'INTEGER' | 'BOOLEAN' | 'OBJECT' | 'ARRAY';
  description?: string;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  properties?: Record<string, ToolParameterSchema>;
  required?: string[];
  items?: ToolParameterSchema;
}

export interface ToolDeclaration {
  name: string;
  description: string;
  parameters: ToolParameterSchema;
}

export interface ToolCallRequest {
  id?: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LlmStepInput {
  systemInstruction: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  tools: ToolDeclaration[];
  executeTool: (call: ToolCallRequest) => Promise<Record<string, unknown>>;
  requireSubstantiveReply?: boolean;
}

export interface LlmStepResult {
  reply: string;
  model: string;
}

export const CHAT_LLM_PROVIDER = Symbol('CHAT_LLM_PROVIDER');

export interface LlmProvider {
  runAgentTurn(input: LlmStepInput): Promise<LlmStepResult>;
}
