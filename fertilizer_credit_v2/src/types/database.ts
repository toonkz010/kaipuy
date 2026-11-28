export type UserRole = 'admin' | 'staff' | 'pending';

export interface Profile {
  id: string;
  phone: string | null;
  full_name: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ShopSettings {
  id: number;
  shop_name: string;
  shop_address: string;
  shop_phone: string;
  tax_id: string | null;
  contract_terms: string;
  updated_at: string;
}

export interface Customer {
  id: string;
  customer_code: string;
  full_name: string;
  phone: string | null;
  national_id: string | null;
  address: string | null;
  subdistrict: string | null;
  district: string | null;
  province: string | null;
  notes: string | null;
  id_card_path: string | null;
  delivery_photo_path: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  product_code: string;
  name: string;
  category: string;
  brand: string;
  formula: string;
  unit: string;
  unit_price: number;
  cost_price: number;
  stock_qty: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type ScheduleType = 'after_harvest' | 'monthly' | 'custom_date' | 'flexible';
export type LoanStatus = 'active' | 'paid' | 'overdue' | 'cancelled';

export interface Loan {
  id: string;
  contract_no: string;
  customer_id: string;
  loan_date: string;
  due_date: string | null;
  schedule_type: ScheduleType;
  installment_count: number;
  total_amount: number;
  paid_amount: number;
  remaining_balance: number;
  delivery_photo_path: string | null;
  notes: string | null;
  status: LoanStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  customer?: Customer;
  loan_items?: LoanItem[];
  payment_schedules?: PaymentSchedule[];
}

export interface LoanItem {
  id: string;
  loan_id: string;
  product_id: string | null;
  product_name: string;
  product_formula: string;
  unit: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  created_at: string;
}

export interface PaymentSchedule {
  id: string;
  loan_id: string;
  installment_no: number;
  due_date: string | null;
  expected_amount: number;
  paid_amount: number;
  status: 'pending' | 'partial' | 'paid' | 'overdue';
  notes: string | null;
  created_at: string;
}

export type PaymentMethod = 'cash' | 'transfer';

export interface Payment {
  id: string;
  receipt_no: string;
  loan_id: string;
  customer_id: string;
  amount: number;
  payment_method: PaymentMethod;
  payment_date: string;
  notes: string | null;
  received_by: string | null;
  created_at: string;
  customer?: Customer;
  loan?: Loan;
  receiver?: Pick<Profile, 'id' | 'full_name' | 'phone'>;
}

export interface AuditLog {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}
