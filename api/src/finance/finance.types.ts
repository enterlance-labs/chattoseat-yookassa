export interface FinanceRules {
  minAmountKopecks: number;
  maxDiscountPercent: number;
  invoiceTtlHours: number;
}

export interface FinanceProfile {
  id: string;
  name: string;
  kind: string;
  initials: string;
  rules: FinanceRules;
}

export interface LineItem {
  description: string;
  quantity: number;
  priceKopecks: number;
}

export type OrderSignal =
  'lost' | 'duplicate' | 'recovered' | 'retry_paid' | 'refunded' | 'none';

export interface FinanceOrder {
  id: string;
  number: string;
  profileId: string;
  orderKey: string;
  customer: { name: string; email: string };
  description: string;
  items: LineItem[];
  amountKopecks: number;
  createdAt: string;
  status: 'succeeded' | 'canceled' | 'pending';
  method: 'bank_card' | 'sbp' | 'sberbank';
  paymentId: string;
  cancellationReason?: string;
  refundKopecks: number;
  signal: OrderSignal;
  evidence: string;
  source: 'demo';
}

export interface Invoice {
  id: string;
  profileId: string;
  orderId: string;
  customerName: string;
  amountKopecks: number;
  discountPercent: number;
  status: 'draft' | 'pending' | 'paid' | 'expired';
  createdAt: string;
  expiresAt: string;
  reminder: string;
  cart: LineItem[];
  url: string | null;
  source: 'demo' | 'mcp';
}

export interface Refund {
  id: string;
  orderId: string;
  customerName: string;
  amountKopecks: number;
  status: 'succeeded' | 'pending';
  createdAt: string;
  reason: string;
  paymentId: string;
  source: 'demo' | 'mcp';
}

export interface FinanceAudit {
  successfulKopecks: number;
  lostKopecks: number;
  duplicateKopecks: number;
  recoveredKopecks: number;
  canceledCount: number;
  lostCount: number;
  duplicateCount: number;
  retryPaidCount: number;
  refundedKopecks: number;
  conversion: number;
  totalCount: number;
}

export interface FinanceSnapshot {
  profile: FinanceProfile;
  profiles: FinanceProfile[];
  orders: FinanceOrder[];
  invoices: Invoice[];
  refunds: Refund[];
  audit: FinanceAudit;
  connection: { configured: boolean; mode: 'demo'; label: string };
  updatedAt: string;
}

export type FinanceAction =
  | {
      profileId?: string;
      intent: 'prepare_invoices';
      orderIds: string[];
      discountPercent: number;
    }
  | { profileId?: string; intent: 'confirm_invoice'; invoiceId: string }
  | { profileId?: string; intent: 'simulate_payment'; invoiceId: string }
  | { profileId?: string; intent: 'approve_refund'; orderId: string }
  | ({ profileId?: string; intent: 'update_rules' } & FinanceRules);

export interface FinanceChatRequest {
  profileId?: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  sessionId?: string;
}

export interface FinanceToolTrace {
  tool: string;
  label: string;
  ok: boolean;
  mcpAction?: string;
}

export interface FinanceChatResponse {
  reply: string;
  model: string;
  toolTrace: FinanceToolTrace[];
  orderIds: string[];
  invoiceIds: string[];
  snapshot: FinanceSnapshot;
}

export type FinanceChatProgress =
  | { type: 'status'; label: string }
  | { type: 'tool_start'; callId: number; tool: string; label: string }
  | ({ type: 'tool_end'; callId: number } & FinanceToolTrace);

export type FinanceChatStreamEvent =
  | FinanceChatProgress
  | { type: 'result'; data: FinanceChatResponse }
  | { type: 'error'; message: string };

export interface MerchantSettings {
  profileId: string;
  name: string;
  kind: string;
  mcp: {
    configured: boolean;
    source: 'profile' | 'environment' | 'none';
    gatewayId: string | null;
    updatedAt: string | null;
  };
}

export interface MerchantSettingsUpdate {
  profileId: string;
  name: string;
  kind: string;
  mcpToken?: string;
  gatewayId?: string | null;
}

export interface MerchantSettingsResponse {
  settings: MerchantSettings;
  snapshot: FinanceSnapshot;
}

export interface MerchantConnectionRequest {
  profileId: string;
  mcpToken?: string;
  gatewayId?: string | null;
}

export interface MerchantConnectionResult {
  connected: boolean;
  tools: string[];
  message?: string;
}
