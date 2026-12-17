export type Plan = "trial" | "active_paid" | "free_override" | "disabled";
export type PaymentType = "none" | "one_time" | "recurring" | "manual";
export type UserRole = "developer" | "user";

export type MembershipConfig = {
  id: number;
  price: number;
  currency: string;
  billing_cycle_days: number;
  trial_days: number;
  allow_one_time_payment: boolean;
  allow_recurring_subscription: boolean;
  updated_at: string;
};

export type ProfileRow = {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  access_status: Plan;
  payment_type: PaymentType;
  subscription_start: string | null;
  subscription_end: string | null;
  mp_payment_id: string | null;
  mp_preapproval_id: string | null;
  created_at: string;
  updated_at: string;
};

export type PaymentLogRow = {
  id: string;
  user_id: string | null;
  user_email: string;
  payment_type: "one_time" | "recurring";
  amount: number;
  currency: string;
  status: "approved" | "pending" | "rejected" | "cancelled";
  mp_transaction_id: string;
  payment_date: string;
  valid_until: string | null;
  raw: Record<string, unknown>;
  created_at: string;
};
